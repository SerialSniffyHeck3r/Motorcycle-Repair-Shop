import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { X509Certificate, createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { request as https } from 'node:https';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createPhoneSms, phoneSmsSchema, upgradePhoneDispatch } from '../phone-sms.mjs';
import { phoneDeviceSchema } from '../phone-devices.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
async function freePort() {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  return port;
}
const json = { 'Content-Type': 'application/json' };

// 실제 Windows 인증서와 두 HTTP 리스너를 통과하되, 발송 결과는 가상 폰이 보낸다.
// 시험 장부를 따로 만들어 기존 고객·재고·실제 SMS 서비스에 접촉하지 않는다.
test('매장폰 문자 승인, 발송 기록, 결과 유실과 재시작', { timeout: 55_000 }, async t => {
  const parent = await realpath(tmpdir());
  const dir = await realpath(await mkdtemp(join(parent, 'workshop-phone-')));
  const adminPort = await freePort();
  let bridgePort = await freePort();
  while (bridgePort === adminPort) bridgePort = await freePort();
  let processDesk;
  let database;
  let logs = '';
  t.after(async () => {
    database?.close();
    if (processDesk && processDesk.exitCode == null && processDesk.signalCode == null) {
      const ended = once(processDesk, 'exit');
      processDesk.kill();
      await ended;
    }
    assert.equal(dirname(await realpath(dir)), parent);
    await rm(dir, { recursive: true, force: true });
  });
  const setup = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-File', join(root, 'setup-phone-bridge.ps1'),
    '-Address', '127.0.0.1', '-Port', String(bridgePort), '-DataDir', dir], { encoding: 'utf8' });
  assert.equal(setup.status, 0, setup.stderr || setup.error?.message);
  const info = JSON.parse((await readFile(join(dir, 'phone-bridge.json'), 'utf8')).replace(/^\uFEFF/, ''));
  const cert = new X509Certificate(await readFile(join(dir, info.certificate)));
  const origin = `http://127.0.0.1:${adminPort}`;
  async function admin(path, body, method = 'POST', status = 200) {
    const reply = await fetch(origin + path, body === undefined ? {} : { method, headers: json, body: JSON.stringify(body) });
    const data = await reply.json();
    assert.equal(reply.status, status, JSON.stringify(data));
    return data;
  }
  async function start() {
    processDesk = spawn(process.execPath, [join(root, 'server.mjs')], {
      env: { ...process.env, WORKSHOP_DATA_DIR: dir, WORKSHOP_PORT: String(adminPort),
        WORKSHOP_PHONE_CONFIG: join(dir, 'phone-bridge.json'), WORKSHOP_SOLAPI_KEY: '', WORKSHOP_SOLAPI_SECRET: '', WORKSHOP_SOLAPI_FROM: '' },
      windowsHide: true,
    });
    processDesk.stderr.on('data', data => { logs += data.toString(); });
    processDesk.stdout.on('data', data => { logs += data.toString(); });
    for (let i = 0; i < 60; i++) {
      try {
        if ((await admin('/api/phone-sms')).configured) return;
      } catch (error) { if (i === 59) logs += String(error.cause || error); }
      await delay(100);
    }
    assert.fail('정비 데스크 시작 실패 ' + logs);
  }
  let token;
  async function phone(path, body, expected = 200, credential = token, signal) {
    return new Promise((resolve, reject) => {
      const payload = JSON.stringify(body ?? {});
      const req = https({ method: 'POST', hostname: '127.0.0.1', port: bridgePort, path, signal,
        ca: cert.toString(), headers: { ...json, 'Content-Length': Buffer.byteLength(payload),
          ...(credential ? { Authorization: 'Bearer ' + credential } : {}) } }, res => {
        let output = '';
        res.setEncoding('utf8');
        res.on('data', fragment => { output += fragment; });
        res.on('end', () => {
          try {
            if (expected !== null && res.statusCode !== expected) assert.fail(`HTTP ${res.statusCode}. Expected ${expected}. ${output}`);
            const payload = JSON.parse(output);
            resolve(expected === null ? { status: res.statusCode, payload } : payload);
          } catch (error) { reject(error); }
        });
      });
      req.on('error', reject);
      req.end(payload);
    });
  }
  let session = randomUUID();
  const poll = (status = 'ready') => phone('/bridge/v1/poll', { session, status });
  const wait = (waitMs = 600, signal) => phone('/bridge/v1/wait', { session, status: 'ready', waitMs }, 200, token, signal);
  const result = (id, state = 'sent') => phone('/bridge/v1/result', { id, state, code: 'sms-sent' });
  const cfg = action => '/api/phone-sms/' + action;
  const panel = () => admin('/api/phone-sms');
  const overview = (section, page = 0, status = 200) => phone('/bridge/v1/overview', { section, page }, status);
  const repairs = (filter = 'active', status = 200) => phone('/bridge/v1/overview', { section: 'jobs', filter }, status);
  const review = (id, action, confirmed, status = 200) => phone('/bridge/v1/review', { id, action, confirmed }, status);

  await start();
  assert.equal((await admin('/api/health')).phoneRepairs, true);
  const consent = { name: '시험 고객', phone: '01000001234', smsAllowed: true, jobSmsAllowed: true };
  const { id: customerId } = await admin('/api/customers', consent, 'POST', 201);
  const { id: vehicleId } = await admin('/api/vehicles', { customerId, model: 'PCX', plate: '테스트 0123', year: 2020 }, 'POST', 201);
  const intake = { vehicleId, title: '오일 교체', stage: 'received', date: '2026-11-20', arrivalTime: '09:35',
    note: 'PC에만 남는 작업 메모', items: [], stockSource: 'customer', labor: 0 };
  const { id: jobId } = await admin('/api/jobs', intake, 'POST', 201);
  const jobPath = '/api/jobs/' + jobId;
  await admin(jobPath, { ...intake, stage: 'working', revision: 1, confirmStart: true }, 'PUT');
  await admin(`/api/customers/${customerId}/sms`, { message: '주기 메시지입니다.', intervalDays: 20 });
  await admin('/api/plans', { vehicleId, label: '엔진오일', baselineAt: '2025-01-01T09:00',
    baselineKm: 1000, intervalKm: 1000, intervalDays: 30, active: true }, 'POST', 201);
  database = new DatabaseSync(join(dir, 'workshop.sqlite'));
  database.prepare('UPDATE sms_schedules SET next_at = ?').run('2025-01-01T00:00:00.000Z');
  await phone('/api/state', {}, 404);
  await phone('/bridge/v1/poll', { session, status: 'ready' }, 401);
  await overview('maintenance', 0, 401);
  await repairs('active', 401);
  const pairing = (action = '') => '/api/phone-pairing' + (action ? '/' + action : '');
  const page = await fetch(origin + '/pair-phone');
  assert.equal(page.status, 200);
  const markup = await page.text();
  assert.match(markup, /매장폰 페어링/);
  assert.match(markup, /\/pair-phone\.js/);
  assert.doesNotMatch(markup, /\/app\.js/);
  const disconnected = await admin(pairing());
  assert.equal(disconnected.configured, true);
  assert.equal(disconnected.phone, null);
  assert.equal(disconnected.queue, undefined);
  assert.equal(disconnected.recent, undefined);
  const { qr } = await admin(pairing('pair'), {});
  const [, endpoint, pin, code] = qr.split('|');
  assert.equal(endpoint, `https://127.0.0.1:${bridgePort}`);
  assert.equal(pin, cert.fingerprint256.replaceAll(':', '').toLowerCase());
  await phone('/bridge/v1/pair', { code: 'incorrect' }, 403);
  token = (await phone('/bridge/v1/pair', { code, name: '가상 갤럭시' })).token;
  assert.equal((await admin(pairing())).phone, '가상 갤럭시');
  const progress = (await repairs()).rows[0];
  assert.equal(progress.id, jobId);
  assert.equal(progress.stage, 'working');
  assert.equal(progress.model, 'PCX');
  assert.equal(progress.plate, '테스트 0123');
  assert.equal(progress.arrivalTime, '09:35');
  assert.ok(Date.parse(progress.startedAt));
  assert.equal(progress.completedAt, null);
  assert.equal(progress.startSms, 'queued');
  assert.doesNotMatch(JSON.stringify(progress), /PC에만 남는 작업 메모|01000001234|시험 고객/);
  assert.deepEqual((await repairs('received')).rows, []);
  await repairs('unknown', 400);
  const maintenance = (await overview('maintenance')).rows[0];
  assert.equal(maintenance.status, 'due');
  assert.equal(maintenance.target, 2000);
  assert.equal(maintenance.dueDate, '2025-01-31T09:00');
  assert.equal(maintenance.model, 'PCX');
  const periodicSchedule = (await overview('schedules')).rows[0];
  assert.equal(periodicSchedule.intervalDays, 20);
  assert.equal(periodicSchedule.lastDigits, '1234');
  assert.equal(periodicSchedule.phone, undefined);
  assert.equal((await panel()).health, 'offline', '조회만 하면 발송 대기로 전환되지 않는다');
  await overview('schedules', -1, 400);
  await phone('/bridge/v1/pair', { code }, 403);
  await poll();
  await admin(pairing('activate'), { confirmed: true }, 'POST', 409);
  const pending = await admin(pairing('test'), { number: consent.phone, confirmed: true });
  assert.equal(pending.testState, 'approved');
  assert.doesNotMatch(JSON.stringify(pending), /01000001234|시험 고객|주기 메시지/);
  const trial = (await poll()).dispatch;
  assert.ok(trial?.id);
  assert.deepEqual(await poll(), {});
  await result(trial.id);
  await result(trial.id);
  assert.equal((await admin(pairing())).testState, 'sent');
  const activation = await admin(pairing('activate'), { confirmed: true });
  assert.equal(activation.enabled, true);
  assert.equal(activation.queue, undefined);
  const backups = (await readdir(dir)).filter(name => /^pre-phone-.*\.sqlite$/.test(name));
  assert.equal(backups.length, 1);
  const prePhone = new DatabaseSync(join(dir, backups[0]), { readOnly: true });
  try { assert.equal(prePhone.prepare('SELECT enabled FROM phone_sms_config').get().enabled, 0); }
  finally { prePhone.close(); }
  const backlog = (await panel()).queue;
  assert.equal(backlog.length, 2);
  assert.ok(backlog.every(row => row.state === 'review'));
  assert.equal((await repairs('working')).rows[0].startSms, 'review');
  assert.deepEqual(await poll(), {}, '전환 전 문자부터 자동 발송하면 안 된다');

  const started = backlog.find(row => row.event === 'start');
  const reminder = backlog.find(row => row.kind === 'periodic');
  const state = await admin('/api/state');
  await admin(`/api/job-sms/${state.jobSms[0].id}/manual`, { confirmed: true, number: consent.phone }, 'POST', 409);
  assert.equal((await overview('queue')).rows.length, 2);
  await review(started.id, 'approve', false, 400);
  await review(started.id, 'approve', true);
  await admin(cfg('approve'), { id: started.id }, 'POST', 409);
  assert.equal((await poll()).dispatch?.id, started.id);
  await result(started.id);
  assert.equal((await repairs('working')).rows[0].startSms, 'sent');
  assert.ok((await overview('history')).rows.some(row => row.id === started.id && row.state === 'sent'));
  assert.equal((await admin('/api/state')).jobSms.find(row => row.event === 'start').providerCode, 'phone-sent');
  await admin(cfg('approve'), { id: reminder.id });
  await admin(cfg('approve'), { id: reminder.id }, 'POST', 409);
  assert.equal((await poll()).dispatch?.id, reminder.id);

  // 결과 도착 전 PC가 꺼져도 같은 회차를 다시 건네지 않는다. 늦은 결과는
  // 원래 발송 ID로 한 번만 반영한다.
  const exited = once(processDesk, 'exit');
  processDesk.kill();
  await exited;
  await start();
  session = randomUUID();
  assert.deepEqual(await poll(), {});
  database.prepare("UPDATE phone_sms_dispatch SET claimed_at = '2025-01-01T00:00:00.000Z' WHERE id = ?").run(reminder.id);
  assert.deepEqual(await poll(), {});
  assert.equal((await panel()).recent.find(row => row.id === reminder.id).state, 'unknown');
  await result(reminder.id);
  await result(reminder.id);
  const after = await admin('/api/state');
  assert.equal(after.customers[0].smsHistory.length, 1);
  assert.equal(after.customers[0].smsHistory[0].providerCode, 'phone-sent');
  assert.equal(after.customers[0].smsSchedule.revision, 2);

  assert.deepEqual(await wait(), { ready: false }, '빈 대기에서는 인수 결과가 생기지 않는다');
  const beforeFinish = await repairs('working');
  const unchanged = await phone('/bridge/v1/overview', { section: 'jobs', filter: 'working', version: beforeFinish.version });
  assert.equal(unchanged.unchanged, true);
  assert.equal(unchanged.rows, undefined);
  const finishedAt = Date.now();
  await admin(jobPath, { ...intake, stage: 'done', revision: 2 }, 'PUT');
  const changed = await phone('/bridge/v1/overview', { section: 'jobs', filter: 'working', version: beforeFinish.version });
  assert.notEqual(changed.version, beforeFinish.version);
  assert.deepEqual(changed.rows, []);
  assert.deepEqual((await repairs()).rows, []);
  assert.equal((await repairs('done')).rows[0].stage, 'done');
  assert.ok(Date.parse((await repairs('done')).rows[0].completedAt));
  assert.deepEqual(await poll(), {});
  assert.deepEqual(await wait(20_000), { ready: true });
  assert.ok(Date.now() - finishedAt >= 14_900, '완료 취소 유예가 지나야 대기가 풀린다');
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM phone_sms_dispatch WHERE state = 'sending'").get().count, 0);
  const completed = (await poll()).dispatch;
  assert.match(completed?.message ?? '', /정비가 완료/);
  await result(completed.id);
  assert.equal((await repairs('done')).rows[0].completeSms, 'sent');

  // 연결된 폰은 PC에서 새 작업을 시작했을 때 브라우저를 열어 두지 않아도
  // 같은 발송 대기열에서 시작 문자를 한 번 인수한다.
  const { id: freshId } = await admin('/api/jobs', intake, 'POST', 201);
  assert.equal((await repairs('received')).rows[0].id, freshId);
  const notification = wait(5000);
  await delay(150);
  await admin('/api/jobs/' + freshId, { ...intake, stage: 'working', revision: 1, confirmStart: true }, 'PUT');
  assert.deepEqual(await notification, { ready: true });
  assert.equal((await repairs('working')).rows[0].id, freshId);
  const newStart = (await poll()).dispatch;
  assert.match(newStart?.message ?? '', /정비를 시작/);
  await result(newStart.id);
  assert.equal((await repairs('working')).rows[0].startSms, 'sent');
  assert.deepEqual(await poll(), {});
  const cancellation = new AbortController();
  const cancelledWait = assert.rejects(wait(5000, cancellation.signal), /aborted/i);
  await delay(180);
  cancellation.abort();
  await cancelledWait;
  for (let attempt = 0; attempt < 20; attempt++) {
    if ((await panel()).health === 'offline') break;
    await delay(30);
  }
  assert.equal((await panel()).health, 'offline');

  // 오프라인 동안 시작·완료한 건은 현재 상태에 맞는 완료 안내만
  // 승인 목록에 남기고, 완료 처리 직후에는 승인했더라도 가로채지 않는다.
  await poll('stopped');
  const { id: secondId } = await admin('/api/jobs', intake, 'POST', 201);
  await admin('/api/jobs/' + secondId, { ...intake, stage: 'working', revision: 1, confirmStart: true }, 'PUT');
  await admin('/api/jobs/' + secondId, { ...intake, stage: 'done', revision: 2 }, 'PUT');
  session = randomUUID();
  assert.deepEqual(await poll(), {});
  const late = (await panel()).queue;
  assert.deepEqual(late.map(row => row.event), ['complete']);
  await admin(cfg('approve'), { id: late[0].id });
  assert.deepEqual(await poll(), {}, '완료 취소 유예를 승인으로 우회할 수 없다');
  await admin('/api/customers/' + customerId, { ...consent, jobSmsAllowed: false }, 'PUT');
  assert.deepEqual(await poll(), {});
  assert.equal((await panel()).recent.find(row => row.id === late[0].id).state, 'skipped');

  // 기기별 토큰을 동시에 사용한다. 직원이 수신자나 발송 API에 직접 요청해도
  // 서버가 권한을 거절하고, 기존 지정 발송폰은 계속 한 대뿐이다.
  async function enroll(role, name) {
    const ticket = await admin(pairing('pair'), { role, name });
    const record = await phone('/bridge/v1/pair', { code: ticket.qr.split('|')[3], name: name + ' 갤럭시', role: 'owner' }, 200, '');
    return { id: ticket.deviceId, ...record };
  }
  const oldSenderToken = token;
  const staffA = await enroll('staff', '직원 가');
  const staffB = await enroll('staff', '직원 나');
  const spareOwner = await enroll('owner', '교체');
  assert.equal(staffA.role, 'staff');
  assert.equal(staffA.sender, false);
  assert.equal(spareOwner.role, 'owner');
  assert.equal(spareOwner.sender, false);
  assert.equal((await admin(pairing())).devices.length, 4);
  for (const route of ['poll', 'wait', 'result', 'manual', 'review']) await phone('/bridge/v1/' + route, {}, 403, staffA.token);
  await phone('/bridge/v1/overview', { section: 'queue' }, 403, staffB.token);
  await phone('/bridge/v1/work', { action: 'recipients' }, 403, staffB.token);
  await phone('/bridge/v1/poll', { session, status: 'ready' }, 403, spareOwner.token);
  const staffCall = (device, body, status = 200) => phone('/bridge/v1/work', body, status, device.token);
  const cars = await staffCall(staffA, { action: 'vehicles', query: 'PCX' });
  assert.equal(cars.rows[0].id, vehicleId);
  assert.equal(cars.rows[0].phone, undefined);
  await admin('/api/customers/' + customerId, consent, 'PUT');
  const { id: partId } = await admin('/api/parts', {
    sku: 'TEST-TEAM-STOCK', name: '시험 패드', category: '', unit: '개', price: 20000, minimum: 0, stock: 3,
  }, 'POST', 201);
  assert.equal((await staffCall(staffB, { action: 'parts', query: '시험 패드' })).rows[0].stock, 3);
  const staffIntake = { action: 'intake', vehicleId, title: '직원 접수', odometer: 2000, requestId: randomUUID() };
  const mobileJob = await staffCall(staffA, staffIntake);
  assert.equal((await staffCall(staffA, staffIntake)).id, mobileJob.id);
  const workStart = { action: 'transition', jobId: mobileJob.id, stage: 'working', revision: 1,
    stockSource: 'shop', confirmed: true, items: [{ partId, quantity: 4 }] };
  await staffCall(staffA, workStart, 409);
  assert.equal((await staffCall(staffB, { action: 'job', jobId: mobileJob.id })).stage, 'received');
  workStart.items[0].quantity = 2;
  const racers = await Promise.all([staffCall(staffA, workStart, null), staffCall(staffB, workStart, null)]);
  assert.deepEqual(racers.map(value => value.status).sort(), [200, 409]);
  assert.equal((await staffCall(staffB, { action: 'parts', query: '시험 패드' })).rows[0].stock, 1);
  const staffStart = (await poll()).dispatch;
  assert.match(staffStart?.message ?? '', /정비를 시작/);
  await result(staffStart.id);
  const finish = { action: 'transition', jobId: mobileJob.id, stage: 'done', revision: 2 };
  const finishers = await Promise.all([staffCall(staffA, finish, null), staffCall(staffB, finish, null)]);
  assert.deepEqual(finishers.map(value => value.status).sort(), [200, 409]);
  assert.equal((await staffCall(staffB, { action: 'parts', query: '시험 패드' })).rows[0].stock, 1);
  const actions = database.prepare('SELECT action FROM workshop_mobile_audit WHERE record_id = ? ORDER BY id').all(mobileJob.id);
  assert.deepEqual(actions.map(row => row.action), ['repair-intake', 'repair-start', 'repair-complete']);
  assert.ok((await phone('/bridge/v1/overview', { section: 'jobs', filter: 'done' }, 200, staffA.token)).rows
    .some(row => row.id === mobileJob.id && row.startSms === 'sent'));

  const requested = { customerId, confirmed: true, number: consent.phone, requestId: randomUUID(), message: '사장 요청 시험 문구' };
  await phone('/bridge/v1/manual', requested, 200, spareOwner.token);
  await phone('/bridge/v1/manual', requested, 200, spareOwner.token);
  assert.equal(database.prepare("SELECT count(*) AS count FROM phone_sms_dispatch WHERE kind = 'manual'").get().count, 1);
  const heldByOld = (await poll()).dispatch;
  assert.equal(heldByOld.message, requested.message);
  await admin(pairing('sender'), { id: staffA.id, confirmed: true }, 'POST', 400);
  await admin(pairing('sender'), { id: spareOwner.id, confirmed: true }, 'POST', 409);
  await admin(pairing('sender-pause'), {});
  assert.deepEqual(await poll(), {});
  await admin(pairing('sender'), { id: spareOwner.id, confirmed: true }, 'POST', 409);
  await result(heldByOld.id);
  await admin(pairing('sender'), { id: spareOwner.id, confirmed: true });
  assert.equal((await admin(pairing())).senderId, spareOwner.id);
  await phone('/bridge/v1/poll', { session, status: 'ready' }, 403, oldSenderToken);
  assert.deepEqual(await phone('/bridge/v1/poll', { session: randomUUID(), status: 'ready' }, 200, spareOwner.token), {});
  await admin(pairing('revoke'), { id: staffA.id, confirmed: true });
  await phone('/bridge/v1/overview', { section: 'jobs' }, 401, staffA.token);
  assert.equal((await phone('/bridge/v1/overview', { section: 'home' }, 200, staffB.token)).role, 'staff');

  token = spareOwner.token;
  await admin(cfg('revoke'), { confirmed: true });
  await phone('/bridge/v1/poll', { session, status: 'ready' }, 401);
  await overview('queue', 0, 401);
  await repairs('all', 401);
  const offlineJob = await staffCall(staffB, { ...staffIntake, requestId: randomUUID(), title: '발송폰 없는 동안 접수' });
  await staffCall(staffB, { action: 'transition', jobId: offlineJob.id, stage: 'working', revision: 1,
    stockSource: 'none', confirmed: true, items: [] });
  assert.ok((await phone('/bridge/v1/overview', { section: 'jobs', filter: 'working' }, 200, staffB.token)).rows
    .some(row => row.id === offlineJob.id));
  assert.equal((await admin(pairing())).senderId, null);
  assert.equal((await admin(pairing())).exclusive, true);
  await phone('/bridge/v1/poll', { session, status: 'ready' }, 403, staffB.token);
});

