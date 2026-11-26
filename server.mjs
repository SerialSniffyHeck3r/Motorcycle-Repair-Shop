import { createServer } from 'node:http';
import { readFile, mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { estimateMileage, evaluatePlan, koreaMinute } from './maintenance.mjs';
import { mobileNumber, smsConfiguration, submitSms } from './sms.mjs';
import { createJobSms, jobSmsSchema } from './job-sms.mjs';
import { createPhoneSms, phoneSmsSchema, upgradePhoneDispatch } from './phone-sms.mjs';
import { phoneDeviceSchema } from './phone-devices.mjs';
import { createLedgerReads } from './ledger-reads.mjs';
import { phoneBridgeAddresses, startPhoneBridge } from './phone-bridge.mjs';
import { jobGroups, vehicleKinds, partGroups, driveParts } from './catalog.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const demo = process.argv.includes('--demo');
const openPairing = process.argv.includes('--open-pairing');
const openBrowser = openPairing || process.argv.includes('--open');
const dataDir = resolve(process.env.WORKSHOP_DATA_DIR || join(root, 'data'));
const bridgeConfig = resolve(process.env.WORKSHOP_PHONE_CONFIG || join(dataDir, 'phone-bridge.json'));
const host = '127.0.0.1';
const port = Number(process.env.WORKSHOP_PORT || (demo ? 8174 : 8173));
const origin = `http://${host}:${port}`;
const appName = demo ? '정비 데스크 연습용' : '정비 데스크';
const stages = ['received', 'working', 'done', 'cancelled'];
const activeWork = ['working', 'done'];
const jobStockSources = ['shop', 'customer', 'none'];
const sms = smsConfiguration(process.env, demo);
let ready = false;
const server = createServer((req, res) => {
  if (ready) return handleRequest(req, res);
  return response(res, 503, { error: '정비 데스크를 시작하고 있습니다.' });
});

// 포트부터 확보한다. 실행 파일을 두 번 눌러도 두 번째 실행은 SQLite를 열거나
// 기존 장부의 스키마를 건드리지 않고, 이미 떠 있는 장부를 확인하는 역할만 한다.
try {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
} catch (error) {
  const running = error.code === 'EADDRINUSE' && await runningDesk();
  if (running) {
    if (openPairing && !running.phoneMultiDevice) {
      console.error('이전 정비 데스크가 실행 중입니다. 해당 실행 창을 닫고 매장폰 페어링을 다시 열어 주세요.');
      process.exit(1);
    }
    console.log(openPairing ? '실행 중인 정비 데스크의 페어링 화면을 엽니다.' : `이미 실행 중인 장부를 엽니다. ${origin}`);
    await launchBrowser();
    process.exit(0);
  }
  const message = error.code === 'EADDRINUSE' ? `${port} 포트를 다른 프로그램이 사용 중입니다. 기존 프로그램을 확인해 주세요.` :
    `정비 데스크를 시작할 수 없습니다. 주소와 포트 설정을 확인해 주세요. (${error.code ?? '시작 오류'})`;
  console.error(message);
  process.exit(1);
}
const { DatabaseSync, backup } = await import('node:sqlite');
await mkdir(dataDir, { recursive: true });
const database = new DatabaseSync(join(dataDir, demo ? 'demo.sqlite' : 'workshop.sqlite'));

// 포트가 열려 있다는 사실만으로 브라우저를 열지 않는다. 같은 정비 데스크와 같은 장부
// 모드인지 확인하고, 아직 초기화 중이면 잠깐 기다린다. 기존 버전은 읽기 API로 식별한다.
async function runningDesk() {
  try {
    for (let attempt = 0; attempt < 12; attempt++) {
      const health = await fetch(origin + '/api/health', { signal: AbortSignal.timeout(1500) });
      if (health.status === 503) {
        await delay(150);
        continue;
      }
      if (health.ok) {
        const result = await health.json();
        return result.app === 'pit-desk' && result.demo === demo ? result : null;
      }
      if (health.status !== 404) return false;
      // 페어링 실행은 구버전 확인에도 고객과 정비가 들어 있는 장부 스냅샷을 요청하지 않는다.
      if (openPairing) return false;
      const legacy = await fetch(origin + '/api/state', { signal: AbortSignal.timeout(1500) });
      if (!legacy.ok) return false;
      const state = await legacy.json();
      return state.demo === demo && ['customers', 'vehicles', 'jobs', 'parts', 'plans', 'items'].every(key => Array.isArray(state[key]));
    }
  } catch {
    return false;
  }
  return false;
}

// 브라우저 요청을 Windows에 넘긴 뒤 실행 창과 분리한다. 기존 장부를 여는
// 두 번째 실행 창은 브라우저를 종료할 때까지 기다릴 이유가 없다.
async function launchBrowser() {
  if (!openBrowser || process.platform !== 'win32') return;
  const address = origin + (openPairing ? '/pair-phone' : '');
  const { spawn } = await import('node:child_process');
  await new Promise(resolve => {
    const browser = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', address],
      { stdio: 'ignore', windowsHide: true, detached: true });
    browser.once('spawn', () => { browser.unref(); resolve(); });
    browser.once('error', () => { console.log(address); resolve(); });
  });
}

