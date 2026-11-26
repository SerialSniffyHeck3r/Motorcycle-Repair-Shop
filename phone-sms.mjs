import { randomUUID } from 'node:crypto';
import { mobileNumber } from './sms.mjs';
import { createPhoneDevices } from './phone-devices.mjs';

const dispatchSchema = `
  CREATE TABLE IF NOT EXISTS phone_sms_dispatch (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('job','periodic','test','manual')),
    source_id INTEGER NOT NULL, source_version TEXT NOT NULL,
    due_at TEXT NOT NULL, customer_id INTEGER, number TEXT NOT NULL, message TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('queued','review','approved','sending','sent','failed','unknown','skipped')),
    claimed_at TEXT, device_id TEXT, log_id INTEGER, code TEXT,
    updated_at TEXT NOT NULL, UNIQUE(kind, source_id, source_version)
  );
`;
const dispatchIndex = 'CREATE INDEX IF NOT EXISTS phone_sms_dispatch_queue ON phone_sms_dispatch(state, due_at);';
export const phoneSmsSchema = `
  CREATE TABLE IF NOT EXISTS phone_sms_config (
    id INTEGER PRIMARY KEY CHECK (id = 1), enabled INTEGER NOT NULL DEFAULT 0,
    device_id TEXT, device_name TEXT, token_hash TEXT
  );
  INSERT OR IGNORE INTO phone_sms_config (id) VALUES (1);
  ${dispatchSchema}
  ${dispatchIndex}
`;