test('구버전 발송폰 토큰과 기존 문자 기록을 그대로 이전한다', () => {
  const database = new DatabaseSync(':memory:');
  try {
    const deviceId = randomUUID();
    const token = randomBytes(32).toString('base64url');
    const digest = createHash('sha256').update(token).digest('hex');
    database.exec(phoneSmsSchema.replace("'test','manual'", "'test'"));
    database.prepare("UPDATE phone_sms_config SET device_id = ?, device_name = '기존폰', token_hash = ?, enabled = 1 WHERE id = 1")
      .run(deviceId, digest);
    const dispatchId = randomUUID();
    database.prepare(`INSERT INTO phone_sms_dispatch
      (id,kind,source_id,source_version,due_at,number,message,state,device_id,updated_at)
      VALUES (?, 'test', 0, 'old', CURRENT_TIMESTAMP, '01000001234', '기존 결과', 'sent', ?, CURRENT_TIMESTAMP)`)
      .run(dispatchId, deviceId);
    upgradePhoneDispatch(database);
    database.exec(phoneDeviceSchema);
    database.exec(phoneDeviceSchema);
    const run = (sql, ...args) => database.prepare(sql).run(...args);
    const one = (sql, ...args) => database.prepare(sql).get(...args);
    const all = (sql, ...args) => database.prepare(sql).all(...args);
    const bridge = createPhoneSms({ run, one, all, InputError: Error });
    const mobile = bridge.phoneRequest('/bridge/v1/overview', 'Bearer ' + token, {});
    assert.equal(mobile.role, 'owner');
    assert.equal(mobile.sender, true);
    assert.equal(bridge.status().senderId, deviceId);
    assert.equal(bridge.status().devices.length, 1);
    assert.equal(one('SELECT state FROM phone_sms_dispatch WHERE id = ?', dispatchId).state, 'sent');
    assert.match(one("SELECT sql FROM sqlite_master WHERE name = 'phone_sms_dispatch'").sql, /'manual'/);
  } finally { database.close(); }
});