// 차량에서 고객을 찾고, 정비에서 차량을 찾는다. 이렇게 연결하면 번호판이나 연락처를
// 수정해도 지난 정비를 다른 고객 기록으로 잘못 옮길 일이 없다.
database.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL,
    note TEXT NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS vehicles (
    id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id),
    model TEXT NOT NULL, plate TEXT NOT NULL, year INTEGER,
    memo TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS parts (
    id INTEGER PRIMARY KEY, sku TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL, category TEXT NOT NULL, unit TEXT NOT NULL,
    price INTEGER NOT NULL CHECK (price >= 0), minimum INTEGER NOT NULL CHECK (minimum >= 0),
    stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0)
  );
  CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY, vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
    date TEXT NOT NULL, stage TEXT NOT NULL CHECK (stage IN ('received','working','done','cancelled')),
    title TEXT NOT NULL, note TEXT NOT NULL, odometer INTEGER,
    labor INTEGER NOT NULL CHECK (labor >= 0), revision INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS job_parts (
    job_id INTEGER NOT NULL REFERENCES jobs(id), part_id INTEGER NOT NULL REFERENCES parts(id),
    quantity INTEGER NOT NULL CHECK (quantity > 0), unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
    PRIMARY KEY (job_id, part_id)
  );
  CREATE TABLE IF NOT EXISTS movements (
    id INTEGER PRIMARY KEY, part_id INTEGER NOT NULL REFERENCES parts(id),
    job_id INTEGER REFERENCES jobs(id), delta INTEGER NOT NULL CHECK (delta <> 0),
    balance INTEGER NOT NULL CHECK (balance >= 0), memo TEXT NOT NULL,
    date TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS vehicles_customer ON vehicles(customer_id);
  CREATE INDEX IF NOT EXISTS jobs_vehicle ON jobs(vehicle_id);
  CREATE INDEX IF NOT EXISTS jobs_date ON jobs(date DESC, id DESC);
  CREATE INDEX IF NOT EXISTS movements_part ON movements(part_id, id DESC);
  CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS visits (
    id INTEGER PRIMARY KEY, vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
    at TEXT NOT NULL, odometer INTEGER NOT NULL CHECK (odometer >= 0), note TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS visits_vehicle_time ON visits(vehicle_id, at DESC);
  CREATE TABLE IF NOT EXISTS plans (
    id INTEGER PRIMARY KEY, vehicle_id INTEGER NOT NULL REFERENCES vehicles(id), label TEXT NOT NULL,
    baseline_at TEXT NOT NULL, baseline_km INTEGER, baseline_job_id INTEGER REFERENCES jobs(id),
    interval_km INTEGER, interval_days INTEGER, active INTEGER NOT NULL,
    cycle INTEGER NOT NULL DEFAULT 1, revision INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX IF NOT EXISTS plans_vehicle ON plans(vehicle_id);
  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY, plan_id INTEGER NOT NULL REFERENCES plans(id), cycle INTEGER NOT NULL,
    customer_id INTEGER NOT NULL REFERENCES customers(id), number TEXT NOT NULL, message TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('pending','unknown','failed','accepted','manual')),
    provider_id TEXT, provider_code TEXT, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE UNIQUE INDEX IF NOT EXISTS notifications_once_per_cycle ON notifications(plan_id, cycle)
    WHERE state IN ('pending','unknown','accepted','manual');
  CREATE TABLE IF NOT EXISTS sms_schedules (
    customer_id INTEGER PRIMARY KEY REFERENCES customers(id),
    message TEXT NOT NULL, interval_days INTEGER NOT NULL CHECK (interval_days BETWEEN 1 AND 3650),
    next_at TEXT NOT NULL, enabled INTEGER NOT NULL CHECK (enabled IN (0,1)),
    revision INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX IF NOT EXISTS sms_schedules_due ON sms_schedules(enabled, next_at);
  CREATE TABLE IF NOT EXISTS sms_schedule_log (
    id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id), due_at TEXT NOT NULL,
    number TEXT NOT NULL, message TEXT NOT NULL, at TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('pending','accepted','manual','unknown','failed')),
    provider_id TEXT, provider_code TEXT,
    UNIQUE(customer_id, due_at)
  );
  CREATE INDEX IF NOT EXISTS sms_schedule_log_customer ON sms_schedule_log(customer_id, id DESC);
  CREATE TABLE IF NOT EXISTS catalog (
    id INTEGER PRIMARY KEY, scope TEXT NOT NULL CHECK (scope IN ('jobs','parts')),
    parent_id INTEGER REFERENCES catalog(id), name TEXT NOT NULL COLLATE NOCASE,
    level INTEGER NOT NULL CHECK (level BETWEEN 1 AND 3),
    CHECK ((level = 1 AND parent_id IS NULL) OR (level > 1 AND parent_id IS NOT NULL)),
    UNIQUE (parent_id, name)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS catalog_root_name ON catalog(scope, name) WHERE parent_id IS NULL;
`);

class InputError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

let wakePhoneQueue = () => {};
const { run, one, all, transaction, versions } = createLedgerReads(database, () => wakePhoneQueue());
database.exec(jobSmsSchema);
database.exec(phoneSmsSchema);
upgradePhoneDispatch(database);
transaction(() => database.exec(phoneDeviceSchema));
const phoneSms = createPhoneSms({ run, one, all, transaction, demo, InputError,
  phoneDirectory, phoneWork, versions,
  reservePeriodic: (id, expected) => claimSms(id, 'phone', expected),
  skipPeriodic: row => run('UPDATE sms_schedules SET next_at = ?, revision = revision + 1 WHERE customer_id = ?',
    nextSmsAt(row.interval_days), row.customer_id),
  providerBusy: () => checkingSms || jobSms.busy,
});
wakePhoneQueue = phoneSms.wake;
const jobSms = createJobSms({ run, one, all, transaction, sms, phoneActive: phoneSms.exclusive, InputError });
const catalogQuery = 'SELECT id, scope, parent_id AS parentId, name, level FROM catalog';

// 구버전 장부는 테이블을 비우지 않고 필요한 열만 붙인다. 기존 부품 분류는 중분류로 보존한다.
transaction(() => {
  const additions = [
    ['customers', 'tags', "TEXT NOT NULL DEFAULT '[]'"],
    ['customers', 'sms_allowed', 'INTEGER NOT NULL DEFAULT 0'],
    ['customers', 'sms_consent_at', 'TEXT'],
    ['customers', 'job_sms_allowed', 'INTEGER NOT NULL DEFAULT 0'],
    ['customers', 'job_sms_consent_at', 'TEXT'],
    ['vehicles', 'kind', "TEXT NOT NULL DEFAULT ''"],
    ['parts', 'kind', "TEXT NOT NULL DEFAULT ''"],
    ['parts', 'subcategory', "TEXT NOT NULL DEFAULT ''"],
    ['jobs', 'arrival_time', "TEXT NOT NULL DEFAULT ''"],
    ['jobs', 'catalog_id', 'INTEGER REFERENCES catalog(id)'],
    ['jobs', 'started_at', 'TEXT'],
    ['jobs', 'completed_at', 'TEXT'],
    ['jobs', 'stock_source', "TEXT NOT NULL DEFAULT '' CHECK (stock_source IN ('','shop','customer','none'))"],
    ['jobs', 'stock_applied', 'INTEGER NOT NULL DEFAULT 0 CHECK (stock_applied IN (0,1))'],
  ];
  for (const [table, column, definition] of additions) {
    if (!all(`PRAGMA table_info(${table})`).some(info => info.name === column)) {
      database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }
  if (!one("SELECT key FROM metadata WHERE key = 'job-workflow-v1'")) {
    // 예전 버전은 취소 이외의 모든 상태에서 부품을 이미 차감했다. 그 사실만 옮기고
    // 재고 변동을 재생하거나 기록되지 않은 시작·완료 시각을 만들어 내지 않는다.
    run(`UPDATE jobs SET stock_source = 'shop', stock_applied = CASE WHEN stage = 'cancelled' THEN 0 ELSE 1 END
      WHERE EXISTS (SELECT 1 FROM job_parts WHERE job_parts.job_id = jobs.id)`);
    run("INSERT INTO metadata (key) VALUES ('job-workflow-v1')");
  }
  if (!one("SELECT key FROM metadata WHERE key = 'catalog-v1'")) {
    for (const [middleName, names] of jobGroups) {
      const middle = putCatalogEntry('jobs', middleName, null, 1);
      for (const name of names) putCatalogEntry('jobs', name, middle.id, 2);
    }
    for (const kind of vehicleKinds) {
      const root = putCatalogEntry('parts', kind, null, 1);
      const groups = [...partGroups, ['구동계', driveParts.get(kind)]];
      for (const [middleName, names] of groups) {
        const middle = putCatalogEntry('parts', middleName, root.id, 2);
        for (const name of names) putCatalogEntry('parts', name, middle.id, 3);
      }
    }
    // 이전 재고에 직접 입력한 분류도 선택 목록에 올린다. 재고 장부 원본 값은 그대로 둔다.
    for (const part of all("SELECT DISTINCT kind, category, subcategory FROM parts WHERE kind <> ''")) {
      partCatalogPath(part.kind, part.category, part.subcategory);
    }
    run("INSERT INTO metadata (key) VALUES ('catalog-v1')");
  }
});

// 브라우저 제약을 우회해도 재고 수량과 정비 금액은 정수 범위 안에 있어야 한다.
function integer(value, label, min = 0, max = 100000000, optional = false) {
  if (optional && (value === '' || value == null)) return null;
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new InputError(`${label}은(는) ${min.toLocaleString('ko-KR')}~${max.toLocaleString('ko-KR')} 사이의 정수로 입력해 주세요.`);
  }
  return value;
}

function string(value, label, max, required = true) {
  if (typeof value !== 'string') throw new InputError(`${label}을(를) 확인해 주세요.`);
  const trimmed = value.trim();
  if ((required && !trimmed) || trimmed.length > max) {
    throw new InputError(`${label}을(를) ${max}자 이내로 입력해 주세요.`);
  }
  return trimmed;
}

function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new InputError('날짜를 입력해 주세요.');
  const valueAsDate = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(+valueAsDate) || valueAsDate.toISOString().slice(0, 10) !== value) {
    throw new InputError('날짜를 확인해 주세요.');
  }
  return value;
}

function clock(value, optional = true) {
  if (optional && (value == null || value === '')) return '';
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new InputError('시각을 확인해 주세요.');
  return value;
}

function pastMinute(value) {
  if (typeof value !== 'string' || value.length !== 16 || value[10] !== 'T') throw new InputError('날짜와 시각을 입력해 주세요.');
  const at = date(value.slice(0, 10)) + 'T' + clock(value.slice(11), false);
  if (at > koreaMinute()) throw new InputError('현재 이후의 시각으로 기록할 수 없습니다.');
  return at;
}

function requireRow(sql, id, label) {
  const row = one(sql, id);
  if (!row) throw new InputError(`${label} 기록을 찾을 수 없습니다.`, 404);
  return row;
}

// 같은 부모 아래 같은 이름이 들어오면 기존 행을 돌려준다. 더블클릭과
// 두 창에서 같은 항목을 추가하는 경우에도 선택 목록에 하나만 남는다.
function putCatalogEntry(scope, name, parentId, level) {
  run('INSERT INTO catalog (scope, parent_id, name, level) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', scope, parentId, name, level);
  return one(catalogQuery + ' WHERE scope = ? AND parent_id IS ? AND name = ?', scope, parentId, name);
}

function saveCatalogEntry(body) {
  return transaction(() => {
    const { scope } = body;
    if (!['jobs', 'parts'].includes(scope)) throw new InputError('정비 또는 부품 목록을 선택해 주세요.');
    const name = string(body.name, '분류 이름', 40).normalize('NFC');
    const parentId = integer(body.parentId, '상위 분류', 1, 100000000, true);
    const parent = parentId == null ? null : requireRow(catalogQuery + ' WHERE id = ?', parentId, '상위 분류');
    const level = (parent?.level ?? 0) + 1;
    if (level > (scope === 'jobs' ? 2 : 3) || (parent && parent.scope !== scope)) {
      throw new InputError('선택한 상위 분류 아래에는 이 항목을 추가할 수 없습니다.');
    }
    return putCatalogEntry(scope, name, parentId, level);
  });
}

// 기존 부품 API의 문자열 필드는 계속 사용한다. 기존 화면이나 파일에서 들어온
// 분류도 여기서 목록에 등록하고 같은 이름의 항목과 연결해 이후 선택할 수 있게 한다.
function partCatalogPath(kind, category, subcategory) {
  if (!kind) return [kind, category, subcategory];
  const root = putCatalogEntry('parts', kind, null, 1);
  const middle = category ? putCatalogEntry('parts', category, root.id, 2) : null;
  const small = middle && subcategory ? putCatalogEntry('parts', subcategory, middle.id, 3) : null;
  return [root.name, middle?.name ?? '', small?.name ?? ''];
}

// 모든 수량 변동은 이 경로를 거친다. 변동 후 잔량도 찍어야 나중에 실물과 대조할 수 있다.
function movePart(partId, delta, memo, jobId = null) {
  const part = requireRow('SELECT name, stock, unit FROM parts WHERE id = ?', partId, '부품');
  const balance = part.stock + delta;
  if (balance < 0) throw new InputError(`${part.name} 재고가 부족합니다. 현재 ${part.stock} ${part.unit}입니다.`, 409);
  run('UPDATE parts SET stock = ? WHERE id = ?', balance, partId);
  run('INSERT INTO movements (part_id, job_id, delta, balance, memo) VALUES (?, ?, ?, ?, ?)',
    partId, jobId, delta, balance, memo);
}

function saveCustomer(id, body) {
  return transaction(() => writeCustomer(id, body));
}

function writeCustomer(id, body) {
  const old = id ? requireRow(`SELECT phone, tags, sms_allowed, sms_consent_at, job_sms_allowed, job_sms_consent_at
    FROM customers WHERE id = ?`, id, '고객') : null;
  const tags = body.tags === undefined ? JSON.parse(old?.tags ?? '[]') : body.tags;
  if (!Array.isArray(tags) || tags.length > 12) throw new InputError('고객 태그는 최대 12개까지 입력할 수 있습니다.');
  const uniqueTags = new Map();
  for (const tag of tags) {
    const name = string(tag, '고객 태그', 24).normalize('NFC');
    if (name.includes(',')) throw new InputError('태그 이름에는 쉼표를 넣을 수 없습니다.');
    uniqueTags.set(name.toLocaleLowerCase('ko-KR'), name);
  }
  if (body.smsAllowed !== undefined && typeof body.smsAllowed !== 'boolean') throw new InputError('문자 수신 동의를 확인해 주세요.');
  if (body.jobSmsAllowed !== undefined && typeof body.jobSmsAllowed !== 'boolean') throw new InputError('정비 상태 문자 동의를 확인해 주세요.');
  const phone = string(body.phone, '연락처', 40, false);
  const sameNumber = mobileNumber(phone) === mobileNumber(old?.phone);
  const allowed = body.smsAllowed ?? Boolean(sameNumber && old?.sms_allowed);
  const jobAllowed = body.jobSmsAllowed ?? Boolean(sameNumber && old?.job_sms_allowed);
  if ((allowed || jobAllowed) && !mobileNumber(phone)) throw new InputError('수신 동의를 기록하려면 010 휴대전화 번호를 입력해 주세요.');
  const fields = [string(body.name, '고객명', 60), phone,
    string(body.note ?? '', '고객 메모', 1000, false), JSON.stringify([...uniqueTags.values()]), Number(allowed),
    allowed ? (sameNumber && old?.sms_consent_at) || koreaMinute() : null, Number(jobAllowed),
    jobAllowed ? (sameNumber && old?.job_sms_consent_at) || koreaMinute() : null];
  if (!id) return run(`INSERT INTO customers (name, phone, note, tags, sms_allowed, sms_consent_at, job_sms_allowed, job_sms_consent_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, ...fields).lastInsertRowid;
  run(`UPDATE customers SET name = ?, phone = ?, note = ?, tags = ?, sms_allowed = ?, sms_consent_at = ?,
    job_sms_allowed = ?, job_sms_consent_at = ? WHERE id = ?`, ...fields, id);
  // 번호를 바꾸거나 수신 동의를 해제하는 저장과 함께 예약을 중지한다.
  // 새 번호로 보내려면 그 번호의 동의를 확인한 다음 직원이 직접 재개한다.
  if (!allowed || !sameNumber) run('UPDATE sms_schedules SET enabled = 0, revision = revision + 1 WHERE customer_id = ? AND enabled = 1', id);
  if (!jobAllowed || !sameNumber) jobSms.voidCustomer(id);
  return id;
}

function saveVehicle(id, body) {
  const customerId = integer(body.customerId, '고객', 1);
  requireRow('SELECT id FROM customers WHERE id = ?', customerId, '고객');
  const old = id ? requireRow('SELECT kind FROM vehicles WHERE id = ?', id, '오토바이') : null;
  const fields = [customerId, string(body.model, '모델명', 100), string(body.plate, '차량번호', 40, false),
    integer(body.year, '연식', 1900, 2100, true), string(body.memo ?? '', '차량 메모', 1000, false),
    string(body.kind ?? old?.kind ?? '', '오토바이 종류', 40, false).normalize('NFC')];
  if (!id) return run('INSERT INTO vehicles (customer_id, model, plate, year, memo, kind) VALUES (?, ?, ?, ?, ?, ?)', ...fields).lastInsertRowid;
  run('UPDATE vehicles SET customer_id = ?, model = ?, plate = ?, year = ?, memo = ?, kind = ? WHERE id = ?', ...fields, id);
  return id;
}

function savePart(id, body) {
  return transaction(() => {
    const sku = string(body.sku, '부품 코드', 50);
    const duplicate = one('SELECT id FROM parts WHERE sku = ? COLLATE NOCASE', sku);
    if (duplicate && duplicate.id !== id) throw new InputError('이미 등록된 부품 코드입니다.', 409);
    const old = id ? requireRow('SELECT kind, subcategory FROM parts WHERE id = ?', id, '부품') : null;
    let kind = string(body.kind ?? old?.kind ?? '', '오토바이 종류', 40, false).normalize('NFC');
    let category = string(body.category, '중분류', 40, false).normalize('NFC');
    let subcategory = string(body.subcategory ?? old?.subcategory ?? '', '소분류', 40, false).normalize('NFC');
    if (subcategory && (!kind || !category)) throw new InputError('소분류를 입력하려면 오토바이 종류와 중분류를 입력해 주세요.');
    [kind, category, subcategory] = partCatalogPath(kind, category, subcategory);
    const fields = [sku, string(body.name, '부품명', 100), category, string(body.unit, '단위', 15),
      integer(body.price, '판매 단가'), integer(body.minimum, '안전 재고', 0, 1000000), kind, subcategory];
    if (id) {
      run('UPDATE parts SET sku = ?, name = ?, category = ?, unit = ?, price = ?, minimum = ?, kind = ?, subcategory = ? WHERE id = ?', ...fields, id);
      return id;
    }
    const opening = integer(body.stock, '초기 재고', 0, 1000000);
    const newId = run('INSERT INTO parts (sku, name, category, unit, price, minimum, kind, subcategory) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ...fields).lastInsertRowid;
    if (opening) movePart(newId, opening, '초기 재고 등록');
    return newId;
  });
}

function adjustPart(id, body) {
  const quantity = integer(body.quantity, '수량', 1, 1000000);
  if (!['in', 'out'].includes(body.direction)) throw new InputError('입고 또는 출고를 선택해 주세요.');
  const memo = string(body.memo ?? '', '비고', 250, false);
  transaction(() => movePart(id, body.direction === 'in' ? quantity : -quantity, memo));
  return id;
}

// 시각은 서버가 상태를 저장할 때 찍고 일반 수정에선 바꾸지 않는다. 완료에서 정비 중으로
// 돌아가면 최초 시작 시각을 이어 쓰고, 접수로 돌리면 다음 정비 시작을 위해 두 칸을 비운다.
function jobTiming(old, stage, now) {
  if (stage === 'received') return [null, null];
  const enteringWork = old?.stage === 'received' && stage === 'working';
  const enteringDone = old?.stage === 'working' && stage === 'done';
  return [enteringWork ? now : old?.started_at ?? null,
    enteringDone ? now : stage === 'working' ? null : old?.completed_at ?? null];
}

// 가격은 차감 시각에 기록한다. 접수 중에는 부품 목록을 적어 둘 수 있고, 시작을
// 확정했을 때 상태·시각·재고를 한 거래에서 바꾼다. 부품 하나가 부족해도 전부 되감는다.
function saveJob(id, body, onSaved) {
  return transaction(() => {
    const vehicleId = integer(body.vehicleId, '오토바이', 1);
    requireRow('SELECT id FROM vehicles WHERE id = ?', vehicleId, '오토바이');
    if (!stages.includes(body.stage)) throw new InputError('정비 상태를 확인해 주세요.');
    const old = id ? requireRow(`SELECT stage, revision, arrival_time, catalog_id, started_at, completed_at,
      stock_source, stock_applied FROM jobs WHERE id = ?`, id, '정비') : null;
    if (old && old.revision !== body.revision) {
      throw new InputError('다른 화면에서 먼저 저장했습니다. 페이지를 새로고침한 뒤 정비를 다시 열어 주세요.', 409);
    }
    if ((!old && body.stage !== 'received') || (old?.stage === 'cancelled' && !['received', 'cancelled'].includes(body.stage))) {
      throw new InputError('차량을 접수한 뒤 정비를 시작해 주세요.');
    }
    if (old?.stage === 'received' && body.stage === 'done') {
      throw new InputError('정비를 시작한 뒤 완료할 수 있습니다.');
    }
    const starting = old?.stage === 'received' && body.stage === 'working';
    const source = body.stockSource ?? old?.stock_source ?? '';
    if (![...jobStockSources, ''].includes(source)) throw new InputError('부품 출처를 확인해 주세요.');
    if (activeWork.includes(body.stage) && !source && old?.stock_source) {
      throw new InputError('진행 중인 작업의 부품 출처를 선택해 주세요.');
    }
    if (starting && (body.confirmStart !== true || !jobStockSources.includes(body.stockSource))) {
      throw new InputError('정비를 시작하려면 부품 출처를 확인해 주세요.');
    }
    const catalogId = body.catalogId === undefined ? old?.catalog_id ?? null :
      integer(body.catalogId, '작업 소분류', 1, 100000000, true);
    const category = catalogId == null ? null :
      one(catalogQuery + " WHERE id = ? AND scope = 'jobs' AND level = 2", catalogId);
    if (catalogId != null && !category) throw new InputError('작업 소분류를 다시 선택해 주세요.');
    const customTitle = string(body.title ?? '', '작업명', 120, !category);
    // 빠른 접수에서는 소분류 이름을 작업명으로 쓴다. 구버전 접수의 자유 작업명도 계속 읽고 저장한다.
    const fields = [vehicleId, date(body.date), body.stage, customTitle || category.name,
      string(body.note ?? '', '비고', 2000, false),
      integer(body.odometer, '주행거리', 0, 9999999, true), integer(body.labor, '공임'),
      clock(body.arrivalTime ?? old?.arrival_time), catalogId];
    if (!Array.isArray(body.items) || body.items.length > 40) throw new InputError('사용 부품은 최대 40종류까지 입력할 수 있습니다.');
    const previous = new Map((id ? all('SELECT part_id AS partId, quantity, unit_price AS price FROM job_parts WHERE job_id = ?', id) : [])
      .map(item => [item.partId, item]));
    const next = new Map();
    for (const item of body.items) {
      if (!item || typeof item !== 'object') throw new InputError('사용 부품을 확인해 주세요.');
      const partId = integer(item.partId, '부품', 1);
      if (next.has(partId)) throw new InputError('같은 부품은 한 줄에 수량을 합쳐 주세요.');
      const part = requireRow('SELECT price FROM parts WHERE id = ?', partId, '부품');
      next.set(partId, { quantity: integer(item.quantity, '사용 수량', 1, 1000000),
        price: (old?.stock_applied || old?.stage === 'cancelled') && previous.has(partId) ?
          previous.get(partId).price : part.price });
    }
    if (source !== 'shop' && next.size) throw new InputError('매장 재고를 선택한 경우에만 재고 부품을 지정할 수 있습니다.');
    if (source === 'shop' && activeWork.includes(body.stage) && !next.size) {
      throw new InputError('사용할 매장 부품과 수량을 한 가지 이상 입력해 주세요.');
    }
    const stockApplied = source === 'shop' && next.size > 0 && (activeWork.includes(body.stage) ||
      (body.stage === 'received' && old?.stage === 'received' && old.stock_applied));
    fields.push(...jobTiming(old, body.stage, new Date().toISOString()), source, Number(Boolean(stockApplied)));
    if (id) {
      run(`UPDATE jobs SET vehicle_id = ?, date = ?, stage = ?, title = ?, note = ?, odometer = ?, labor = ?,
        arrival_time = ?, catalog_id = ?, started_at = ?, completed_at = ?, stock_source = ?, stock_applied = ?,
        revision = revision + 1 WHERE id = ?`,
        ...fields, id);
      run('DELETE FROM job_parts WHERE job_id = ?', id);
    } else {
      id = run(`INSERT INTO jobs (vehicle_id, date, stage, title, note, odometer, labor, arrival_time, catalog_id,
        started_at, completed_at, stock_source, stock_applied) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ...fields).lastInsertRowid;
    }
    for (const partId of new Set([...previous.keys(), ...next.keys()])) {
      const usedBefore = old?.stock_applied ? previous.get(partId)?.quantity ?? 0 : 0;
      const usedAfter = stockApplied ? next.get(partId)?.quantity ?? 0 : 0;
      const delta = usedBefore - usedAfter;
      if (delta) movePart(partId, delta, delta < 0 ? '정비 부품 사용' : '정비 부품 반환', id);
    }
    for (const [partId, item] of next) {
      run('INSERT INTO job_parts (job_id, part_id, quantity, unit_price) VALUES (?, ?, ?, ?)', id, partId, item.quantity, item.price);
    }
    jobSms.updateJob(id, old?.stage, body.stage, vehicleId);
    if (onSaved) onSaved(id);
    return id;
  });
}

const localDate = (offset = 0) => koreaMinute(Date.now() + offset * 86400000).slice(0, 10);
const jobMinute = job => job.date + 'T' + (job.arrivalTime || '00:00');
const vehicleQuery = 'SELECT id, customer_id AS customerId, model, plate, year, memo, kind FROM vehicles';
const jobQuery = `SELECT id, vehicle_id AS vehicleId, date, stage, title, note, odometer, labor, revision,
  arrival_time AS arrivalTime, catalog_id AS catalogId, started_at AS startedAt, completed_at AS completedAt,
  stock_source AS stockSource, stock_applied AS stockApplied FROM jobs`;
const visitQuery = 'SELECT id, vehicle_id AS vehicleId, at, odometer, note FROM visits';
const planQuery = `SELECT id, vehicle_id AS vehicleId, label, baseline_at AS baselineAt, baseline_km AS baselineKm,
  baseline_job_id AS baselineJobId, interval_km AS intervalKm, interval_days AS intervalDays, active, cycle, revision FROM plans`;
const notificationQuery = `SELECT id, plan_id AS planId, cycle, state, number, message, provider_id AS providerId,
  provider_code AS providerCode, at FROM notifications`;

// 방문만 하고 돌아간 고객도 계기판을 남긴다. 실제 부품 사용이나 공임은 정비 장부에서만 바뀐다.
function saveVisit(id, body) {
  const vehicleId = integer(body.vehicleId, '오토바이', 1);
  requireRow('SELECT id FROM vehicles WHERE id = ?', vehicleId, '오토바이');
  const fields = [vehicleId, pastMinute(body.at), integer(body.odometer, '계기판 주행거리', 0, 9999999),
    string(body.note ?? '', '방문 메모', 1000, false)];
  if (!id) return run('INSERT INTO visits (vehicle_id, at, odometer, note) VALUES (?, ?, ?, ?)', ...fields).lastInsertRowid;
  requireRow('SELECT id FROM visits WHERE id = ?', id, '방문');
  run('UPDATE visits SET vehicle_id = ?, at = ?, odometer = ?, note = ? WHERE id = ?', ...fields, id);
  return id;
}

// '새 교체 기록'일 때만 발송 회차를 올린다. 이름·주기·입력 오류를 고친다고
// 이미 안내한 교체 회차가 새 안내 후보로 되살아나서는 안 된다.
function savePlan(id, body) {
  return transaction(() => {
    const old = id ? requireRow(planQuery + ' WHERE id = ?', id, '교체 기준') : null;
    if (old && old.revision !== body.revision) throw new InputError('다른 화면에서 교체 기준을 저장했습니다. 새로고침한 뒤 다시 열어 주세요.', 409);
    if (body.renew === true && !old) throw new InputError('새 교체 회차를 시작하려면 기존 기준을 선택해 주세요.');
    const vehicleId = integer(body.vehicleId, '오토바이', 1);
    requireRow('SELECT id FROM vehicles WHERE id = ?', vehicleId, '오토바이');
    if (old && old.vehicleId !== vehicleId) throw new InputError('교체 기준은 기존 차량에만 저장할 수 있습니다.');
    const intervalKm = integer(body.intervalKm, '교체 주행거리', 1, 9999999, true);
    const intervalDays = integer(body.intervalDays, '교체 주기 일수', 1, 3650, true);
    if (intervalKm == null && intervalDays == null) throw new InputError('거리나 기간 중 하나 이상을 입력해 주세요.');
    if (typeof body.active !== 'boolean') throw new InputError('안내 사용 여부를 확인해 주세요.');
    const baselineJobId = integer(body.baselineJobId, '기준 정비', 1, 100000000, true);
    let baseline;
    if (baselineJobId) {
      const job = requireRow(jobQuery + ' WHERE id = ?', baselineJobId, '기준 정비');
      if (job.stage !== 'done' || job.vehicleId !== vehicleId) throw new InputError('이 차량의 완료 정비만 교체 기준으로 연결할 수 있습니다.');
      baseline = [pastMinute(jobMinute(job)), job.odometer];
    } else {
      baseline = [pastMinute(body.baselineAt), integer(body.baselineKm, '교체 당시 계기판', 0, 9999999, true)];
    }
    if (intervalKm != null && baseline[1] == null) throw new InputError('거리 기준에는 교체 당시 계기판 주행거리가 필요합니다.');
    if (body.renew === true && baseline[0] <= old.baselineAt) {
      throw new InputError('새 교체 시각은 지난 교체 기록보다 이후여야 합니다.');
    }
    const fields = [vehicleId, string(body.label, '관리 항목', 70), ...baseline, baselineJobId,
      intervalKm, intervalDays, Number(body.active)];
    if (!id) return run(`INSERT INTO plans (vehicle_id, label, baseline_at, baseline_km, baseline_job_id, interval_km, interval_days, active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, ...fields).lastInsertRowid;
    run(`UPDATE plans SET vehicle_id = ?, label = ?, baseline_at = ?, baseline_km = ?, baseline_job_id = ?,
      interval_km = ?, interval_days = ?, active = ?, cycle = cycle + ?, revision = revision + 1 WHERE id = ?`,
      ...fields, Number(body.renew === true), id);
    return id;
  });
}

// 정비 접수에 적은 계기판과 별도 방문 계기판을 같은 판정에 사용한다.
// 같은 날의 시각 없는 정비 거리와 명시적인 방문 시각이 겹치면 시간까지 남긴 기록을 우선한다.
function readingSamples(visits, jobs) {
  const eligible = jobs.filter(job => job.stage !== 'cancelled' && job.odometer != null);
  const timedDays = new Set([...visits.map(visit => visit.at.slice(0, 10)),
    ...eligible.filter(job => job.arrivalTime).map(job => job.date)]);
  return [...visits, ...eligible.filter(job => job.arrivalTime || !timedDays.has(job.date))
    .map(job => ({ at: jobMinute(job), odometer: job.odometer }))];
}

function assessPlan(plan, samples, jobs, now) {
  const source = jobs.find(job => job.id === plan.baselineJobId);
  const sourceValid = !plan.baselineJobId || (source?.stage === 'done' && source.vehicleId === plan.vehicleId &&
    jobMinute(source) === plan.baselineAt && source.odometer === plan.baselineKm);
  return { ...evaluatePlan({ ...plan, sourceValid }, samples, now), sourceInvalid: !sourceValid };
}

// 정비 현황과 문자 상태를 같은 DB 조회에서 가져온다. 문자 원본과 대기열은
// 접수 시각까지 맞춰 결합해, 취소된 이전 대기열이 새 회차의 상태를 가리지 않게 한다.
function phoneRepairs(filter, offset, limit) {
  const scope = filter === 'active' ? "WHERE j.stage IN ('received','working')" :
    filter === 'all' ? '' : 'WHERE j.stage = ?';
  const args = filter === 'active' || filter === 'all' ? [] : [filter];
  return all(`SELECT j.id, j.title, j.stage, j.date, j.arrival_time AS arrivalTime,
    j.started_at AS startedAt, j.completed_at AS completedAt, v.model, v.plate,
    COALESCE(ds.state, ns.state) AS startSms, COALESCE(dc.state, nc.state) AS completeSms
    FROM jobs j JOIN vehicles v ON v.id = j.vehicle_id
    LEFT JOIN job_sms ns ON ns.job_id = j.id AND ns.event = 'start'
    LEFT JOIN job_sms nc ON nc.job_id = j.id AND nc.event = 'complete'
    LEFT JOIN phone_sms_dispatch ds ON ds.kind = 'job' AND ds.source_id = ns.id AND ds.source_version = ns.queued_at
    LEFT JOIN phone_sms_dispatch dc ON dc.kind = 'job' AND dc.source_id = nc.id AND dc.source_version = nc.queued_at
    ${scope}
    ORDER BY CASE j.stage WHEN 'working' THEN 0 WHEN 'received' THEN 1 WHEN 'done' THEN 2 ELSE 3 END,
      CASE j.stage WHEN 'done' THEN j.completed_at WHEN 'working' THEN j.started_at END DESC,
      j.date DESC, j.arrival_time DESC, j.id DESC LIMIT ? OFFSET ?`, ...args, limit, offset);
}

let maintenanceCache;
function maintenanceLedger(now = Date.now()) {
  const key = `${versions().maintenance}:${Math.floor(now / 60000)}`;
  if (maintenanceCache?.key === key) return maintenanceCache;
  const vehicles = all(vehicleQuery + ' ORDER BY id DESC');
  const visits = all(visitQuery + ' ORDER BY at DESC, id DESC');
  const jobs = all(jobQuery + ' ORDER BY date DESC, id DESC');
  const visitsByVehicle = Map.groupBy(visits, row => row.vehicleId);
  const jobsByVehicle = Map.groupBy(jobs, row => row.vehicleId);
  const samplesByVehicle = new Map(vehicles.map(vehicle => [vehicle.id,
    readingSamples(visitsByVehicle.get(vehicle.id) ?? [], jobsByVehicle.get(vehicle.id) ?? [])]));
  const plans = all(planQuery + ' ORDER BY id DESC').map(plan => ({ ...plan, active: Boolean(plan.active),
    ...assessPlan(plan, samplesByVehicle.get(plan.vehicleId) ?? [], jobsByVehicle.get(plan.vehicleId) ?? [], now) }));
  // 폰마다 같은 차량 기록으로 거리를 재계산하지 않는다. 기록이 바뀌지 않아도
  // 경과 시간으로 판정이 바뀔 수 있으므로 분 경계에서 계산을 다시 한다.
  const byId = new Map(vehicles.map(row => [row.id, row]));
  const rank = { due: 0, soon: 1, check: 2, insufficient: 3, later: 4, paused: 5 };
  const mobilePlans = plans.map(plan => {
    const vehicle = byId.get(plan.vehicleId);
    return {
      id: plan.id, label: plan.label, model: vehicle?.model, plate: vehicle?.plate, baselineAt: plan.baselineAt,
      intervalKm: plan.intervalKm, intervalDays: plan.intervalDays, status: plan.status,
      target: plan.target, remaining: plan.sourceInvalid ? null : plan.remaining,
      distanceBasis: plan.distanceBasis, measured: plan.evidence.latest?.odometer,
      estimated: plan.evidence.estimated,
      dueDate: !plan.sourceInvalid && plan.intervalDays != null ?
        koreaMinute(Date.parse(plan.baselineAt + '+09:00') + plan.intervalDays * 86400000) : null,
    };
  }).sort((a, b) => rank[a.status] - rank[b.status] || b.id - a.id);
  maintenanceCache = { key, vehicles, visits, jobs, visitsByVehicle, jobsByVehicle, samplesByVehicle, plans, mobilePlans };
  return maintenanceCache;
}

function phoneDirectory(section, offset, limit, filter) {
  if (section === 'jobs') return phoneRepairs(filter, offset, limit);
  if (section === 'schedules') return all(`SELECT c.name, c.phone, s.interval_days AS intervalDays,
    s.next_at AS nextAt, s.enabled, s.message FROM sms_schedules s JOIN customers c ON c.id = s.customer_id
    ORDER BY s.enabled DESC, s.next_at, c.id LIMIT ? OFFSET ?`, limit, offset).map(({ phone, enabled, ...row }) => ({
    ...row, enabled: Boolean(enabled), lastDigits: mobileNumber(phone).slice(-4),
  }));
  return maintenanceLedger().mobilePlans.slice(offset, offset + limit);
}

// 직원 앱의 쓰기 요청은 필요한 필드만 받아 기존 정비 저장 경로로 전달한다.
// 전체 고객 장부와 PC 관리자 API는 계속 PC 루프백에 둔다.
function phoneWork(body, device, audit) {
  const action = body.action;
  if (['vehicles', 'parts', 'recipients'].includes(action)) {
    const query = typeof body.query === 'string' ? body.query.trim().slice(0, 80) : '';
    if (action === 'vehicles') return { rows: all(`SELECT v.id, v.model, v.plate, c.name AS customer
      FROM vehicles v JOIN customers c ON c.id = v.customer_id
      WHERE instr(lower(v.model || ' ' || v.plate || ' ' || c.name), lower(?)) > 0
      ORDER BY v.id DESC LIMIT 12`, query) };
    if (action === 'parts') return { rows: all(`SELECT id, name, sku, stock, unit FROM parts
      WHERE stock > 0 AND instr(lower(name || ' ' || sku || ' ' || category || ' ' || subcategory), lower(?)) > 0
      ORDER BY name, id LIMIT 12`, query) };
    if (device.role !== 'owner') throw new InputError('사장 계정에서 문자 수신자를 선택해 주세요.', 403);
    const candidates = all(`SELECT id, name, phone FROM customers WHERE sms_allowed = 1
      AND instr(lower(name || ' ' || phone), lower(?)) > 0 ORDER BY name, id LIMIT 12`, query);
    return { rows: candidates.map(row => ({ ...row, phone: mobileNumber(row.phone) })).filter(row => row.phone) };
  }
  if (action === 'intake') {
    const requestId = body.requestId;
    if (typeof requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(requestId)) throw new InputError('접수 요청을 확인해 주세요.');
    const duplicate = one('SELECT job_id AS id FROM workshop_mobile_intake WHERE device_id = ? AND request_id = ?',
      device.id, requestId);
    if (duplicate) return duplicate;
    const [date, arrivalTime] = koreaMinute().split('T');
    const id = saveJob(null, { vehicleId: body.vehicleId, title: body.title, date, arrivalTime,
      stage: 'received', note: body.note, odometer: body.odometer, labor: 0, items: [] }, id => {
      run('INSERT INTO workshop_mobile_intake VALUES (?, ?, ?)', device.id, requestId, id);
      audit('repair-intake', id);
    });
    return { id };
  }
  if (action !== 'job' && action !== 'transition') throw new InputError('지원하지 않는 정비 작업입니다.', 404);
  const job = requireRow(jobQuery + ' WHERE id = ?', integer(body.jobId, '정비', 1), '정비');
  const items = all(`SELECT i.part_id AS partId, i.quantity, p.name, p.stock, p.unit
    FROM job_parts i JOIN parts p ON p.id = i.part_id WHERE i.job_id = ? ORDER BY i.part_id`, job.id);
  if (action === 'job') return { id: job.id, title: job.title, stage: job.stage, revision: job.revision, stockSource: job.stockSource, items };
  if (job.revision !== body.revision) throw new InputError('다른 화면에서 먼저 저장했습니다. 작업을 다시 열어 주세요.', 409);
  const starting = job.stage === 'received' && body.stage === 'working';
  if (!starting && !(job.stage === 'working' && body.stage === 'done')) throw new InputError('현재 정비 상태에서 선택할 수 없는 작업입니다.', 409);
  const id = saveJob(job.id, { ...job, stage: body.stage,
    confirmStart: starting && body.confirmed === true,
    stockSource: starting ? body.stockSource : job.stockSource,
    items: starting ? body.items : items,
  }, id => audit(starting ? 'repair-start' : 'repair-complete', id));
  return { id };
}

const scheduleQuery = `SELECT customer_id AS customerId, message, interval_days AS intervalDays,
  next_at AS nextAt, enabled, revision FROM sms_schedules`;
const smsLogQuery = `SELECT id, customer_id AS customerId, due_at AS dueAt, number, message, at, state,
  provider_id AS providerId, provider_code AS providerCode FROM sms_schedule_log`;
const nextSmsAt = (days, now = Date.now()) => new Date(now + days * 86400000).toISOString();
const smsCustomer = id => requireRow('SELECT phone, sms_allowed FROM customers WHERE id = ?', id, '고객');

function requireSmsConsent(customer) {
  const phone = mobileNumber(customer.phone);
  if (!customer.sms_allowed || !phone) throw new InputError('문자 수신 동의와 010 휴대전화 번호를 확인해 주세요.', 409);
  return phone;
}

// 문구만 바꾸면 이미 잡힌 날짜를 유지한다. 주기가 바뀌거나 일시 중지 후
// 재개하면 설정하는 날부터 새 주기를 센다.
function saveSmsSchedule(id, body, mode) {
  return transaction(() => {
    const customer = smsCustomer(id);
    const current = one(scheduleQuery + ' WHERE customer_id = ?', id);
    if ((current?.revision ?? null) !== (body.revision ?? null)) {
      throw new InputError('문자 설정이 변경되었습니다. 새로고침 후 다시 확인해 주세요.', 409);
    }
    if (mode === 'state' && (!current || typeof body.enabled !== 'boolean')) throw new InputError('문자 사용 상태를 확인해 주세요.');
    const enabled = mode === 'state' ? body.enabled : Boolean(current?.enabled ?? true);
    if (enabled) requireSmsConsent(customer);
    const intervalDays = mode === 'state' ? current.intervalDays : integer(body.intervalDays, '전송 주기', 1, 3650);
    if (mode !== 'state') {
      string(body.message, '문자 텍스트', 660);
      if (body.message.length > 660) throw new InputError('문자 텍스트를 660자 이내로 입력해 주세요.');
    }
    const message = mode === 'state' ? current.message : body.message;
    const nextAt = current && current.intervalDays === intervalDays && (!enabled || current.enabled) ?
      current.nextAt : nextSmsAt(intervalDays);
    run(`INSERT INTO sms_schedules (customer_id, message, interval_days, next_at, enabled) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(customer_id) DO UPDATE SET message = excluded.message, interval_days = excluded.interval_days,
      next_at = excluded.next_at, enabled = excluded.enabled, revision = sms_schedules.revision + 1`,
    id, message, intervalDays, nextAt, Number(enabled));
    return { id, nextAt };
  });
}

// 발송 전에 이번 회차를 기록하고 다음 날짜를 확정한다. 앱이 발송 직후 종료되거나
// 여러 회차 동안 꺼져 있어도 같은 회차를 다시 보내거나 지난 문자를 몰아서 보내지 않는다.
function claimSms(id, method, expected) {
  const reserve = () => {
    const schedule = one(scheduleQuery + ' WHERE customer_id = ?', id);
    const now = new Date().toISOString();
    if (!schedule?.enabled || schedule.nextAt > now || (expected && (schedule.nextAt !== expected.nextAt || schedule.revision !== expected.revision))) {
      if (method === 'manual') throw new InputError('현재 발송 예정인 회차를 다시 확인해 주세요.', 409);
      return null;
    }
    const customer = smsCustomer(id);
    const phone = method === 'manual' ? requireSmsConsent(customer) : customer.sms_allowed && mobileNumber(customer.phone);
    if (!phone) return null;
    if (expected && phone !== expected.number) throw new InputError('연락처가 달라졌습니다. 받는 번호를 다시 확인해 주세요.', 409);
    const entry = run(`INSERT INTO sms_schedule_log (customer_id, due_at, number, message, at, state)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(customer_id, due_at) DO NOTHING`,
    id, schedule.nextAt, phone, schedule.message, now, method === 'manual' ? 'manual' : 'pending');
    if (!entry.changes) {
      if (method === 'manual') throw new InputError('이미 이 회차를 기록했습니다.', 409);
      return null;
    }
    run('UPDATE sms_schedules SET next_at = ?, revision = revision + 1 WHERE customer_id = ?',
      nextSmsAt(schedule.intervalDays, Date.parse(now)), id);
    return { id: entry.lastInsertRowid, number: phone, message: schedule.message };
  };
  // 매장폰 예약은 발송 ID를 기록하는 바깥 트랜잭션에 참여한다.
  return method === 'phone' ? reserve() : transaction(reserve);
}

function recordManualSms(id, body) {
  if (sms || phoneSms.exclusive()) throw new InputError('연결된 문자 서비스가 이 회차를 처리합니다.', 409);
  if (body.confirmed !== true) throw new InputError('직접 발송 사실을 확인해 주세요.');
  const result = claimSms(id, 'manual', {
    nextAt: string(body.nextAt, '발송 예정 시각', 30), revision: integer(body.revision, '설정 번호', 1),
    number: string(body.number, '수신 번호', 11),
  });
  return { id, eventId: result.id };
}

let checkingSms = false;
async function sendDueSms() {
  if (!sms || phoneSms.exclusive() || checkingSms) return;
  checkingSms = true;
  try {
    run("UPDATE sms_schedule_log SET state = 'unknown' WHERE state = 'pending' AND at < ?", new Date(Date.now() - 120000).toISOString());
    const due = all(`SELECT s.customer_id AS id FROM sms_schedules s JOIN customers c ON c.id = s.customer_id
      WHERE s.enabled = 1 AND c.sms_allowed = 1 AND s.next_at <= ? ORDER BY s.next_at LIMIT 25`, new Date().toISOString());
    for (const customer of due) {
      if (phoneSms.exclusive()) break;
      const entry = claimSms(customer.id, 'provider');
      if (!entry) continue;
      const result = await submitSms(sms, entry.number, entry.message, `periodic-${entry.id}`);
      run("UPDATE sms_schedule_log SET state = ?, provider_id = ?, provider_code = ? WHERE id = ? AND state = 'pending'",
        result.state, result.providerId ?? null, result.code ?? null, entry.id);
    }
  } catch (error) {
    console.error('주기 문자 처리 오류', error.code ?? error.name);
  } finally {
    checkingSms = false;
  }
}

// 연습 장부는 다른 파일에 들어간다. 실제 장부의 첫 화면은 빈 데이터로 열린다.
function seedDemo() {
  if (one("SELECT key FROM metadata WHERE key = 'seeded'")) return;
  const customers = [
    ['김민준', '010-0000-1201', '출퇴근용'], ['이서연', '010-0000-1202', ''],
    ['박준호', '010-0000-1203', '방문 전 연락 요청'], ['최유진', '010-0000-1204', ''],
    ['정현우', '010-0000-1205', ''], ['한지민', '010-0000-1206', ''],
  ];
  const vehicles = [
    ['Honda PCX 125', '서울 강남 가 1250', 2023], ['Yamaha NMAX 125', '서울 송파 나 3018', 2024],
    ['Yamaha XMAX 300', '서울 강동 다 8164', 2022], ['Honda FORZA 350', '경기 성남 라 4921', 2024],
    ['Honda Super Cub 110', '서울 서초 가 8925', 2021], ['Honda ADV 160', '경기 하남 나 6031', 2025],
  ];
  vehicles.forEach(([model, plate, year], index) => {
    const [name, phone, note] = customers[index];
    const tags = [['단골', '출퇴근'], ['출퇴근'], ['장거리'], ['단골'], ['업무용'], ['신규']][index];
    saveVehicle(null, { customerId: saveCustomer(null, { name, phone, note, tags, smsAllowed: index < 3 }),
      model, plate, year, memo: '', kind: index === 4 ? '언더본' : '스쿠터' });
  });
  [
    ['OIL-10W40', '엔진오일 10W-40', '공용', '오일·케미컬', '엔진오일', '통', 18000, 5, 17],
    ['BRK-F-PCX', 'PCX 앞 브레이크 패드', '스쿠터', '브레이크', '앞 패드', '세트', 32000, 3, 3],
    ['BLT-NMAX', 'NMAX 구동 벨트', '스쿠터', '구동계', '구동 벨트', '개', 56000, 3, 2],
    ['FLT-XMAX', 'XMAX 에어필터', '스쿠터', '필터', '에어필터', '개', 25000, 2, 5],
    ['SPK-CR8E', '점화플러그 CR8E', '공용', '전장', '점화플러그', '개', 14000, 3, 9],
    ['BTY-YTZ7S', '배터리 YTZ7S', '스쿠터', '전장', '배터리', '개', 79000, 2, 0],
  ].forEach(([sku, name, kind, category, subcategory, unit, price, minimum, stock]) =>
    savePart(null, { sku, name, kind, category, subcategory, unit, price, minimum, stock }));
  [
    [6, -6, 'done', '엔진오일 교환', 15000, 1], [1, -5, 'done', '기본 점검', 20000],
    [4, -5, 'done', '엔진오일 교환', 15000, 1], [5, -4, 'done', '점화 상태 점검', 20000, 5],
    [3, -2, 'done', '에어필터 교환', 20000, 4], [6, -2, 'done', '운행 전 안전 점검', 20000],
    [5, -2, 'done', '정기 점검', 25000], [4, -1, 'received', '앞 타이어 공기압 점검', 10000],
    [4, 0, 'done', '엔진오일 및 기본 점검', 18000, 1], [3, 0, 'received', '시동 불량 점검', 25000],
    [2, 0, 'working', '구동계 소음 점검', 35000], [1, 0, 'working', '앞 브레이크 패드 교환', 22000, 2],
  ].forEach(([vehicleId, offset, stage, title, labor, partId]) => {
    const receipt = { vehicleId, date: localDate(offset), stage: 'received', title, labor, note: '', odometer: null,
      stockSource: partId ? 'shop' : 'none', items: partId ? [{ partId, quantity: 1 }] : [] };
    const id = saveJob(null, receipt);
    if (stage === 'received') return;
    saveJob(id, { ...receipt, stage: 'working', revision: 1, confirmStart: true });
    if (stage === 'done') saveJob(id, { ...receipt, stage: 'done', revision: 2 });
    // 예시 장부에서 지난 정비의 시작·완료 표시를 시연한다. 실제 장부는 위 서버 시계만 사용한다.
    const finished = Date.now() + offset * 86400000 - 10 * 60000;
    run('UPDATE jobs SET started_at = ?, completed_at = ? WHERE id = ?',
      new Date(finished - 30 * 60000).toISOString(), stage === 'done' ? new Date(finished).toISOString() : null, id);
  });
  saveVisit(null, { vehicleId: 1, at: localDate(-20) + 'T10:00', odometer: 11400, note: '공기압 확인' });
  saveVisit(null, { vehicleId: 1, at: localDate(-5) + 'T10:00', odometer: 11920, note: '방문 때 계기판 확인' });
  savePlan(null, { vehicleId: 1, label: '엔진오일 교체', baselineAt: localDate(-30) + 'T10:00', baselineKm: 11000,
    intervalKm: 1000, intervalDays: 90, active: true });
  savePlan(null, { vehicleId: 2, label: '구동계 점검', baselineAt: localDate(-26) + 'T10:00',
    intervalDays: 30, active: true });
  savePlan(null, { vehicleId: 3, label: '1,000 km 점검', baselineAt: localDate(-7) + 'T10:00', baselineKm: 28500,
    intervalKm: 1000, active: true });
  run("INSERT INTO metadata (key) VALUES ('seeded')");
}
if (demo) seedDemo();

let desktopCache;
function snapshot() {
  const now = Date.now();
  const key = `${versions().revision}:${Math.floor(now / 5000)}`;
  if (desktopCache?.key === key) return { ...desktopCache.value, phoneSms: phonePanel() };
  const customers = all(`SELECT id, name, phone, note, created, tags, sms_allowed AS smsAllowed, sms_consent_at AS smsConsentAt,
    job_sms_allowed AS jobSmsAllowed, job_sms_consent_at AS jobSmsConsentAt
    FROM customers ORDER BY id DESC`).map(customer => ({ ...customer, tags: JSON.parse(customer.tags),
    smsAllowed: Boolean(customer.smsAllowed), jobSmsAllowed: Boolean(customer.jobSmsAllowed), mobile: mobileNumber(customer.phone) }));
  const { vehicles, visits, jobs, visitsByVehicle, jobsByVehicle, samplesByVehicle, plans } = maintenanceLedger(now);
  const notices = all(notificationQuery + ' ORDER BY id DESC');
  const noticesByPlan = Map.groupBy(notices, notice => notice.planId);
  const schedules = new Map(all(scheduleQuery).map(row => [row.customerId, row]));
  const smsHistory = Map.groupBy(all(`SELECT id, customerId, dueAt, number, message, at, state, providerId, providerCode FROM (
    SELECT history.*, ROW_NUMBER() OVER (PARTITION BY customerId ORDER BY id DESC) AS row_number
    FROM (${smsLogQuery}) history) WHERE row_number <= 10 ORDER BY id DESC`)
    .map(row => row.state === 'pending' && now - Date.parse(row.at) >= 120000 ? { ...row, state: 'unknown' } : row),
  row => row.customerId);
  const lastVisit = new Map();
  const localNow = koreaMinute(now);
  for (const vehicle of vehicles) {
    for (const at of [...(visitsByVehicle.get(vehicle.id) ?? []).map(visit => visit.at),
      ...(jobsByVehicle.get(vehicle.id) ?? []).filter(job => job.stage !== 'cancelled').map(jobMinute)]) {
      if (at <= localNow && at > (lastVisit.get(vehicle.customerId) ?? '')) lastVisit.set(vehicle.customerId, at);
    }
  }
  const value = {
    demo, smsReady: Boolean(sms) || phoneSms.exclusive(), smsWorkflow: 1, jobSms: jobSms.records(),
    customers: customers.map(customer => ({ ...customer, lastVisitAt: lastVisit.get(customer.id) ?? null,
      smsSchedule: schedules.get(customer.id) ?? null, smsHistory: smsHistory.get(customer.id) ?? [] })),
    vehicles: vehicles.map(vehicle => ({ ...vehicle, mileage: estimateMileage(samplesByVehicle.get(vehicle.id), now) })),
    visits, plans: plans.map(plan => ({ ...plan, notices: noticesByPlan.get(plan.id) ?? [] })),
    jobWorkflow: 1, catalog: all(catalogQuery + ' ORDER BY id'),
    parts: all('SELECT * FROM parts ORDER BY id DESC'),
    jobs,
    items: all('SELECT job_id AS jobId, part_id AS partId, quantity, unit_price AS price FROM job_parts'),
  };
  // 발송폰 생존 시각은 DB를 바꾸지 않으므로 캐시 바깥에서 조회한다.
  desktopCache = { key, value };
  return { ...value, phoneSms: phonePanel() };
}

const routes = { customers: saveCustomer, vehicles: saveVehicle, parts: savePart, jobs: saveJob, visits: saveVisit, plans: savePlan };
const assets = new Map([['/', ['index.html', 'text/html']], ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']], ['/icon.svg', ['icon.svg', 'image/svg+xml']],
  ['/qr.js', ['vendor/qrcode.js', 'text/javascript']], ['/pair-phone', ['pair-phone.html', 'text/html']],
  ['/pair-phone.css', ['pair-phone.css', 'text/css']], ['/pair-phone.js', ['pair-phone.js', 'text/javascript']]]);

function response(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function readBody(req, maxLength = 65536) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new InputError('JSON 요청이 필요합니다.', 415);
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > maxLength) throw new InputError('입력 내용이 너무 깁니다.', 413);
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new InputError('입력 내용을 확인해 주세요.');
  }
}

let preparingPhoneMode = false;
let settingUpPhone = false;
let bridgeOpening;
let lastBridgeError;

function openConfiguredPhoneBridge() {
  if (phoneSms.linked()) return Promise.resolve(true);
  // Windows 로그인 직후에는 Wi-Fi보다 호스트가 먼저 올라올 수 있다. 설정
  // 화면의 요청과 백그라운드 재시도는 동일한 작업을 기다려 포트를 한 번만 연다.
  if (!bridgeOpening) bridgeOpening = startPhoneBridge({ file: bridgeConfig, phoneSms, response, readBody })
    .finally(() => { bridgeOpening = undefined; });
  return bridgeOpening;
}

async function retryPhoneBridge() {
  try {
    if (await openConfiguredPhoneBridge()) lastBridgeError = undefined;
  } catch (error) {
    const reason = error.code ?? error.message;
    if (reason !== lastBridgeError) console.error('매장폰 문자 서버를 시작하지 못했습니다.', reason);
    lastBridgeError = reason;
  }
}

function phonePanel(pairing = false) {
  // 페어링 창은 장치와 시험 상태만 읽는다. 문자 내용과 고객별 대기열은 장부에서 조회한다.
  const state = pairing ? phoneSms.status() : phoneSms.view();
  return state && { ...state, addresses: !state.configured && process.platform === 'win32' ? phoneBridgeAddresses() : [] };
}

async function setupPhone(body, pairing) {
  if (demo) throw new InputError('연습 장부에서는 연결 QR을 만들 수 없습니다.', 403);
  if (phoneSms.status().configured) return phonePanel(pairing);
  if (settingUpPhone) throw new InputError('매장폰 연결을 준비하고 있습니다.', 409);
  if (process.platform !== 'win32' || process.env.WORKSHOP_PHONE_CONFIG) {
    throw new InputError('이 PC는 연결 설정 파일을 별도로 지정해 실행해야 합니다.', 409);
  }
  if (!phoneBridgeAddresses().some(row => row.address === body.address)) {
    throw new InputError('휴대전화와 같은 공유기에 연결된 PC 주소를 선택해 주세요.');
  }
  settingUpPhone = true;
  try {
    // 앞선 시도가 주소 파일까지 만든 뒤 포트에서 막혔다면 기존 키를 그대로
    // 사용해 한 번 더 시작한다. QR에 담기는 인증서 지문도 그대로 유지된다.
    if (await openConfiguredPhoneBridge()) return phonePanel(pairing);
    // 사용자가 고른 어댑터만 연다. 사전 검증된 주소는 셸 문자열이 아닌 별도
    // 인자로 넘기고, Windows에 신뢰 등록이나 방화벽 변경을 요청하지 않는다.
    await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned',
      '-File', join(root, 'setup-phone-bridge.ps1'), '-Address', body.address, '-DataDir', dataDir],
    { windowsHide: true, timeout: 20_000 });
    await openConfiguredPhoneBridge();
    return phonePanel(pairing);
  } catch (error) {
    if (error.code === 'EADDRINUSE') throw new InputError('TCP 8175 포트가 사용 중입니다. 다른 프로그램을 확인해 주세요.', 409);
    throw new InputError('연결 주소를 설정하지 못했습니다. 기존 연결 설정이나 Windows PowerShell 실행 정책을 확인해 주세요.', 409);
  } finally { settingUpPhone = false; }
}

