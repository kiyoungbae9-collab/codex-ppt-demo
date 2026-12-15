import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { client, startApp } from './helpers.js';

let app;
let one;
test.before(async () => {
  app = await startApp();
  ({ one } = await import('../server/db.js'));
});
test.after(async () => app.close());

const maxAge = (r) => Number(/Max-Age=(\d+)/.exec(r.headers.get('set-cookie'))?.[1]);
const sessionDays = (cookie) => {
  const token = cookie.split('=')[1];
  const row = one("SELECT julianday(expires_at) - julianday('now','localtime') AS d FROM sessions WHERE token = ?", token);
  return row?.d;
};

async function loginAs(username, password, remember) {
  let cookie = '';
  const c = client(app.base);
  const r = await c.raw('POST', '/api/auth/login', { username, password, ...(remember === undefined ? {} : { remember }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  return { c, r, cookie };
}

test('로그인 상태 유지: 체크하면 1년, 아니면 12시간', async () => {
  const keep = await loginAs('manager', 'demo1234!', true);
  assert.equal(keep.r.status, 200);
  assert.equal(maxAge(keep.r), 365 * 86400, '쿠키 1년');
  assert.ok(Math.abs(sessionDays(keep.cookie) - 365) < 0.01, 'DB 세션도 1년');

  const plain = await loginAs('manager', 'demo1234!');
  assert.equal(maxAge(plain.r), 12 * 3600, '기본 12시간');
  assert.ok(Math.abs(sessionDays(plain.cookie) * 24 - 12) < 0.1);

  const odd = await loginAs('manager', 'demo1234!', 'yes');
  assert.equal(maxAge(odd.r), 12 * 3600, 'true 만 로그인 유지로 인정');
  assert.equal((await keep.c.get('/api/auth/me')).data.user.username, 'manager');
});

test('비밀번호 변경: 지금 기기는 유지, 다른 기기(로그인 유지 포함)는 끊김', async () => {
  const phone = await loginAs('engineer', 'demo1234!', true);
  const pc = await loginAs('engineer', 'demo1234!', true);
  assert.equal((await pc.c.post('/api/auth/password', { current: 'demo1234!', next: 'newpass-1234' })).status, 200);
  assert.equal((await pc.c.get('/api/auth/me')).data.user?.username, 'engineer', '바꾼 기기는 그대로');
  assert.equal((await phone.c.get('/api/auth/me')).data.user, null, '다른 기기는 로그아웃');
  assert.equal((await phone.c.get('/api/quotes')).status, 401);
  assert.equal((await loginAs('engineer', 'demo1234!')).r.status, 401, '예전 비밀번호 거부');
  assert.equal((await loginAs('engineer', 'newpass-1234')).r.status, 200);
});

test('관리자가 비밀번호를 초기화하면 그 사람의 모든 기기 로그인이 끊김', async () => {
  const admin = await loginAs('admin', 'seltec1234!');
  const victim = await loginAs('manager', 'demo1234!', true);
  const id = one("SELECT id FROM users WHERE username = 'manager'").id;
  assert.equal((await admin.c.put(`/api/users/${id}`, { password: 'reset-5678' })).status, 200);
  assert.equal((await victim.c.get('/api/auth/me')).data.user, null);
  assert.equal((await admin.c.get('/api/auth/me')).data.user?.username, 'admin', '초기화한 관리자는 그대로');
  const again = await loginAs('manager', 'reset-5678');
  assert.equal(again.r.data.user.mustChangePassword, true, '초기화한 비밀번호는 첫 로그인 때 변경');
});

test('비밀번호 재설정 도구: 서버 컴퓨터에서 새 비밀번호 지정, 로그인 끊김, 잘못된 입력 거부', async () => {
  const script = fileURLToPath(new URL('../scripts/reset-password.js', import.meta.url));
  const runTool = (input, args = []) => spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', script, ...args], {
    input, encoding: 'utf8', env: { ...process.env, SELTEC_DATA_DIR: app.dir },
  });
  const before = await loginAs('admin', 'seltec1234!', true);

  const short = runTool('admin\nshort\nshort\nshort\n');
  assert.equal(short.status, 1, '8자 미만 3번이면 실패');
  assert.match(short.stdout, /8자 이상/);
  const mismatch = runTool('admin\nabcd-1234\nabcd-9999\nabcd-1234\nabcd-0000\nabcd-1234\nzzzz-1234\n');
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.stdout, /두 번 입력한 비밀번호가 다릅니다/);
  assert.equal(runTool('', ['nobody']).status, 1, '없는 아이디');
  assert.equal((await before.c.get('/api/auth/me')).data.user?.username, 'admin', '실패하면 아무것도 바뀌지 않음');

  const ok = runTool('\nMy-new-pass 1\nMy-new-pass 1\n'); // 아이디를 비우면 admin
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /완료: admin/);
  assert.doesNotMatch(ok.stdout, /My-new-pass/, '비밀번호는 화면에 찍히지 않음');
  assert.equal((await before.c.get('/api/auth/me')).data.user, null, '로그인 유지 중이던 기기도 끊김');
  assert.equal((await loginAs('admin', 'seltec1234!')).r.status, 401);
  const after = await loginAs('admin', 'My-new-pass 1');
  assert.equal(after.r.status, 200);
  assert.equal(after.r.data.user.mustChangePassword, false, '직접 정한 비밀번호라 다시 바꾸라고 하지 않음');
});
