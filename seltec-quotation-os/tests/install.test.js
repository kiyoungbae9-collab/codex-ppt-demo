// 설치 화면(/install): Cloudflare Access 뒤에서도 바탕화면·홈 화면에 앱으로 설치되게
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startApp } from './helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
// 브라우저는 manifest 를 기본으로 쿠키 없이 받으므로, Access 로그인 쿠키를 함께 보내야 읽힌다
const MANIFEST_LINK = /<link rel="manifest" href="\/manifest\.webmanifest" crossorigin="use-credentials" \/>/;

test('앱 첫 화면과 설치 화면 모두 manifest 를 로그인 쿠키와 함께 받는다', () => {
  assert.match(read('web/index.html'), MANIFEST_LINK);
  assert.match(read('web/public/install.html'), MANIFEST_LINK);
});

test('짧은 주소 /install 은 설치 화면으로 보낸다', () => {
  assert.match(read('web/index.html'), /location\.pathname[^<]*=== '\/install'\) location\.replace\('\/install\.html'\)/);
});

test('설치 화면: 설치 확인창, 메신저 안 브라우저, 바로 열기', () => {
  const html = read('web/public/install.html');
  assert.match(html, /beforeinstallprompt/);
  assert.match(html, /\.prompt\(\)/);
  assert.match(html, /kakaotalk:\/\/web\/openExternal\?url=/);
  assert.match(html, /href="\/#\/dashboard"/);
});

test('manifest 가 설치 조건(이름·시작 주소·단독 창·192/512 아이콘)을 갖춤', () => {
  const m = JSON.parse(read('web/public/manifest.webmanifest'));
  assert.ok(m.name && m.short_name);
  assert.equal(m.display, 'standalone');
  assert.ok(m.start_url.startsWith('/'));
  for (const size of ['192x192', '512x512']) {
    const icon = m.icons.find((i) => i.sizes === size && (i.purpose || 'any').includes('any'));
    assert.ok(icon, size);
    assert.ok(fs.existsSync(path.join(ROOT, 'web', 'public', icon.src)), icon.src);
  }
});

test('빌드한 설치 화면은 앱 로그인 없이 열린다', { skip: !fs.existsSync(path.join(ROOT, 'web', 'dist', 'install.html')) && 'web/dist 없음' }, async () => {
  const app = await startApp({ demo: false });
  try {
    const r = await fetch(`${app.base}/install.html`);
    assert.equal(r.status, 200);
    assert.match(await r.text(), /SELTEC 견적 앱 설치/);
  } finally {
    await app.close();
  }
});
