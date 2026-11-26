import { createHash, randomBytes, randomUUID } from 'node:crypto';

export const phoneDeviceSchema = `
  CREATE TABLE IF NOT EXISTS workshop_accounts (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','staff'))
  );
  INSERT OR IGNORE INTO workshop_accounts (id, name, role) VALUES ('owner', '사장', 'owner');
  CREATE TABLE IF NOT EXISTS workshop_devices (
    id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES workshop_accounts(id), name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE, registered_at TEXT NOT NULL, revoked_at TEXT
  );
  INSERT OR IGNORE INTO workshop_devices (id, account_id, name, token_hash, registered_at)
    SELECT device_id, 'owner', COALESCE(device_name, '매장폰'), token_hash, CURRENT_TIMESTAMP
    FROM phone_sms_config WHERE device_id IS NOT NULL AND token_hash IS NOT NULL;
  CREATE TABLE IF NOT EXISTS phone_sender_control (
    id INTEGER PRIMARY KEY CHECK(id = 1), paused INTEGER NOT NULL DEFAULT 0, exclusive INTEGER NOT NULL DEFAULT 0
  );
  INSERT OR IGNORE INTO phone_sender_control (id) VALUES (1);
  UPDATE phone_sender_control SET exclusive = 1 WHERE id = 1 AND
    EXISTS (SELECT 1 FROM phone_sms_config WHERE enabled OR device_id IS NOT NULL);
  CREATE TABLE IF NOT EXISTS workshop_mobile_audit (
    id INTEGER PRIMARY KEY, account_id TEXT NOT NULL REFERENCES workshop_accounts(id),
    device_id TEXT NOT NULL REFERENCES workshop_devices(id), action TEXT NOT NULL,
    record_id INTEGER, at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS workshop_mobile_intake (
    device_id TEXT NOT NULL REFERENCES workshop_devices(id), request_id TEXT NOT NULL,
    job_id INTEGER NOT NULL REFERENCES jobs(id), PRIMARY KEY(device_id, request_id)
  );
`;

const hash = value => createHash('sha256').update(value).digest('hex');
const deviceSelect = `SELECT d.id, d.name, d.account_id AS accountId, d.registered_at AS registeredAt,
  a.name AS accountName, a.role FROM workshop_devices d JOIN workshop_accounts a ON a.id = d.account_id
  WHERE d.revoked_at IS NULL`;

export function createPhoneDevices({ run, one, all, now, fail }) {
  const tickets = new Map();
  const lastSeen = new Map();

  // 초대에 담긴 역할을 PC에서 정한다. APK가 보내는 이름은 목록 표시용이며
  // 그 이름이나 요청의 role 값으로 직원이 사장 권한을 얻을 수 없다.
  function invite(role, name) {
    if (!['sender', 'owner', 'staff'].includes(role)) fail('등록할 기기 역할을 선택해 주세요.', 400);
    const staffName = typeof name === 'string' ? name.trim() : '';
    if (role === 'staff' && (!staffName || staffName.length > 40)) fail('직원 이름을 1~40자로 입력해 주세요.', 400);
    for (const [key, ticket] of tickets) if (ticket.expires <= now()) tickets.delete(key);
    if (tickets.size >= 40) fail('아직 사용하지 않은 QR이 많습니다. 만료된 뒤 다시 만들어 주세요.');
    const code = randomBytes(18).toString('base64url');
    const ticket = { id: randomUUID(), role, name: staffName, expires: now() + 300_000 };
    tickets.set(hash(code), ticket);
    return { code, id: ticket.id, expires: ticket.expires };
  }

  function invitation(code) {
    const key = typeof code === 'string' && /^[A-Za-z0-9_-]{24}$/.test(code) ? hash(code) : '';
    const ticket = tickets.get(key);
    if (!ticket || ticket.expires <= now()) {
      tickets.delete(key);
      fail('연결 코드가 만료되었거나 이미 사용되었습니다.', 403);
    }
    return { key, ticket };
  }

  function register(ticket, name) {
    const account = ticket.role === 'staff' ? randomUUID() : 'owner';
    const deviceName = typeof name === 'string' ? name.trim().slice(0, 80) : '';
    const token = randomBytes(32).toString('base64url');
    if (ticket.role === 'staff') run('INSERT INTO workshop_accounts VALUES (?, ?, ?)', account, ticket.name, 'staff');
    run(`INSERT INTO workshop_devices (id, account_id, name, token_hash, registered_at)
      VALUES (?, ?, ?, ?, ?)`, ticket.id, account, deviceName || '갤럭시', hash(token), new Date(now()).toISOString());
    return token;
  }

  function authenticate(auth) {
    const match = typeof auth === 'string' && /^Bearer ([A-Za-z0-9_-]{43})$/.exec(auth);
    const device = match ? one(deviceSelect + ' AND d.token_hash = ?', hash(match[1])) : null;
    if (!device) fail('등록된 매장폰만 연결할 수 있습니다.', 401);
    lastSeen.set(device.id, new Date(now()).toISOString());
    return device;
  }

  function revoke(id) {
    run('UPDATE workshop_devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', new Date(now()).toISOString(), id);
    lastSeen.delete(id);
  }

  function audit(device, action, id) {
    run(`INSERT INTO workshop_mobile_audit (account_id, device_id, action, record_id, at)
      VALUES (?, ?, ?, ?, ?)`, device.accountId, device.id, action, id, new Date(now()).toISOString());
  }

  return { invite, invitation, register, authenticate, revoke, audit, consume: key => tickets.delete(key),
    find: id => one(deviceSelect + ' AND d.id = ?', id),
    list: () => all(deviceSelect + ' ORDER BY a.role, a.name, d.registered_at')
      .map(device => ({ ...device, lastSeen: lastSeen.get(device.id) ?? null })),
  };
}