export function upgradePhoneDispatch(database) {
  const table = database.prepare("SELECT sql FROM sqlite_master WHERE name = 'phone_sms_dispatch'").get();
  if (table.sql.includes("'manual'")) return;
  // 기존 발송 ID와 상태를 그대로 옮긴다. 업그레이드 전 폰이 보관 중인 결과도
  // 같은 ID로 제출하며, 이전에 인수한 문자가 다시 대기 상태로 돌아가지 않는다.
  database.exec('BEGIN IMMEDIATE');
  try {
    database.exec(`ALTER TABLE phone_sms_dispatch RENAME TO phone_sms_dispatch_previous;
      ${dispatchSchema}
      INSERT INTO phone_sms_dispatch SELECT * FROM phone_sms_dispatch_previous;
      DROP TABLE phone_sms_dispatch_previous;
      ${dispatchIndex}`);
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

const presenceMs = 15_000;
const maximumWaitMs = 25_000;
const resultMs = 120_000;
const dispatchLifetimeMs = 10_000;
const notices = `SELECT n.*, j.stage, j.vehicle_id AS current_vehicle_id, v.customer_id AS current_customer_id,
  c.job_sms_allowed AS allowed, c.phone, c.name FROM job_sms n JOIN jobs j ON j.id = n.job_id
  JOIN vehicles v ON v.id = j.vehicle_id JOIN customers c ON c.id = v.customer_id`;
const schedules = `SELECT s.*, c.name, c.phone, c.sms_allowed FROM sms_schedules s JOIN customers c ON c.id = s.customer_id`;
const queueQuery = `SELECT d.id, d.kind, d.state, d.due_at AS dueAt, d.updated_at AS updatedAt, d.number,
  d.message, d.code, c.name, n.event FROM phone_sms_dispatch d LEFT JOIN customers c ON c.id = d.customer_id
  LEFT JOIN job_sms n ON d.kind = 'job' AND n.id = d.source_id
  WHERE d.state IN ('review','approved','sending','queued')
  ORDER BY CASE WHEN d.state = 'review' THEN 0 ELSE 1 END, d.due_at, d.rowid`;
const historyQuery = `SELECT d.id, d.kind, d.state, d.updated_at AS updatedAt, d.number, d.code, c.name, n.event
  FROM phone_sms_dispatch d LEFT JOIN customers c ON c.id = d.customer_id
  LEFT JOIN job_sms n ON d.kind = 'job' AND n.id = d.source_id
  WHERE d.state IN ('sent','failed','unknown','skipped') ORDER BY d.updated_at DESC, d.rowid DESC`;
const phonePageSize = 5;
const repairFilters = ['active', 'received', 'working', 'done', 'all'];
const scheduleVersion = s => `${s.next_at}/${s.revision}`;
const sendableJob = row => row?.state === 'queued' && row.allowed &&
  row.stage === (row.event === 'start' ? 'working' : 'done') &&
  row.current_vehicle_id === row.vehicle_id && row.current_customer_id === row.customer_id &&
  mobileNumber(row.phone) === row.number;

export function createPhoneSms({ run, one, all, transaction, reservePeriodic, skipPeriodic, phoneDirectory, phoneWork,
  providerBusy, InputError, demo, now = Date.now, versions = () => ({}) }) {
  let config = one('SELECT * FROM phone_sms_config WHERE id = 1');
  let control = one('SELECT * FROM phone_sender_control WHERE id = 1');
  let presence;
  let link;
  let queueState;
  let waiting;
  let timer;
  let monitoring = false;
  let cachedHistory;
  const at = () => new Date(now()).toISOString();
  const fresh = () => Boolean(presence && now() < presence.expires);
  const online = () => Boolean(link && config.device_id && !control.paused && fresh() && presence.status === 'ready');
  const active = () => !demo && Boolean(config.enabled);
  const exclusive = () => !demo && (active() || Boolean(control.exclusive));
  const loadConfig = () => { config = one('SELECT * FROM phone_sms_config WHERE id = 1'); };
  const loadControl = () => { control = one('SELECT * FROM phone_sender_control WHERE id = 1'); };
  const fail = (message, status = 409) => { throw new InputError(message, status); };
  const devices = createPhoneDevices({ run, one, all, now, fail });
  const inFlight = () => Boolean(one("SELECT 1 FROM phone_sms_dispatch WHERE state = 'sending'"));
  const isSender = device => device?.id === config.device_id;
  const identity = device => ({ role: device.role, accountName: device.accountName, sender: isSender(device) });
  const findDispatch = id => one('SELECT * FROM phone_sms_dispatch WHERE id = ?', id);
  const set = (entry, state, code = null) => run(
    'UPDATE phone_sms_dispatch SET state = ?, updated_at = ?, code = ? WHERE id = ?', state, at(), code, entry.id);

  // 장부 원본과 승인 화면 사이에는 시간이 흐른다. 문자 한 건을 내주기 직전까지
  // 차량 소유자, 수신 동의, 번호, 정비 상태와 주기 설정 버전을 원본에서 확인한다.
  function source(entry) {
    if (entry.kind === 'test') return true;
    if (entry.kind === 'manual') {
      const customer = one('SELECT phone, sms_allowed FROM customers WHERE id = ?', entry.customer_id);
      return customer?.sms_allowed && mobileNumber(customer.phone) === entry.number;
    }
    if (entry.kind === 'job') {
      const row = one(notices + ' WHERE n.id = ?', entry.source_id);
      return sendableJob(row) && row.queued_at === entry.source_version && row;
    }
    const row = one(schedules + ' WHERE s.customer_id = ?', entry.source_id);
    return row?.enabled && row.sms_allowed && scheduleVersion(row) === entry.source_version &&
      mobileNumber(row.phone) === entry.number && row;
  }

  function enqueue(kind, id, version, due, customer, number, message, state) {
    run(`INSERT OR IGNORE INTO phone_sms_dispatch
      (id, kind, source_id, source_version, due_at, customer_id, number, message, state, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    randomUUID(), kind, id, version, due, customer, number, message, state, at());
  }

  // APK의 성공 콜백은 휴대폰 발송 결과다. 수신 여부는 별도다. 콜백이 없으면
  // 장부에도 확인 필요로 남기고 큐에 되돌리지 않는다. 늦게 도착한 결과만 반영한다.
  function finish(entry, state, code) {
    set(entry, state, code);
    const legacy = { sent: 'accepted', failed: 'failed', unknown: 'unknown' }[state];
    const providerCode = state === 'sent' ? 'phone-sent' : state === 'failed' ? 'phone-failed' : 'phone-unknown';
    if (entry.kind === 'job') run(`UPDATE job_sms SET state = ?, provider_code = ?
      WHERE id = ? AND queued_at = ? AND state IN ('pending','unknown')`, legacy, providerCode, entry.source_id, entry.source_version);
    if (entry.kind === 'periodic') run(`UPDATE sms_schedule_log SET state = ?, provider_code = ?
      WHERE id = ? AND state IN ('pending','unknown')`, legacy, providerCode, entry.log_id);
  }

  // 새 연결 또는 끊김을 먼저 정리한 뒤 발송을 요청받는다. 연결 단절 중 생성된
  // 건과 연결이 끊길 때 아직 내주지 않았던 건은 직원 승인 목록에 보관한다.
  function synchronize(live = online(), materialize = active()) {
    const time = at();
    for (const entry of all("SELECT * FROM phone_sms_dispatch WHERE state = 'sending' AND claimed_at <= ?",
      new Date(now() - resultMs).toISOString())) finish(entry, 'unknown', 'result-timeout');
    if (!materialize) return;
    if (!live) run("UPDATE phone_sms_dispatch SET state = 'review', updated_at = ? WHERE state = 'queued'", time);
    const state = live ? 'queued' : 'review';
    for (const row of all(notices + ` WHERE n.state = 'queued' AND NOT EXISTS
      (SELECT 1 FROM phone_sms_dispatch d WHERE d.kind = 'job' AND d.source_id = n.id AND d.source_version = n.queued_at)`)) {
      if (sendableJob(row)) enqueue('job', row.id, row.queued_at, row.send_after, row.customer_id, row.number, row.message, state);
      else run("UPDATE job_sms SET state = 'void' WHERE id = ? AND state = 'queued'", row.id);
    }
    for (const row of all(schedules + ` WHERE s.enabled = 1 AND c.sms_allowed = 1 AND s.next_at <= ? AND NOT EXISTS
      (SELECT 1 FROM phone_sms_dispatch d WHERE d.kind = 'periodic' AND d.source_id = s.customer_id
       AND d.source_version = s.next_at || '/' || s.revision)`, time)) {
      const number = mobileNumber(row.phone);
      if (number) enqueue('periodic', row.customer_id, scheduleVersion(row), row.next_at, row.customer_id, number, row.message, state);
    }
    for (const entry of all("SELECT * FROM phone_sms_dispatch WHERE state IN ('queued','review','approved') AND kind <> 'test'")) {
      if (!source(entry)) set(entry, 'skipped', 'source-changed');
    }
  }

  const timeOf = value => {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) ? timestamp : Infinity;
  };

  // 장부가 변경되거나 예약·결과의 시각이 도래할 때만 동기화한다. 알맹이 없는
  // 생존 확인은 읽기만 하고, 매번 SQLite 쓰기 거래를 열지 않는다.
  function refreshQueue(live = online()) {
    const version = versions().queue;
    if (version != null && queueState?.version === version && queueState.live === live && now() < queueState.deadline) {
      return queueState;
    }
    transaction(() => synchronize(live));
    const nextPeriod = active() && one(`SELECT MIN(s.next_at) AS at FROM sms_schedules s JOIN customers c ON c.id = s.customer_id
      WHERE s.enabled = 1 AND c.sms_allowed = 1 AND s.next_at > ?`, at());
    const pending = one("SELECT MIN(claimed_at) AS at FROM phone_sms_dispatch WHERE state = 'sending'");
    const nextClaim = !pending?.at && !control.paused && one(`SELECT MIN(due_at) AS at FROM phone_sms_dispatch
      WHERE (kind = 'test' AND state = 'approved') OR (? AND state IN ('queued','approved'))`, Number(active()));
    queueState = { version: versions().queue, live, deadline: Math.min(timeOf(nextPeriod?.at), timeOf(pending?.at) + resultMs),
      available: timeOf(nextClaim?.at) };
    return queueState;
  }

  function schedule(atMs) {
    clearTimeout(timer);
    if (monitoring && Number.isFinite(atMs)) timer = setTimeout(tick, Math.min(2147483647, Math.max(0, atMs - now()))).unref();
  }

  function tick() {
    try {
      const state = refreshQueue();
      if (waiting) {
        const current = config.device_id === waiting.deviceId && presence === waiting.presence;
        const ready = current && online() && state.available <= now();
        if (!current || ready || waiting.end <= now()) waiting.finish(ready);
      }
      // 발송 예약 시각은 열린 대기 요청이 있을 때 필요하다. 연결이나 작업이
      // 전혀 없는 매장에서는 이 타이머도 꺼진다.
      schedule(Math.min(state.deadline, fresh() ? presence.expires : Infinity,
        waiting?.end ?? Infinity, waiting && online() ? state.available : Infinity));
    } catch (error) {
      console.error('매장폰 문자 대기열 오류', error.code ?? error.name);
      if (waiting) waiting.finish(false);
      schedule(now() + 5000);
    }
  }

  function wake() { schedule(now()); }

  function updatePresence(body, waitMs = 0) {
    if (typeof body.session !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.session) ||
      !['ready', 'sim', 'permission', 'stopped'].includes(body.status)) fail('매장폰 상태를 확인해 주세요.', 400);
    const continuous = online() && body.session === presence.session && body.status === 'ready';
    const state = refreshQueue(continuous);
    const time = now();
    presence = { at: time, expires: time + presenceMs + waitMs, status: body.status, session: body.session };
    return state;
  }

  function waitForWork(device, body, signal) {
    const ms = body.waitMs ?? maximumWaitMs;
    if (!Number.isInteger(ms) || ms < 100 || ms > maximumWaitMs) fail('대기 시간을 확인해 주세요.', 400);
    if (signal?.aborted) return { ready: false };
    const state = updatePresence(body, ms);
    if (waiting) waiting.finish(false);
    if (online() && state.available <= now()) { wake(); return { ready: true }; }
    // 이 요청은 대기 여부만 알려 준다. 실제 발송권은 응답 직후 짧은
    // /poll 요청에서 인수하므로 10초 발송 기한이 대기 시간에 소모되지 않는다.
    return new Promise(resolve => {
      const current = presence;
      const abort = () => {
        if (presence === current) presence = undefined;
        finish(false);
        wake();
      };
      function finish(ready) {
        signal?.removeEventListener('abort', abort);
        waiting = undefined;
        resolve({ ready });
      }
      waiting = { deviceId: device.id, presence: current, end: now() + ms, finish };
      signal?.addEventListener('abort', abort, { once: true });
      wake();
    });
  }

  function claim() {
    // 한 휴대폰에서 한 건씩 처리한다. 전송 응답이 유실되어도 같은 건을 다시
    // 반환하지 않도록 원본 기록과 발송 ID를 단일 SQLite 트랜잭션으로 예약한다.
    if (control.paused || inFlight()) return {};
    const entry = one(`SELECT * FROM phone_sms_dispatch WHERE due_at <= ?
      AND ((kind = 'test' AND state = 'approved') OR (? AND state IN ('queued','approved')))
      ORDER BY CASE WHEN kind = 'test' THEN 0 ELSE 1 END, due_at, rowid LIMIT 1`, at(), Number(active()));
    if (!entry) return {};
    const original = source(entry);
    if (!original) {
      set(entry, 'skipped', 'source-changed');
      return {};
    }
    let logId = null;
    if (entry.kind === 'periodic') {
      logId = reservePeriodic(entry.source_id, { nextAt: original.next_at, revision: original.revision, number: entry.number })?.id;
      if (!logId) {
        set(entry, 'skipped', 'source-changed');
        return {};
      }
    }
    if (entry.kind === 'job') run("UPDATE job_sms SET state = 'pending', attempted_at = ? WHERE id = ?", at(), entry.source_id);
    run(`UPDATE phone_sms_dispatch SET state = 'sending', claimed_at = ?, updated_at = ?, device_id = ?, log_id = ?
      WHERE id = ?`, at(), at(), config.device_id, logId, entry.id);
    return { dispatch: { id: entry.id, number: entry.number, message: entry.message, expiresInMs: dispatchLifetimeMs } };
  }

  function pair(body) {
    if (demo || !link) fail('매장폰 등록을 시작할 수 없습니다.', 403);
    const { key, ticket } = devices.invitation(body.code);
    if (ticket.role === 'sender' && config.device_id) fail('이미 발송폰이 지정되어 있습니다.');
    if (!exclusive() && providerBusy()) fail('진행 중인 문자 발송이 끝난 뒤 다시 등록해 주세요.');
    const token = transaction(() => {
      const issued = devices.register(ticket, body.name);
      if (ticket.role === 'sender') {
        run('UPDATE phone_sms_config SET device_id = ?, device_name = ?, token_hash = NULL WHERE id = 1',
          ticket.id, devices.find(ticket.id).name);
        run('UPDATE phone_sender_control SET paused = 0 WHERE id = 1');
      }
      // 직원이 정비를 저장한 뒤 옛 SOLAPI나 PC 수동 기능이 같은 문자를 가져가지
      // 않도록 멀티폰 등록 시점부터 지정 발송폰 경로로 잠근다.
      run('UPDATE phone_sender_control SET exclusive = 1 WHERE id = 1');
      return issued;
    });
    devices.consume(key);
    loadConfig();
    loadControl();
    return { token, ...identity(devices.find(ticket.id)) };
  }

  function phoneRequest(path, auth, body, signal) {
    if (path === '/bridge/v1/pair') return pair(body);
    const device = devices.authenticate(auth);
    if (['/bridge/v1/poll', '/bridge/v1/result', '/bridge/v1/wait'].includes(path) && !isSender(device)) {
      fail('PC에서 지정한 발송폰만 문자를 인수할 수 있습니다.', 403);
    }
    if (path === '/bridge/v1/wait') return waitForWork(device, body, signal);
    if (path === '/bridge/v1/poll') {
      const state = updatePresence(body);
      wake();
      return online() && state.available <= now() ? transaction(claim) : {};
    }
    if (path === '/bridge/v1/result') {
      const entry = typeof body.id === 'string' && findDispatch(body.id);
      if (!entry || entry.device_id !== config.device_id) fail('이 휴대전화에 배정된 문자가 없습니다.', 404);
      if (!['sent', 'failed', 'unknown'].includes(body.state)) fail('발송 결과를 확인해 주세요.', 400);
      if (entry.state === 'sending' || (entry.state === 'unknown' && body.state !== 'unknown')) {
        const code = typeof body.code === 'string' && /^[a-z0-9-]{1,48}$/.test(body.code) ? body.code : null;
        transaction(() => finish(entry, body.state, code));
      }
      return { recorded: true };
    }
    if (path === '/bridge/v1/overview') return mobileOverview(body, device);
    if (path === '/bridge/v1/work') return phoneWork(body, device, (action, id) => devices.audit(device, action, id));
    if (['/bridge/v1/review', '/bridge/v1/manual'].includes(path) && device.role !== 'owner') {
      fail('사장 계정에서 승인하거나 문자를 요청해 주세요.', 403);
    }
    if (path === '/bridge/v1/review') {
      if (body.confirmed !== true) fail('대기 중인 문자 내용을 확인해 주세요.', 400);
      review(body.action, body.id);
      return { recorded: true };
    }
    if (path === '/bridge/v1/manual') return manual(body, device);
    fail('매장폰 요청을 찾을 수 없습니다.', 404);
  }

  function assertActivation(body) {
    if (demo) fail('연습 장부에서는 실제 문자를 보낼 수 없습니다.', 403);
    if (!online() || !one("SELECT 1 FROM phone_sms_dispatch WHERE kind = 'test' AND state = 'sent' AND device_id = ?", config.device_id)) {
      fail('이 매장폰에서 테스트 문자를 보내고 수신 여부를 확인해 주세요.');
    }
    if (body.confirmed !== true || providerBusy()) fail('수신 확인 또는 기존 자동 발송이 끝난 뒤 다시 시도해 주세요.');
  }

  function admin(action, body) {
    if (demo) fail('연습 장부에서는 실제 문자를 보낼 수 없습니다.', 403);
    if (action === 'pair') {
      const role = body.role ?? 'sender';
      if (!link || (role === 'sender' && config.device_id)) fail('매장폰 서버 또는 현재 지정 발송폰을 확인해 주세요.');
      const ticket = devices.invite(role, body.name);
      return { qr: `WORKSHOP-SMS-1|${link.origin}|${link.fingerprint}|${ticket.code}`,
        deviceId: ticket.id, expiresAt: new Date(ticket.expires).toISOString() };
    }
    if (action === 'test') {
      if (!online()) fail('매장폰에서 발송 대기를 시작하고 문자 유심을 확인해 주세요.');
      const number = typeof body.number === 'string' && mobileNumber(body.number);
      if (!number || body.confirmed !== true) fail('테스트 수신 번호를 확인해 주세요.', 400);
      const pending = one("SELECT 1 FROM phone_sms_dispatch WHERE kind = 'test' AND state IN ('approved','sending')");
      if (pending) fail('앞선 테스트 문자 결과를 기다려 주세요.');
      enqueue('test', 0, randomUUID(), at(), null, number, '[정비 데스크] 매장폰 문자 연결 테스트입니다.', 'approved');
      return;
    }
    if (action === 'activate') {
      if (active()) return;
      assertActivation(body);
      transaction(() => {
        run('UPDATE phone_sms_config SET enabled = 1 WHERE id = 1');
        synchronize(false, true);
      });
      loadConfig();
      return;
    }
    if (action === 'revoke') {
      if (body.confirmed !== true) fail('연결 해제를 확인해 주세요.', 400);
      const id = body.id ?? config.device_id;
      const device = typeof id === 'string' && devices.find(id);
      if (!device) fail('연결된 기기를 다시 확인해 주세요.', 404);
      if (isSender(device)) {
        changeSender(null, device.id);
      } else devices.revoke(device.id);
      return;
    }
    if (action === 'sender-pause' || action === 'sender-resume') {
      if (!config.device_id) fail('발송폰을 먼저 지정해 주세요.');
      transaction(() => {
        run('UPDATE phone_sender_control SET paused = ? WHERE id = 1', Number(action === 'sender-pause'));
        if (action === 'sender-pause') synchronize(false);
      });
      loadControl();
      return;
    }
    if (action === 'sender') {
      if (body.confirmed !== true) fail('지정 발송폰을 확인해 주세요.', 400);
      const next = typeof body.id === 'string' && devices.find(body.id);
      if (next?.role !== 'owner') fail('사장 계정으로 등록한 폰을 선택해 주세요.', 400);
      changeSender(next);
      return;
    }
    if (action === 'approve' || action === 'skip') {
      review(action, body.id);
      return;
    }
    fail('지원하지 않는 문자 설정입니다.', 404);
  }

  function changeSender(next, revokeId = null) {
    if (next?.id === config.device_id) return;
    if (config.device_id && !control.paused && !revokeId) fail('기존 발송폰의 새 문자 배정을 먼저 중지해 주세요.');
    transaction(() => synchronize(false));
    if (inFlight()) fail('처리 중인 문자의 결과를 기다린 뒤 발송폰을 바꿔 주세요.');
    // 기존 발송폰에 새 문자가 배정되지 않은 상태에서 포인터 한 개만 바꾼다.
    // 결과를 받지 못한 건은 확인 필요 상태에 남으며 새 폰이 다시 받지 않는다.
    transaction(() => {
      run("UPDATE phone_sms_dispatch SET state = 'skipped', updated_at = ? WHERE kind = 'test' AND state = 'approved'", at());
      run('UPDATE phone_sms_config SET device_id = ?, device_name = ?, token_hash = NULL WHERE id = 1',
        next?.id ?? null, next?.name ?? null);
      run('UPDATE phone_sender_control SET paused = 0 WHERE id = 1');
      if (revokeId) devices.revoke(revokeId);
    });
    presence = null;
    loadConfig();
    loadControl();
  }

  function manual(body, device) {
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (body.confirmed !== true || !Number.isSafeInteger(body.customerId) || !message || message.length > 660 ||
      typeof body.requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.requestId)) fail('수신자와 문자 내용을 확인해 주세요.', 400);
    if (!active() || !config.device_id) fail('PC에서 매장폰 문자 발송을 켜 주세요.');
    return transaction(() => {
      const customer = one('SELECT phone, sms_allowed FROM customers WHERE id = ?', body.customerId);
      const number = customer?.sms_allowed && mobileNumber(customer.phone);
      if (!number || body.number !== number) fail('수신 동의나 번호가 바뀌었습니다. 고객을 다시 선택해 주세요.');
      const submitted = one("SELECT id FROM phone_sms_dispatch WHERE kind = 'manual' AND source_id = ? AND source_version = ?",
        body.customerId, body.requestId);
      if (!submitted) {
        enqueue('manual', body.customerId, body.requestId, at(), body.customerId, number, message, online() ? 'approved' : 'review');
        devices.audit(device, 'sms-manual-request', body.customerId);
      }
      return { recorded: true };
    });
  }

  // 폰과 PC는 같은 거래를 지난다. 두 화면에서 동시에 승인해도 하나만
  // 반영되며, 지금도 같은 고객·번호·정비 상태인지 확인한 뒤 처리한다.
  function review(action, id) {
    if (!['approve', 'skip'].includes(action) || typeof id !== 'string') fail('문자 처리 요청을 확인해 주세요.', 400);
    transaction(() => {
      synchronize();
      const entry = findDispatch(id);
      const original = entry?.state === 'review' ? source(entry) : null;
      if (!active() || !original) fail('이 문자는 이미 처리되었거나 발송 조건이 바뀌었습니다.');
      if (action === 'approve') set(entry, 'approved');
      else {
        if (entry.kind === 'job') run("UPDATE job_sms SET state = 'void' WHERE id = ? AND state = 'queued'", entry.source_id);
        if (entry.kind === 'periodic') skipPeriodic(original);
        set(entry, 'skipped', 'operator-skipped');
      }
    });
  }

  // 발송이 일시 중지되어도 인증된 폰에서 조회할 수 있다. 조회는 발송 폴링과
  // 구분해서, 화면만 열었다고 PC가 문자를 내주거나 발송 대기로 표시하지 않는다.
  function mobileOverview(body, device) {
    const section = body.section ?? 'home';
    const page = body.page ?? 0;
    const filter = body.filter ?? 'active';
    if (!['home', 'queue', 'history', 'jobs', 'maintenance', 'schedules'].includes(section) ||
      !Number.isInteger(page) || page < 0 || page > 100000 ||
      (section === 'jobs' && !repairFilters.includes(filter))) fail('조회 범위를 확인해 주세요.', 400);
    if (device.role !== 'owner' && ['queue', 'history', 'schedules'].includes(section)) {
      fail('사장 계정에서 문자 대기열과 고객 문자 설정을 확인해 주세요.', 403);
    }
    const revision = versions();
    const version = revision.revision && `${revision.revision}:${device.id}:${section}:${page}:${filter}` +
      (section === 'maintenance' ? `:${Math.floor(now() / 60000)}` : '');
    if (version && body.version === version) return { unchanged: true, version, serverAt: at(), ...identity(device) };
    const counts = device.role === 'owner' && section === 'home' ? Object.fromEntries(all(`SELECT state, COUNT(*) AS count FROM phone_sms_dispatch
      WHERE state IN ('review','queued','approved','sending','unknown') GROUP BY state`).map(row => [row.state, row.count])) : {};
    const offset = page * phonePageSize;
    const rows = section === 'home' ? [] :
      section === 'queue' || section === 'history' ?
        all((section === 'queue' ? queueQuery : historyQuery) + ' LIMIT ? OFFSET ?', phonePageSize + 1, offset) :
        phoneDirectory(section, offset, phonePageSize + 1, filter);
    return { enabled: active(), serverAt: at(), counts, section, page, version,
      ...identity(device),
      more: rows.length > phonePageSize, rows: rows.slice(0, phonePageSize) };
  }

  // 시험 문자도 번호 대신 최근 상태만 제공한다. QR 화면에 고객 기록이 섞일 이유가 없다.
  function status() {
    if (demo) return null;
    const recentTest = config.device_id && one(`SELECT state FROM phone_sms_dispatch
      WHERE kind = 'test' AND (device_id = ? OR (device_id IS NULL AND state = 'approved')) ORDER BY rowid DESC LIMIT 1`, config.device_id);
    return {
      configured: Boolean(link), enabled: active(), origin: link?.origin,
      exclusive: exclusive(), devices: devices.list(), senderId: config.device_id,
      senderPaused: Boolean(control.paused), inFlight: inFlight(),
      phone: config.device_name, lastSeen: presence && new Date(presence.at).toISOString(),
      health: fresh() ? presence.status : 'offline',
      verified: Boolean(config.device_id && one("SELECT 1 FROM phone_sms_dispatch WHERE kind = 'test' AND state = 'sent' AND device_id = ?", config.device_id)),
      testState: recentTest?.state ?? null,
    };
  }

  function view() {
    const state = status();
    if (!state) return null;
    const version = versions().revision;
    if (version == null || cachedHistory?.version !== version) {
      cachedHistory = { version, queue: all(queueQuery), recent: all(historyQuery + ' LIMIT 20') };
    }
    return { ...state, queue: cachedHistory.queue, recent: cachedHistory.recent };
  }

  return { active, exclusive, wake, startMonitoring: () => { monitoring = true; wake(); }, admin, assertActivation, phoneRequest, status, view,
    linked: () => Boolean(link),
    setLink: value => { link = value; wake(); } };
}
