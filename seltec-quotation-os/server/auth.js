import { SESSION_HOURS } from './config.js';
import { one, run } from './db.js';
import { randomToken, signFileToken, verifyFileToken, verifyPassword } from './security.js';

export const COOKIE = 'sqos_session';

export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function login(username, password) {
  const user = one('SELECT * FROM users WHERE username = ? AND active = 1', String(username || '').trim());
  if (!user || !verifyPassword(password, user.password_hash)) throw new HttpError(401, '아이디 또는 비밀번호가 올바르지 않습니다.');
  const token = randomToken();
  run("INSERT INTO sessions(token, user_id, expires_at) VALUES (?, ?, datetime('now','localtime', ?))", token, user.id, `+${SESSION_HOURS} hours`);
  run("DELETE FROM sessions WHERE expires_at < datetime('now','localtime')");
  return { token, user: publicUser(user) };
}

export function logout(token) {
  if (token) run('DELETE FROM sessions WHERE token = ?', token);
}

export function publicUser(u) {
  if (!u) return null;
  return { id: u.id, username: u.username, name: u.name, email: u.email, phone: u.phone, dept: u.dept, role: u.role, mustChangePassword: Boolean(u.must_change_password), active: Boolean(u.active) };
}

export function sessionMiddleware(req, _res, next) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  req.sessionToken = token;
  if (token) {
    const row = one(
      "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > datetime('now','localtime') AND u.active = 1",
      token,
    );
    if (row) req.user = publicUser(row);
  }
  // 파일 내려받기·PDF 미리보기 주소는 서명 토큰(?t=)으로도 열 수 있다 (iPhone 홈 화면 앱용)
  if (!req.user && req.method === 'GET' && req.query?.t && FILE_LINK_PATH.test(req.path)) {
    const uid = verifyFileToken(req.query.t);
    const row = uid && one('SELECT * FROM users WHERE id = ? AND active = 1', uid);
    if (row) req.user = publicUser(row);
  }
  next();
}

const FILE_LINK_PATH = /^\/api\/(files\/\d+|quotes\/preview-pdf\/[a-f0-9]+)$/;
export const fileTokenFor = (user) => (user ? signFileToken(user.id, SESSION_HOURS) : null);

export function requireAuth(req, _res, next) {
  if (!req.user) return next(new HttpError(401, '로그인이 필요합니다.'));
  next();
}

const RANK = { staff: 1, manager: 2, admin: 3 };
export function requireRole(role) {
  return (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, '로그인이 필요합니다.'));
    if ((RANK[req.user.role] || 0) < RANK[role]) return next(new HttpError(403, '권한이 없습니다. 관리자 또는 승인권자에게 요청하세요.'));
    next();
  };
}

export const canApprove = (user) => (RANK[user?.role] || 0) >= RANK.manager;

export function setSessionCookie(res, token) {
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_HOURS * 3600}`);
}

export function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
}
