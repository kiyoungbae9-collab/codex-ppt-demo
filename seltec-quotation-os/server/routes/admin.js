// 로그인, 환경설정, 사용자 관리
import { Router } from 'express';
import multer from 'multer';
import { all, one, run } from '../db.js';
import { clearSessionCookie, endSessions, fileTokenFor, HttpError, login, logout, publicUser, requireAuth, requireRole, setSessionCookie } from '../auth.js';
import { hashPassword, verifyPassword } from '../security.js';
import { getSetting, hasSecret, setSetting } from '../settings.js';
import { decodeUploadName, storeFile } from '../storage.js';
import { sendTestEmail, verifySmtp } from '../mailer.js';
import { companyLogo } from '../branding.js';

const r = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

r.post('/auth/login', (req, res) => {
  const { token, maxAge, user } = login(req.body?.username, req.body?.password, { remember: req.body?.remember === true });
  setSessionCookie(res, token, maxAge);
  res.json({ user, fileToken: fileTokenFor(user) });
});

r.post('/auth/logout', (req, res) => {
  logout(req.sessionToken);
  clearSessionCookie(res);
  res.json({ ok: true });
});

r.get('/auth/me', (req, res) => res.json({ user: req.user || null, fileToken: fileTokenFor(req.user) }));

r.post('/auth/password', requireAuth, (req, res) => {
  const { current, next } = req.body || {};
  const u = one('SELECT * FROM users WHERE id = ?', req.user.id);
  if (!verifyPassword(current, u.password_hash)) throw new HttpError(400, '현재 비밀번호가 올바르지 않습니다.');
  if (!next || String(next).length < 8) throw new HttpError(400, '새 비밀번호는 8자 이상이어야 합니다.');
  run('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', hashPassword(next), u.id);
  endSessions(u.id, req.sessionToken); // 다른 기기(잃어버린 핸드폰 등)의 로그인은 끊고, 지금 기기는 유지
  res.json({ ok: true });
});

// 로고는 로그인 화면에서도 쓰므로 공개
r.get('/settings/logo', (req, res) => {
  const { mime, buffer, custom } = companyLogo(getSetting('company'));
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Content-Type', mime);
  res.setHeader('X-Logo-Source', custom ? 'uploaded' : 'default');
  res.end(buffer);
});

r.use(requireAuth);

r.get('/settings', (req, res) => {
  res.json({
    company: getSetting('company'),
    quote: getSetting('quote'),
    smtp: { ...getSetting('smtp'), hasPassword: Boolean(process.env.SMTP_PASS) || hasSecret('smtp_pass') },
    email: getSetting('email'),
    ai: { ...getSetting('ai'), hasKey: Boolean(process.env.ANTHROPIC_API_KEY) || hasSecret('anthropic_api_key') },
  });
});

r.put('/settings/:key', requireRole('admin'), (req, res) => {
  const key = req.params.key;
  if (!['company', 'quote', 'smtp', 'email', 'ai'].includes(key)) throw new HttpError(400, '알 수 없는 설정입니다.');
  const value = { ...(req.body || {}) };
  if (key === 'smtp') {
    if (value.password !== undefined) {
      if (value.password !== '') setSetting('smtp_pass', value.password, req.user.id);
      if (value.clearPassword) setSetting('smtp_pass', '', req.user.id);
    }
    delete value.password;
    delete value.clearPassword;
    delete value.hasPassword;
    value.port = Number(value.port) || 465;
  }
  if (key === 'ai') {
    if (value.apiKey) setSetting('anthropic_api_key', value.apiKey, req.user.id);
    if (value.clearKey) setSetting('anthropic_api_key', '', req.user.id);
    delete value.apiKey;
    delete value.clearKey;
    delete value.hasKey;
  }
  if (key === 'company') value.logoFileId = getSetting('company').logoFileId; // 로고는 업로드 API 로만 변경
  setSetting(key, value, req.user.id);
  res.json({ ok: true, value: getSetting(key) });
});

r.post('/settings/logo', requireRole('admin'), upload.single('file'), (req, res) => {
  if (!req.file) throw new HttpError(400, '로고 파일을 선택하세요.');
  if (!/^image\/(png|jpeg|svg\+xml|webp)$/.test(req.file.mimetype)) throw new HttpError(400, 'PNG, JPG, SVG, WEBP 이미지만 사용할 수 있습니다.');
  const f = storeFile({ relDir: 'settings/logo', fileName: decodeUploadName(req.file.originalname), buffer: req.file.buffer, mime: req.file.mimetype, category: 'logo', userId: req.user.id });
  setSetting('company', { ...getSetting('company'), logoFileId: f.id }, req.user.id);
  res.json({ ok: true, fileId: f.id });
});

r.delete('/settings/logo', requireRole('admin'), (req, res) => {
  setSetting('company', { ...getSetting('company'), logoFileId: null }, req.user.id);
  res.json({ ok: true });
});

r.post('/settings/smtp/verify', requireRole('admin'), async (req, res) => res.json(await verifySmtp()));
r.post('/settings/smtp/test', requireRole('admin'), async (req, res) => {
  if (!req.body?.to) throw new HttpError(400, '테스트 수신 주소를 입력하세요.');
  res.json(await sendTestEmail(req.body.to, req.user));
});

// ── 사용자 ─────────────────────────────────────────────
r.get('/users', (req, res) => res.json(all('SELECT * FROM users ORDER BY id').map(publicUser)));

r.post('/users', requireRole('admin'), (req, res) => {
  const b = req.body || {};
  if (!b.username || !b.name || !b.password) throw new HttpError(400, '아이디, 이름, 초기 비밀번호를 입력하세요.');
  if (!['admin', 'manager', 'staff'].includes(b.role)) throw new HttpError(400, '권한을 선택하세요.');
  if (one('SELECT id FROM users WHERE username = ?', b.username)) throw new HttpError(409, '이미 사용 중인 아이디입니다.');
  run(
    'INSERT INTO users(username, name, email, phone, dept, role, password_hash, must_change_password) VALUES (?,?,?,?,?,?,?,1)',
    b.username, b.name, b.email || null, b.phone || null, b.dept || null, b.role, hashPassword(b.password),
  );
  res.json(all('SELECT * FROM users ORDER BY id').map(publicUser));
});

r.put('/users/:id', requireRole('admin'), (req, res) => {
  const b = req.body || {};
  const u = one('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!u) throw new HttpError(404, '사용자를 찾을 수 없습니다.');
  if (u.id === req.user.id && (b.role && b.role !== 'admin' || b.active === false)) throw new HttpError(400, '본인의 관리자 권한은 해제할 수 없습니다.');
  run(
    'UPDATE users SET name = ?, email = ?, phone = ?, dept = ?, role = ?, active = ? WHERE id = ?',
    b.name ?? u.name, b.email ?? u.email, b.phone ?? u.phone, b.dept ?? u.dept, b.role ?? u.role, b.active === undefined ? u.active : b.active ? 1 : 0, u.id,
  );
  if (b.password) {
    run('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?', hashPassword(b.password), u.id);
    endSessions(u.id, u.id === req.user.id ? req.sessionToken : null);
  }
  if (b.active === false) endSessions(u.id);
  res.json(all('SELECT * FROM users ORDER BY id').map(publicUser));
});

export default r;
