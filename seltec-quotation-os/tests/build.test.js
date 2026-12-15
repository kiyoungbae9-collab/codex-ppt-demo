import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildIdFromHtml } from '../shared/build.js';
import { webBuild } from '../server/webbuild.js';
import { startApp } from './helpers.js';

const viteHtml = (js, css) => `<!doctype html><html><head>
  <link rel="icon" href="/favicon.svg" /><link rel="manifest" href="/manifest.webmanifest" />
  <script type="module" crossorigin src="/assets/${js}"></script>
  <link rel="modulepreload" crossorigin href="/assets/vendor-AAA.js">
  <link rel="stylesheet" crossorigin href="/assets/${css}">
</head><body><div id="root"></div></body></html>`;

test('새 버전 알림: 서버 index.html 과 열린 화면(브라우저가 다시 쓴 태그)의 빌드 표시가 같음', () => {
  const server = buildIdFromHtml(viteHtml('index-A1.js', 'index-B1.css'));
  assert.equal(server, '/assets/index-A1.js,/assets/index-B1.css', '아이콘·manifest·미리 불러오기는 빼고 스크립트·스타일만');
  // 브라우저 DOM 의 outerHTML: 속성 순서·crossorigin="" 표기가 달라도 같은 값
  const dom = '<link href="/assets/index-B1.css" crossorigin="" rel="stylesheet"><script src="/assets/index-A1.js" type="module" crossorigin=""></script><script src="https://example.com/x.js"></script>';
  assert.equal(buildIdFromHtml(dom), server);
  assert.notEqual(buildIdFromHtml(viteHtml('index-A1.js', 'index-B2.css')), server, '스타일만 바뀌어도 새 버전');
  assert.equal(buildIdFromHtml('<script src="/src/main.jsx"></script>'), '', '개발 모드는 비교하지 않음');
});

test('새 버전 알림: 서버는 index.html 이 바뀌면 새 빌드 표시를 돌려줌', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sqos-build-'));
  try {
    const f = path.join(dir, 'index.html');
    fs.writeFileSync(f, viteHtml('index-A1.js', 'index-B1.css'));
    const first = webBuild(f);
    assert.equal(first, '/assets/index-A1.js,/assets/index-B1.css');
    fs.writeFileSync(f, viteHtml('index-A2.js', 'index-B1.css'));
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(f, later, later);
    assert.equal(webBuild(f), '/assets/index-A2.js,/assets/index-B1.css', '다시 빌드하면 바로 반영');
    assert.equal(webBuild(path.join(dir, 'none.html')), '', '빌드 전에는 빈 값');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('새 버전 알림: /api/health 는 로그인 없이 빌드 표시를 주고 저장(캐시)하지 않음', async () => {
  const app = await startApp();
  try {
    const r = await fetch(`${app.base}/api/health`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const j = await r.json();
    assert.equal(j.ok, true);
    assert.equal(j.build, webBuild(), '지금 web/dist 의 빌드');
  } finally {
    await app.close();
  }
});
