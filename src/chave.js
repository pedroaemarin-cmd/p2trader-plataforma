// Chave Ed25519 que assina os passes. Gerada dentro do Worker, guardada no banco.
// A parte publica vai embutida nos produtos (P2_Chave.mqh).
import { cfgGet, cfgSet } from './db.js';

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

let cache = null;

export async function chaveExiste(db) {
  return (await cfgGet(db, 'chave_pub')) !== null;
}

export async function gerarChave(db) {
  if (await chaveExiste(db)) throw new Error('a chave ja existe');
  const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const priv = await crypto.subtle.exportKey('pkcs8', kp.privateKey);
  const pub = await crypto.subtle.exportKey('raw', kp.publicKey);
  await cfgSet(db, 'chave_priv', b64(priv));
  await cfgSet(db, 'chave_pub', hex(pub));
  cache = null;
  return hex(pub);
}

// importa uma chave existente (restaurar backup): 32 bytes da semente em hex
export async function importarChave(db, sementeHex) {
  if (await chaveExiste(db)) throw new Error('a chave ja existe');
  const seed = Uint8Array.from(sementeHex.match(/../g).map((h) => parseInt(h, 16)));
  if (seed.length !== 32) throw new Error('semente deve ter 32 bytes');
  // PKCS#8 de Ed25519 = prefixo fixo + 32 bytes
  const pre = Uint8Array.from([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20]);
  const pk8 = new Uint8Array(48); pk8.set(pre); pk8.set(seed, 16);
  const k = await crypto.subtle.importKey('pkcs8', pk8, { name: 'Ed25519' }, true, ['sign']);
  const jwk = await crypto.subtle.exportKey('jwk', k);
  const pub = Uint8Array.from(atob(jwk.x.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - jwk.x.length % 4) % 4)), (c) => c.charCodeAt(0));
  await cfgSet(db, 'chave_priv', b64(pk8));
  await cfgSet(db, 'chave_pub', hex(pub));
  cache = null;
  return hex(pub);
}

export async function chavePublica(db) {
  return await cfgGet(db, 'chave_pub');
}

// semente (32 bytes) em hex, para o backup do Pedro
export async function sementeBackup(db) {
  const p = await cfgGet(db, 'chave_priv');
  if (!p) return null;
  return hex(unb64(p).slice(16));
}

async function chavePrivada(db) {
  if (cache) return cache;
  const p = await cfgGet(db, 'chave_priv');
  if (!p) return null;
  cache = await crypto.subtle.importKey('pkcs8', unb64(p), { name: 'Ed25519' }, false, ['sign']);
  return cache;
}

export async function assinar(db, texto) {
  const k = await chavePrivada(db);
  if (!k) throw new Error('chave nao configurada');
  const sig = await crypto.subtle.sign({ name: 'Ed25519' }, k, new TextEncoder().encode(texto));
  return hex(sig);
}