async function phoneAdmin(action, body, pairing = false) {
  if (action === 'setup') return setupPhone(body, pairing);
  if (action !== 'activate' || phoneSms.active()) {
    const result = phoneSms.admin(action, body);
    return action === 'pair' ? result : phonePanel(pairing);
  }
  phoneSms.assertActivation(body);
  if (preparingPhoneMode) throw new InputError('운영 전 백업을 진행 중입니다.', 409);
  preparingPhoneMode = true;
  const name = `pre-phone-${localDate()}-${randomUUID()}.sqlite`;
  const path = join(dataDir, name);
  try {
    // 실제 운영 전에는 저장 중인 WAL까지 반영한 장부 사본을 만든다. 백업에
    // 실패하면 기존 문자 모드로 남아 있고, 백업 중 연결 해제도 다시 검증한다.
    await backup(database, path);
    phoneSms.admin(action, body);
    return pairing ? phonePanel(true) : { ...phonePanel(), backup: name };
  } catch (error) {
    if (!phoneSms.active()) await rm(path, { force: true }).catch(() => {});
    throw error;
  } finally { preparingPhoneMode = false; }
}

async function handleRequest(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  try {
    // 루프백 호스트만 받으므로 외부 사이트의 가짜 호스트나 교차 출처 쓰기 요청은 닿지 못한다.
    if (req.headers.host !== `${host}:${port}` || req.headers['sec-fetch-site'] === 'cross-site' ||
      (req.headers.origin && req.headers.origin !== origin)) return response(res, 403, { error: '매장 PC의 앱 주소로 접속해 주세요.' });
    const path = new URL(req.url, origin).pathname;
    if (req.method === 'GET') {
      if (path === '/api/health') return response(res, 200, { app: 'pit-desk', demo, phonePairing: !demo,
        phoneRepairs: !demo, phoneMultiDevice: !demo, backgroundHost: process.env.WORKSHOP_MANAGED_HOST ?? null });
      if (assets.has(path)) {
        const [file, type] = assets.get(path);
        const bytes = await readFile(join(root, 'public', file));
        res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8` });
        return res.end(bytes);
      }
      if (path === '/api/state') return response(res, 200, snapshot());
      if (path === '/api/phone-sms') return response(res, 200, phonePanel());
      if (path === '/api/phone-pairing') return response(res, 200, phonePanel(true));
      const ledger = /^\/api\/parts\/(\d+)\/movements$/.exec(path);
      if (ledger) return response(res, 200, all('SELECT id, job_id AS jobId, delta, balance, memo, date FROM movements WHERE part_id = ? ORDER BY id DESC', Number(ledger[1])));
      if (path === '/api/backup') {
        const temp = join(dataDir, `backup-${randomUUID()}.sqlite`);
        try {
          // SQLite 백업 API로 저장 중인 WAL까지 반영된 복구용 파일을 만든다.
          await backup(database, temp);
          const bytes = await readFile(temp);
          res.writeHead(200, { 'Content-Type': 'application/octet-stream',
            'Content-Disposition': `attachment; filename="${demo ? 'workshop-demo' : 'workshop'}-${localDate()}.sqlite"` });
          return res.end(bytes);
        } finally {
          await rm(temp, { force: true }).catch(() => {});
        }
      }
    }
    const phoneRoute = /^\/api\/phone-sms\/(setup|pair|test|activate|revoke|approve|skip)$/.exec(path);
    if (phoneRoute && req.method === 'POST') return response(res, 200, await phoneAdmin(phoneRoute[1], await readBody(req)));
    const pairingRoute = /^\/api\/phone-pairing\/(setup|pair|test|activate|revoke|sender|sender-pause|sender-resume)$/.exec(path);
    if (pairingRoute && req.method === 'POST') return response(res, 200, await phoneAdmin(pairingRoute[1], await readBody(req), true));
    const movement = /^\/api\/parts\/(\d+)\/movements$/.exec(path);
    if (movement && req.method === 'POST') return response(res, 201, { id: adjustPart(Number(movement[1]), await readBody(req)) });
    if (path === '/api/catalog' && req.method === 'POST') return response(res, 201, saveCatalogEntry(await readBody(req)));
    const jobSmsRoute = /^\/api\/job-sms\/(\d+)\/manual$/.exec(path);
    if (jobSmsRoute && req.method === 'POST') {
      return response(res, 200, jobSms.recordManual(Number(jobSmsRoute[1]), await readBody(req)));
    }
    const smsRoute = /^\/api\/customers\/(\d+)\/sms(?:\/(state|manual))?$/.exec(path);
    if (smsRoute && req.method === 'POST') {
      const id = Number(smsRoute[1]);
      const body = await readBody(req);
      return response(res, 200, smsRoute[2] === 'manual' ? recordManualSms(id, body) : saveSmsSchedule(id, body, smsRoute[2]));
    }
    if (req.method === 'POST' && /^\/api\/(plans\/\d+\/notify|notifications\/\d+\/reconcile)$/.test(path)) {
      return response(res, 410, { error: '문자 기능이 고객별 주기 문자로 변경되었습니다. 화면을 새로고침해 주세요.' });
    }
    const record = /^\/api\/(customers|vehicles|parts|jobs|visits|plans)(?:\/(\d+))?$/.exec(path);
    if (record && (req.method === 'POST' && !record[2] || req.method === 'PUT' && record[2])) {
      const id = record[2] ? integer(Number(record[2]), '기록 번호', 1) : null;
      return response(res, id ? 200 : 201, { id: routes[record[1]](id, await readBody(req)) });
    }
    return response(res, 404, { error: '요청한 화면을 찾을 수 없습니다.' });
  } catch (error) {
    if (!(error instanceof InputError)) console.error(error);
    if (!res.headersSent) response(res, error.status || 500, { error: error.status ? error.message : '요청 처리 중 오류가 발생했습니다.' });
    else res.end();
  }
}

if (!demo) {
  await retryPhoneBridge();
  setInterval(() => { if (!phoneSms.linked()) void retryPhoneBridge(); }, 10000).unref();
  phoneSms.startMonitoring();
}
ready = true;
if (sms) {
  void sendDueSms();
  setInterval(() => void sendDueSms(), 30000).unref();
  void jobSms.sendDue();
  setInterval(() => void jobSms.sendDue(), 2500).unref();
}
console.log(`${appName}  ${origin}`);
await launchBrowser();
