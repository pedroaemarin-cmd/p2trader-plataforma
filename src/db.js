// Banco D1: tabelas criadas sozinhas no primeiro acesso.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS config (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS clientes (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     email TEXT UNIQUE NOT NULL,
     nome TEXT NOT NULL DEFAULT '',
     obs TEXT NOT NULL DEFAULT '',
     criado INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS contas (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     cliente_id INTEGER NOT NULL,
     login TEXT NOT NULL,
     srv TEXT NOT NULL,
     tipo TEXT NOT NULL DEFAULT 'D',
     ativa INTEGER NOT NULL DEFAULT 1,
     criado INTEGER NOT NULL,
     ultimo_acesso INTEGER,
     ultimo_build TEXT,
     UNIQUE(login, srv))`,
  `CREATE TABLE IF NOT EXISTS licencas (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     cliente_id INTEGER NOT NULL,
     produtos TEXT NOT NULL,
     expira INTEGER NOT NULL,
     status TEXT NOT NULL DEFAULT 'ativa',
     so_demo INTEGER NOT NULL DEFAULT 0,
     origem TEXT NOT NULL DEFAULT 'manual',
     ref TEXT,
     obs TEXT NOT NULL DEFAULT '',
     criado INTEGER NOT NULL,
     atualizado INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS versoes (
     produto TEXT PRIMARY KEY,
     ultima TEXT NOT NULL,
     minima TEXT NOT NULL DEFAULT '',
     notas TEXT NOT NULL DEFAULT '',
     atualizado INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS eventos (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     quando INTEGER NOT NULL,
     tipo TEXT NOT NULL,
     cliente_id INTEGER,
     detalhe TEXT NOT NULL DEFAULT '')`,
  `CREATE INDEX IF NOT EXISTS ix_lic_cli ON licencas(cliente_id)`,
  `CREATE INDEX IF NOT EXISTS ix_contas_cli ON contas(cliente_id)`,
];

let pronto = false;
export async function garantirBanco(db) {
  if (pronto) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  pronto = true;
}

export const agora = () => Math.floor(Date.now() / 1000);

export async function cfgGet(db, k) {
  const r = await db.prepare('SELECT v FROM config WHERE k=?').bind(k).first();
  return r ? r.v : null;
}
export async function cfgSet(db, k, v) {
  await db.prepare('INSERT INTO config(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').bind(k, v).run();
}
export async function evento(db, tipo, clienteId, detalhe) {
  await db.prepare('INSERT INTO eventos(quando,tipo,cliente_id,detalhe) VALUES(?,?,?,?)')
    .bind(agora(), tipo, clienteId ?? null, String(detalhe ?? '').slice(0, 500)).run();
}
