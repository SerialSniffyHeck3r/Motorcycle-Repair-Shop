import { mobileNumber, submitSms } from './sms.mjs';

export const jobSmsSchema = `
  CREATE TABLE IF NOT EXISTS job_sms (
    id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES jobs(id),
    vehicle_id INTEGER NOT NULL REFERENCES vehicles(id), customer_id INTEGER NOT NULL REFERENCES customers(id),
    event TEXT NOT NULL CHECK(event IN ('start','complete')),
    number TEXT NOT NULL, message TEXT NOT NULL, state TEXT NOT NULL
      CHECK(state IN ('queued','pending','accepted','manual','failed','unknown','void')),
    queued_at TEXT NOT NULL, send_after TEXT NOT NULL, attempted_at TEXT,
    provider_id TEXT, provider_code TEXT, UNIQUE(job_id, event)
  );
  CREATE INDEX IF NOT EXISTS job_sms_due ON job_sms(state, send_after);
`;

const noticeQuery = `SELECT id, job_id AS jobId, vehicle_id AS vehicleId, customer_id AS customerId,
  event, number, message, state, queued_at AS queuedAt, send_after AS sendAfter, attempted_at AS attemptedAt,
  provider_id AS providerId, provider_code AS providerCode FROM job_sms`;
const nowIso = () => new Date().toISOString();

export function createJobSms({ run, one, all, transaction, sms, phoneActive, InputError }) {
  const recipient = jobId => one(`SELECT j.stage, j.vehicle_id AS vehicleId, c.id AS customerId,
    c.phone, c.job_sms_allowed AS allowed, v.model
    FROM jobs j JOIN vehicles v ON v.id = j.vehicle_id JOIN customers c ON c.id = v.customer_id WHERE j.id = ?`, jobId);
  let busy = false;

  function voidCustomer(customerId) {
    run("UPDATE job_sms SET state = 'void' WHERE customer_id = ? AND state = 'queued'", customerId);
  }

  // 호출자는 정비와 재고를 쓰는 거래 안에서 이 함수도 호출한다. 취소한 정비나
  // 저장에 실패한 정비의 문자가 따로 살아남으면 안 된다.
  function updateJob(jobId, before, after, vehicleId) {
    run("UPDATE job_sms SET state = 'void' WHERE job_id = ? AND vehicle_id <> ? AND state = 'queued'", jobId, vehicleId);
    if (after === 'received' || after === 'cancelled') {
      run("UPDATE job_sms SET state = 'void' WHERE job_id = ? AND state = 'queued'", jobId);
    } else if (after === 'working') {
      run("UPDATE job_sms SET state = 'void' WHERE job_id = ? AND event = 'complete' AND state = 'queued'", jobId);
    }
    const event = before === 'received' && after === 'working' ? 'start' :
      before === 'working' && after === 'done' ? 'complete' : null;
    if (!event) return;
    const owner = recipient(jobId);
    const number = owner?.allowed && mobileNumber(owner.phone);
    if (!number) return;
    const message = event === 'start' ? `[정비소] ${owner.model} 정비를 시작했습니다.` :
      `[정비소] ${owner.model} 정비가 완료되었습니다.`;
    const time = Date.now();
    // 완료 버튼의 되돌리기가 먼저 적용될 수 있도록 자동 발송만 잠시 기다린다.
    const sendAfter = new Date(time + (event === 'complete' ? 15000 : 0)).toISOString();
    run(`INSERT INTO job_sms (job_id, vehicle_id, customer_id, event, number, message, state, queued_at, send_after)
      VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?) ON CONFLICT(job_id,event) DO UPDATE SET
      vehicle_id = excluded.vehicle_id, customer_id = excluded.customer_id, number = excluded.number,
      message = excluded.message, queued_at = excluded.queued_at, send_after = excluded.send_after,
      state = 'queued' WHERE job_sms.state = 'void'`,
    jobId, owner.vehicleId, owner.customerId, event, number, message, new Date(time).toISOString(), sendAfter);
  }

  // 매장 번호나 차량 소유자가 달라졌는지 문자 전송 직전에 다시 확인한다. 먼저
  // 발송 중으로 저장하므로 중간 종료나 두 번 클릭이 같은 요청의 두 번째 발송을 만들지 않는다.
  function claim(id, mode, expectedNumber) {
    return transaction(() => {
      const item = one(noticeQuery + ' WHERE id = ?', id);
      const now = nowIso();
      if (!item || item.state !== 'queued' || (mode === 'pending' && item.sendAfter > now) ||
        (mode === 'manual' && item.number !== expectedNumber)) return null;
      const owner = recipient(item.jobId);
      const stageMatches = item.event === 'start' ? ['working', 'done'].includes(owner?.stage) : owner?.stage === 'done';
      if (!stageMatches || !owner.allowed || owner.vehicleId !== item.vehicleId ||
        owner.customerId !== item.customerId || mobileNumber(owner.phone) !== item.number) {
        run("UPDATE job_sms SET state = 'void' WHERE id = ?", id);
        return null;
      }
      run('UPDATE job_sms SET state = ?, attempted_at = ? WHERE id = ?', mode, now, id);
      return item;
    });
  }

  function recordManual(id, body) {
    if (sms || phoneActive()) throw new InputError('연결된 문자 서비스가 자동 발송을 처리합니다.', 409);
    if (body.confirmed !== true) throw new InputError('직접 발송한 사실을 확인해 주세요.');
    const item = claim(id, 'manual', body.number);
    if (!item) throw new InputError('현재 정비 상태, 수신번호나 발송 내역이 달라졌습니다. 새로고침 후 확인해 주세요.', 409);
    return { id, jobId: item.jobId };
  }

  async function sendDue() {
    if (!sms || phoneActive() || busy) return;
    busy = true;
    try {
      run("UPDATE job_sms SET state = 'unknown' WHERE state = 'pending' AND attempted_at < ?",
        new Date(Date.now() - 120000).toISOString());
      const due = all("SELECT id FROM job_sms WHERE state = 'queued' AND send_after <= ? ORDER BY send_after, id LIMIT 25", nowIso());
      for (const row of due) {
        if (phoneActive()) break;
        const item = claim(row.id, 'pending');
        if (!item) continue;
        const result = await submitSms(sms, item.number, item.message, `job-${item.id}`);
        run("UPDATE job_sms SET state = ?, provider_id = ?, provider_code = ? WHERE id = ? AND state = 'pending'",
          result.state, result.providerId ?? null, result.code ?? null, item.id);
      }
    } catch (error) {
      console.error('정비 상태 문자 처리 오류', error.code ?? error.name);
    } finally {
      busy = false;
    }
  }

  return { updateJob, voidCustomer, recordManual, sendDue, get busy() { return busy; },
    records: () => all(noticeQuery + ' ORDER BY id DESC').map(row =>
      row.state === 'pending' && Date.now() - Date.parse(row.attemptedAt) >= 120000 ? { ...row, state: 'unknown' } : row) };
}
