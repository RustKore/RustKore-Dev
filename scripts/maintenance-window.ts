// Operator-only building blocks. Never expose these through the Worker or MCP.
// Every privileged write must be contained in ONE D1 batch.
const control = '_rk_maintenance_window';
const quote = (name: string) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error('Unsupported table name');
  return '"' + name + '"';
};
const triggerName = (table: string, operation: string) => '_rk_freeze_' + table + '_' + operation;
const tablesSql = "SELECT name FROM sqlite_master WHERE type='table' AND substr(name,1,7)<>'sqlite_' AND substr(name,1,4)<>'_cf_' AND name<>'" + control + "' ORDER BY name";
const operations = ['INSERT', 'UPDATE', 'DELETE'] as const;
const triggerSql = (table: string, op: string) =>
  'CREATE TRIGGER ' + quote(triggerName(table, op)) + ' BEFORE ' + op + ' ON ' + quote(table) +
  " WHEN (SELECT permit FROM " + quote(control) + " WHERE id=1) IS NOT 1 BEGIN SELECT RAISE(ABORT,'RustKore maintenance window'); END";

export function protectTables(db: D1Database, tables: string[]): D1PreparedStatement[] {
  return tables.flatMap(table => operations.map(op => db.prepare(triggerSql(table, op))));
}

export async function maintenanceInventory(db: D1Database): Promise<string[]> {
  const result = await db.prepare(tablesSql).all<{ name: string }>();
  return result.results.map(r => { quote(r.name); return r.name; });
}

export async function activateMaintenance(db: D1Database): Promise<string[]> {
  const tables = await maintenanceInventory(db);
  const exists = await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").bind(control).first();
  if (exists) throw new Error('Maintenance already exists; verify its coverage before continuing');
  // Assert the inventory inside the same transaction as trigger installation.
  const expected = JSON.stringify(tables);
  await db.batch([
    db.prepare('CREATE TABLE ' + quote(control) + ' (id INTEGER PRIMARY KEY CHECK(id=1), permit INTEGER NOT NULL CHECK(permit IN (0,1)), inventory_ok INTEGER NOT NULL CHECK(inventory_ok=1))'),
    db.prepare("INSERT INTO " + quote(control) + " SELECT 1,0,CASE WHEN (SELECT count(*) FROM (" + tablesSql + "))=json_array_length(?) AND NOT EXISTS(SELECT 1 FROM (" + tablesSql + ") t WHERE t.name NOT IN (SELECT value FROM json_each(?))) THEN 1 ELSE 0 END").bind(expected, expected),
    ...protectTables(db, tables),
  ]);
  return tables;
}

export async function verifyMaintenance(db: D1Database): Promise<void> {
  const row = await db.prepare('SELECT permit FROM ' + quote(control) + ' WHERE id=1').first<{ permit: number }>();
  if (row?.permit !== 0) throw new Error('Maintenance permit is missing or open');
  const tables = await maintenanceInventory(db);
  const triggers = await db.prepare("SELECT name,tbl_name,sql FROM sqlite_master WHERE type='trigger'").all<{ name: string; tbl_name: string; sql: string }>();
  const names = new Map(triggers.results.map(r => [r.name, r]));
  for (const table of tables) for (const op of operations) {
    const trigger = names.get(triggerName(table, op));
    if (trigger?.tbl_name !== table || trigger.sql !== triggerSql(table, op)) throw new Error('Invalid maintenance trigger for ' + table + ' ' + op);
  }
}

// Only a trusted operator can construct the statements. The permit is never
// committed open. A failed statement rolls the entire D1 batch back.
// New application tables MUST be protected in this same batch.
export async function maintenanceBatch(db: D1Database, statements: D1PreparedStatement[], newTables: string[] = []) {
  await verifyMaintenance(db);
  return db.batch([
    db.prepare('INSERT INTO ' + quote(control) + ' (id,permit,inventory_ok) VALUES(1,1,CASE WHEN EXISTS(SELECT 1 FROM ' + quote(control) + ' WHERE id=1 AND permit=0) THEN 1 ELSE 0 END) ON CONFLICT(id) DO UPDATE SET permit=excluded.permit,inventory_ok=excluded.inventory_ok'),
    ...statements,
    ...protectTables(db, newTables),
    // A new table without guards must roll back the entire migration.
    db.prepare('UPDATE ' + quote(control) + ` SET inventory_ok=CASE WHEN NOT EXISTS (
      SELECT 1 FROM (${tablesSql}) t WHERE (SELECT count(*) FROM sqlite_master m
      WHERE m.type='trigger' AND m.tbl_name=t.name AND m.name IN (
      '_rk_freeze_'||t.name||'_INSERT','_rk_freeze_'||t.name||'_UPDATE','_rk_freeze_'||t.name||'_DELETE'))<>3
    ) THEN 1 ELSE 0 END WHERE id=1`),
    db.prepare('UPDATE ' + quote(control) + ' SET permit=0 WHERE id=1'),
  ]);
}

// Requires separate human approval after all writers and schemas are verified.
export async function deactivateMaintenance(db: D1Database): Promise<void> {
  await verifyMaintenance(db);
  const tables = await maintenanceInventory(db);
  await db.batch([
    ...tables.flatMap(table => operations.map(op => db.prepare('DROP TRIGGER ' + quote(triggerName(table, op))))),
    db.prepare('DROP TABLE ' + quote(control)),
  ]);
}
