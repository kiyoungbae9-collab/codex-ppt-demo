import crypto from 'node:crypto';
import fs from 'node:fs';
import { KEY_PATH } from './config.js';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const [alg, saltHex, hashHex] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !saltHex || !hashHex) return false;
  const hash = crypto.scryptSync(String(password), Buffer.from(saltHex, 'hex'), 64);
  const expected = Buffer.from(hashHex, 'hex');
  return expected.length === hash.length && crypto.timingSafeEqual(expected, hash);
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

let key;
function secretKey() {
  if (key) return key;
  if (!fs.existsSync(KEY_PATH)) {
    fs.writeFileSync(KEY_PATH, crypto.randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
  }
  key = Buffer.from(fs.readFileSync(KEY_PATH, 'utf8').trim(), 'hex');
  return key;
}

/** SMTP 비밀번호·API 키 같은 비밀값은 data/secret.key 로 AES-256-GCM 암호화해 저장한다. */
export function encryptSecret(plain) {
  if (plain == null || plain === '') return '';
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', secretKey(), iv);
  const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return `enc:v1:${iv.toString('hex')}:${c.getAuthTag().toString('hex')}:${enc.toString('hex')}`;
}

export function decryptSecret(stored) {
  if (!stored) return '';
  if (!String(stored).startsWith('enc:v1:')) return String(stored);
  const [, , ivHex, tagHex, dataHex] = String(stored).split(':');
  const d = crypto.createDecipheriv('aes-256-gcm', secretKey(), Buffer.from(ivHex, 'hex'));
  d.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([d.update(Buffer.from(dataHex, 'hex')), d.final()]).toString('utf8');
}

/**
 * PDF·첨부파일 링크용 서명 토큰. iPhone 홈 화면 앱은 PDF 를 별도 창으로 열 때 로그인 쿠키가 전달되지 않으므로
 * 파일 주소에 이 토큰(사용자 id + 만료시각 + HMAC)을 붙여 본인 확인을 한다. 파일 내려받기·미리보기에만 쓰인다.
 */
function linkKey() {
  return crypto.createHash('sha256').update('seltec-file-link:').update(secretKey()).digest();
}

export function signFileToken(userId, hours) {
  const body = `${Number(userId)}.${Math.floor(Date.now() / 1000) + Math.round(hours * 3600)}`;
  return `${body}.${crypto.createHmac('sha256', linkKey()).update(body).digest('base64url')}`;
}

/** 올바르고 만료되지 않은 토큰이면 사용자 id, 아니면 null */
export function verifyFileToken(token) {
  const m = /^(\d+)\.(\d+)\.([A-Za-z0-9_-]+)$/.exec(String(token || ''));
  if (!m) return null;
  const expected = crypto.createHmac('sha256', linkKey()).update(`${m[1]}.${m[2]}`).digest();
  const given = Buffer.from(m[3], 'base64url');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  if (Number(m[2]) * 1000 < Date.now()) return null;
  return Number(m[1]);
}

export function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}
