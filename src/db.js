// Banco D1: tabelas criadas sozinhas no primeiro acesso.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS config (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS clientes (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     email TEXT UNIQUE NOT NULL,
     nome TEXT NOT NULL DEFAULT '',
     cpf TEXT NOT NULL DEFAULT '',
     teste_usado INTEGER NOT NULL DEFAULT 0,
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
  `CREATE TABLE IF NOT EXISTS pedidos (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     cliente_id INTEGER NOT NULL,
     produtos TEXT NOT NULL,
     modo TEXT NOT NULL,
     meses INTEGER NOT NULL,
     valor REAL NOT NULL,
     login TEXT NOT NULL DEFAULT '',
     srv TEXT NOT NULL DEFAULT '',
     mp_id TEXT,
     status TEXT NOT NULL DEFAULT 'aguardando',
     criado INTEGER NOT NULL,
     atualizado INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS mp_pag (
     pag_id TEXT PRIMARY KEY,
     pedido_id INTEGER NOT NULL,
     status TEXT NOT NULL,
     valor REAL,
     quando INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS logins (
     token TEXT PRIMARY KEY,
     cliente_id INTEGER NOT NULL,
     expira INTEGER NOT NULL,
     usado INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS retornos (
     token TEXT PRIMARY KEY,
     pedido_id INTEGER NOT NULL,
     cliente_id INTEGER NOT NULL,
     expira INTEGER NOT NULL,
     usado INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS arquivos (
     caminho TEXT PRIMARY KEY,
     produto TEXT NOT NULL,
     versao TEXT NOT NULL DEFAULT '',
     tamanho INTEGER NOT NULL,
     dados BLOB NOT NULL,
     atualizado INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS aceites (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     quando INTEGER NOT NULL,
     cliente_id INTEGER,
     pedido_id INTEGER,
     tipo TEXT NOT NULL,
     termos TEXT NOT NULL,
     ip TEXT NOT NULL DEFAULT '',
     navegador TEXT NOT NULL DEFAULT '',
     resumo TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS ga_revogados (
     cid TEXT PRIMARY KEY,
     quando INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS ix_lic_cli ON licencas(cliente_id)`,
  `CREATE INDEX IF NOT EXISTS ix_ped_mp ON pedidos(mp_id)`,
  `CREATE INDEX IF NOT EXISTS ix_contas_cli ON contas(cliente_id)`,
];

// colunas acrescentadas depois da primeira versao (o banco de producao ja existia)
const COLUNAS = [
  ['clientes', 'cpf', "TEXT NOT NULL DEFAULT ''"],
  ['clientes', 'teste_usado', 'INTEGER NOT NULL DEFAULT 0'],
  ['licencas', 'avisos', "TEXT NOT NULL DEFAULT ''"],
  ['pedidos', 'pago_em', 'INTEGER'],
  ['pedidos', 'plano', "TEXT NOT NULL DEFAULT ''"],
  ['pedidos', 'fundador', 'INTEGER NOT NULL DEFAULT 0'],
  ['pedidos', 'avisos', "TEXT NOT NULL DEFAULT ''"],
  ['pedidos', 'ga', "TEXT NOT NULL DEFAULT ''"],
];

let pronto = false;
export async function garantirBanco(db) {
  if (pronto) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  for (const [t, c, def] of COLUNAS) {
    const { results } = await db.prepare(`PRAGMA table_info(${t})`).all();
    if (!results.some((r) => r.name === c)) await db.prepare(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`).run();
  }
  pronto = true;
}

// versão dos termos de uso e da política de privacidade mostrada no aceite
export const TERMOS_VERSAO = '1.0';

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
