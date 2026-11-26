import { randomUUID } from 'node:crypto';

const maintenanceTables = new Set(['vehicles', 'visits', 'jobs', 'plans']);
const queueTables = new Set(['jobs', 'vehicles', 'customers', 'job_sms', 'sms_schedules',
  'phone_sms_dispatch', 'phone_sms_config', 'phone_sender_control']);

export function createLedgerReads(database, onQueueChange) {
  const statements = new Map();
  const epoch = randomUUID();
  let revision = 0;
  let maintenance = 0;
  let queue = 0;
  let changes;
  const external = database.prepare('PRAGMA data_version');
  let diskVersion = external.get().data_version;

  function prepare(sql) {
    if (statements.has(sql)) return statements.get(sql);
    // 화면마다 같은 조회를 준비하는 비용을 줄인다. 동적 분류 SQL 등이
    // 많아져도 프로세스 메모리상에 붙드는 문장 수는 제한한다.
    if (statements.size >= 256) statements.delete(statements.keys().next().value);
    const statement = database.prepare(sql);
    statements.set(sql, statement);
    return statement;
  }

  function publish(tables) {
    if (!tables.size) return;
    revision++;
    if (tables.has('*') || [...tables].some(table => maintenanceTables.has(table))) maintenance++;
    if (tables.has('*') || [...tables].some(table => queueTables.has(table))) {
      queue++;
      onQueueChange();
    }
  }

  function run(sql, ...args) {
    const result = prepare(sql).run(...args);
    if (result.changes) {
      const table = /^(?:INSERT(?: OR \w+)? INTO|UPDATE|DELETE FROM)\s+(\w+)/i.exec(sql.trim())?.[1]?.toLowerCase() ?? '*';
      if (changes) changes.add(table);
      else publish(new Set([table]));
    }
    return result;
  }

  function transaction(work) {
    database.exec('BEGIN IMMEDIATE');
    changes = new Set();
    let result;
    let committed;
    try {
      result = work();
      database.exec('COMMIT');
      committed = changes;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    } finally { changes = undefined; }
    // 재고가 부족해 롤백된 정비는 화면을 깨우거나 문자 인수 신호를 만들지 않는다.
    publish(committed);
    return result;
  }

  function versions() {
    const current = external.get().data_version;
    if (current !== diskVersion) {
      diskVersion = current;
      publish(new Set(['*']));
    }
    return { revision: `${epoch}:${revision}`, maintenance, queue };
  }

  return { run, transaction, versions, one: (sql, ...args) => prepare(sql).get(...args),
    all: (sql, ...args) => prepare(sql).all(...args) };
}
