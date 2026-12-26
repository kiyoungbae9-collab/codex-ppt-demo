// 운영을 다른 컴퓨터로 옮긴 옛 사본(data/MOVED.txt): 서버·관리 도구·Mac 스크립트가 켜지지 않는다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOTICE = '시험용 안내: 견적 앱은 새 서버로 옮겼습니다.';
const hasZsh = spawnSync('zsh', ['--version']).status === 0;

function movedDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sqos-moved-'));
  fs.writeFileSync(path.join(dir, 'MOVED.txt'), `${NOTICE}\n`);
  return dir;
}

function node(args, dir) {
  return spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', ...args], {
    cwd: ROOT,
    input: 'admin\n',
    encoding: 'utf8',
    timeout: 20000,
    env: { ...process.env, SELTEC_DATA_DIR: dir, SELTEC_TWIN: '0', PORT: '0', HOST: '127.0.0.1' },
  });
}

test('MOVED.txt 가 있으면 서버가 켜지지 않고 DB 도 만들지 않는다', () => {
  const dir = movedDir();
  try {
    const r = node(['server/index.js'], dir);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /시험용 안내/);
    assert.match(r.stderr, /MOVED\.txt 파일이 있어/);
    assert.deepEqual(fs.readdirSync(dir), ['MOVED.txt']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('비밀번호 재설정·트윈 도구도 옛 사본에서는 멈춘다', () => {
  const dir = movedDir();
  try {
    for (const script of ['scripts/reset-password.js', 'scripts/twin.js']) {
      const r = node([script], dir);
      assert.equal(r.status, 1, script);
      assert.match(r.stdout, /시험용 안내/, script);
    }
    assert.deepEqual(fs.readdirSync(dir), ['MOVED.txt']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('openDb 도 거부하고, MOVED.txt 를 지우면 다시 열린다', async () => {
  const dir = movedDir();
  process.env.SELTEC_DATA_DIR = dir;
  const { openDb, closeDb } = await import('../server/db.js');
  try {
    assert.throws(() => openDb(), (e) => e.code === 'SELTEC_MOVED' && /시험용 안내/.test(e.message));
    assert.equal(fs.existsSync(path.join(dir, 'quotation.db')), false);
    fs.rmSync(path.join(dir, 'MOVED.txt'));
    openDb();
    closeDb();
    assert.equal(fs.existsSync(path.join(dir, 'quotation.db')), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Mac 스크립트: 옛 사본에서는 켜기·다시 시작·아이콘 만들기·터널 연결을 하지 않는다', { skip: !hasZsh && 'zsh 없음' }, () => {
  // 실제 프로그램 폴더·홈 폴더를 건드리지 않도록 임시 폴더에 복사해서 돌린다
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'sqos-moved-app-'));
  try {
    fs.cpSync(path.join(ROOT, 'scripts', 'mac'), path.join(app, 'scripts', 'mac'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'SELTEC 견적 시작.command'), path.join(app, 'SELTEC 견적 시작.command'));
    fs.mkdirSync(path.join(app, 'data'));
    fs.mkdirSync(path.join(app, 'home'));
    fs.writeFileSync(path.join(app, 'data', 'MOVED.txt'), `${NOTICE}\n`);
    const env = { ...process.env, HOME: path.join(app, 'home'), PATH: '/usr/bin:/bin' };
    const runs = [
      ['scripts/mac/seltec-service.sh', 'install'],
      ['scripts/mac/seltec-service.sh', 'restart'],
      ['scripts/mac/seltec-service.sh', 'desktop-app'],
      ['scripts/mac/seltec-tunnel.sh', 'setup', 'quote.example.com'],
      ['scripts/mac/seltec-tunnel.sh', 'restart'],
      ['SELTEC 견적 시작.command'],
    ];
    for (const args of runs) {
      const r = spawnSync('zsh', [path.join(app, args[0]), ...args.slice(1)], { cwd: app, env, encoding: 'utf8', input: '' });
      assert.equal(r.status, 1, args.join(' '));
      assert.match(r.stdout, /시험용 안내/, args.join(' '));
      assert.match(r.stdout, /MOVED\.txt 파일이 있어/, args.join(' '));
    }
    assert.deepEqual(fs.readdirSync(path.join(app, 'home')), []);
    assert.deepEqual(fs.readdirSync(path.join(app, 'data')), ['MOVED.txt']);
  } finally {
    fs.rmSync(app, { recursive: true, force: true });
  }
});
