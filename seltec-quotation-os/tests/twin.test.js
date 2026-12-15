import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { client, designProductData, startApp } from './helpers.js';

let app;
let admin;
let manager;
let twin;
let twinDir;
const quiet = { log() {}, error() {} };

const read = (rel) => fs.readFileSync(path.join(twinDir, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(twinDir, rel));
const listMd = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith('.md')).map(String);
async function waitFor(fn, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 30));
  }
  return false;
}
const hasGit = spawnSync('git', ['--version']).status === 0;
const gitOut = (dir, ...args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).stdout.trim();

test.before(async () => {
  app = await startApp();
  twin = await import('../server/twin.js');
  twinDir = path.join(app.dir, 'twin');
  admin = client(app.base);
  manager = client(app.base);
  await admin.login('admin', 'seltec1234!');
  await manager.login('manager', 'demo1234!');
  twin.startTwin({ dir: twinDir, delayMs: 50, sweepMs: 3_600_000, pushMinutes: 0, log: quiet });
});
test.after(async () => {
  twin.stopTwin();
  await app.close();
});

let quote;
test('디지털 트윈: 견적·고객사·AS·품목이 MD로 만들어지고 서로 연결됨, 비밀 값은 없음', async () => {
  for (const p of (await admin.get('/api/prices/pending?domain=PRODUCT')).data) await manager.post(`/api/prices/${p.id}/approve`, {});
  const items = (await admin.get('/api/items?domain=PRODUCT')).data;
  const r = await manager.post('/api/quotes', { businessType: 'PRODUCT', data: designProductData(items) });
  assert.equal(r.status, 200);
  quote = r.data.quote;
  await manager.post(`/api/quotes/${quote.id}/comments`, { kind: 'negotiation', body: '고객이 납기 단축 요청' });
  const iss = await manager.post(`/api/quotes/${quote.id}/versions/${r.data.versions[0].id}/issue`, { confirmWarnings: true });
  assert.equal(iss.status, 200);
  const v = iss.data.versions[0];
  await twin.flushTwin();

  const qf = `견적/${quote.quote_no}.md`;
  assert.ok(exists(qf), '견적 파일');
  const md = read(qf);
  assert.match(md, /^---\ntwin: seltec-quotation-os\ntype: "quote"/);
  assert.match(md, /- \*\*상태\*\*: 발행 완료/);
  assert.match(md, /V1\.0 · 최초 견적 · 공식 발행/);
  assert.ok(md.includes(`PDF SHA-256**: ${v.pdf_sha256}`), '발행 PDF 지문');
  assert.ok(md.includes(`**합계 ${v.total_amount.toLocaleString('ko-KR')}원**`), '합계 금액');
  assert.match(md, /SMP-PLUS|절삭유/);
  assert.match(md, /고객이 납기 단축 요청/);
  const custLink = /\*\*고객사\*\*: \[티티에스\]\(\.\.\/(고객사\/[^)]+)\)/.exec(md);
  assert.ok(custLink && exists(decodeURI(custLink[1])), '고객사 링크가 실제 파일을 가리킴');
  assert.ok(read(decodeURI(custLink[1])).includes(`[${quote.quote_no}](../견적/${quote.quote_no}.md)`), '고객사 → 견적 링크');
  assert.ok(read('견적/목록.md').includes(quote.quote_no));
  assert.ok(read('품목/제품/SMP-PLUS.md').includes('18,500,000원'), '승인된 공식 단가');
  assert.ok(listMd(path.join(twinDir, 'AS접수')).length >= 2);
  assert.match(read('README.md'), /\| 1 \|/);

  const everything = listMd(twinDir).map((f) => read(f)).join('\n');
  assert.doesNotMatch(everything, /scrypt\$|password_hash|demo1234|seltec1234/, '비밀번호·해시 없음');
  const token = (await admin.raw('POST', '/api/auth/login', { username: 'manager', password: 'demo1234!' })).headers.get('set-cookie').split(';')[0].split('=')[1];
  await twin.flushTwin();
  assert.ok(!listMd(twinDir).map((f) => read(f)).join('\n').includes(token), '로그인 세션 없음');
});

test('디지털 트윈: 앱에서 저장하면 자동 반영, 바뀐 파일만 쓰고, 옛 파일 정리, 직접 만든 파일은 보존', async () => {
  assert.equal(twin.writeTwin(twinDir).written, 0, '바뀐 것이 없으면 쓰지 않음');
  fs.writeFileSync(path.join(twinDir, '고객사', '내 메모.md'), '# 직접 쓴 메모\n');

  const cust = (await admin.get('/api/customers')).data.find((c) => c.name === '한빛정밀');
  const before = listMd(path.join(twinDir, '고객사')).find((f) => f.includes('한빛정밀'));
  assert.ok(before);
  assert.equal((await admin.put(`/api/customers/${cust.id}`, { name: '한빛정밀(주)' })).status, 200);
  assert.ok(await waitFor(() => listMd(path.join(twinDir, '고객사')).some((f) => f.includes('한빛정밀(주)'))), '저장 후 몇 초 안에 MD 반영');
  assert.ok(!exists(`고객사/${before}`), '이름이 바뀐 옛 파일은 정리');
  assert.ok(exists('고객사/내 메모.md'), '시스템이 만들지 않은 파일은 지우지 않음');
  assert.ok(read('고객사/목록.md').includes('(0002_한빛정밀%28주%29.md)'), '괄호가 든 이름도 링크가 깨지지 않음');
});

test('디지털 트윈: git 저장소면 자동 커밋하고 origin에 올림', { skip: !hasGit && 'git 없음' }, async () => {
  const remote = fs.mkdtempSync(path.join(os.tmpdir(), 'sqos-twin-remote-'));
  try {
    spawnSync('git', ['init', '-q', '--bare', remote]);
    spawnSync('git', ['-C', twinDir, 'init', '-q']);
    spawnSync('git', ['-C', twinDir, 'remote', 'add', 'origin', remote]);
    await twin.flushTwin();
    assert.match(gitOut(twinDir, 'log', '-1', '--format=%an|%s'), /^SELTEC 견적 시스템\|자동 저장 \d{4}-\d\d-\d\d \d\d:\d\d \(\d+개 파일\)$/);
    const files = listMd(twinDir).length;
    assert.ok(gitOut(twinDir, 'log', '-1', '--format=%s').endsWith(`(${files}개 파일)`), '새 폴더 안의 파일도 하나씩 셈');
    assert.equal(gitOut(twinDir, 'status', '--porcelain'), '', '모두 커밋됨');
    assert.equal(await twin.commitTwin(twinDir), false, '바뀐 것이 없으면 커밋하지 않음');

    await manager.post(`/api/quotes/${quote.id}/comments`, { kind: 'customer', body: '설치 일정 확인 요청' });
    assert.ok(await waitFor(() => gitOut(twinDir, 'log', '--oneline').split('\n').length >= 2), '저장하면 새 커밋');
    assert.equal(await twin.pushTwin(twinDir), true);
    assert.equal(gitOut(remote, 'log', '-1', '--format=%s'), gitOut(twinDir, 'log', '-1', '--format=%s'), 'origin 에 올라감');
    assert.ok(gitOut(remote, 'show', `HEAD:견적/${quote.quote_no}.md`).includes('설치 일정 확인 요청'));
  } finally {
    fs.rmSync(remote, { recursive: true, force: true });
  }
});
