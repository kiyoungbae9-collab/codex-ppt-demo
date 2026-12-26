// 비밀번호를 잊었을 때: 서버 컴퓨터(Mac)에서 직접 새 비밀번호를 정한다.
//   npm run reset-password            (아이디를 물어봄, 기본 admin)
//   npm run reset-password -- 아이디
// 서버가 켜져 있어도 됩니다. 새 비밀번호는 화면에 보이지 않고, 바꾸면 그 사람의 모든 기기 로그인이 끊깁니다.
// 이 컴퓨터의 data 폴더를 열 수 있는 사람만 쓸 수 있습니다(웹으로는 열리지 않음).
import readline from 'node:readline';
import { Writable } from 'node:stream';

const { movedNotice } = await import('../server/config.js');
if (movedNotice()) {
  console.log(movedNotice());
  process.exit(1);
}
const { openDb, closeDb, one, all, run } = await import('../server/db.js');
const { hashPassword } = await import('../server/security.js');
const { DB_PATH } = await import('../server/config.js');

const tty = Boolean(process.stdin.isTTY);
let muted = false;
const out = new Writable({
  write(chunk, enc, cb) {
    if (!muted) process.stdout.write(chunk, enc);
    cb();
  },
});
const rl = readline.createInterface({ input: process.stdin, output: out, terminal: tty });
const lines = rl[Symbol.asyncIterator]();
rl.on('SIGINT', () => {
  console.log('\n취소했습니다. 비밀번호는 바뀌지 않았습니다.');
  closeDb();
  process.exit(130);
});

async function ask(question, { hidden = false } = {}) {
  process.stdout.write(question);
  muted = hidden;
  const { value, done } = await lines.next();
  muted = false;
  if (hidden && tty) process.stdout.write('\n');
  if (done) throw new Error('입력이 끝났습니다.');
  return String(value).replace(/\r$/, '');
}

const ROLE = { admin: '관리자', manager: '승인권자', staff: '담당자' };

function finish(code) {
  rl.close();
  closeDb();
  process.exitCode = code;
}

try {
  openDb();
  console.log('SELTEC Quotation OS — 비밀번호 재설정');
  console.log(`데이터: ${DB_PATH}\n`);
  const users = all('SELECT username, name, role, active FROM users ORDER BY id');
  for (const u of users) console.log(`  ${u.username}  ${u.name} (${ROLE[u.role] || u.role})${u.active ? '' : '  — 사용 안 함'}`);
  console.log('');

  const username = (process.argv[2] || (await ask('비밀번호를 바꿀 아이디 [admin]: ')).trim() || 'admin').trim();
  const user = one('SELECT id, username, name, active FROM users WHERE username = ?', username);
  if (!user) throw new Error(`'${username}' 아이디가 없습니다.`);
  if (!user.active) throw new Error(`'${username}' 계정은 '사용 안 함' 상태입니다. 환경설정 > 사용자·권한에서 먼저 켜세요.`);

  let next = '';
  for (let tries = 0; tries < 3 && !next; tries += 1) {
    const a = await ask('새 비밀번호 (8자 이상, 입력해도 화면에 보이지 않습니다): ', { hidden: true });
    if (a.length < 8) {
      console.log('  8자 이상으로 입력하세요.');
      continue;
    }
    const b = await ask('한 번 더 입력: ', { hidden: true });
    if (a !== b) {
      console.log('  두 번 입력한 비밀번호가 다릅니다. 다시 입력하세요.');
      continue;
    }
    next = a;
  }
  if (!next) throw new Error('비밀번호를 바꾸지 않았습니다.');

  run('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', hashPassword(next), user.id);
  const ended = run('DELETE FROM sessions WHERE user_id = ?', user.id).changes;
  console.log(`\n완료: ${user.username}(${user.name}) 비밀번호를 바꿨습니다.${ended ? ` 로그인돼 있던 기기 ${ended}곳은 다시 로그인해야 합니다.` : ''}`);
  console.log('견적 앱에서 새 비밀번호로 로그인하세요.');
  finish(0);
} catch (e) {
  console.log(`\n${e.message}`);
  finish(1);
}
