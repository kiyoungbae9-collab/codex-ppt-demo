// 테스트용: 임시 데이터 폴더로 서버를 같은 프로세스에서 띄우고 쿠키 세션 클라이언트를 제공
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export async function startApp({ demo = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sqos-test-'));
  process.env.SELTEC_DATA_DIR = dir;
  process.env.TZ = 'Asia/Seoul';
  const { openDb, closeDb } = await import('../server/db.js');
  const { seedBase, seedDemo } = await import('../server/seed.js');
  const { createApp } = await import('../server/app.js');
  const { closePdfBrowser } = await import('../server/pdf.js');
  openDb();
  seedBase();
  if (demo) seedDemo();
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    dir,
    base,
    async close() {
      await new Promise((r) => server.close(r));
      await closePdfBrowser();
      closeDb();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export function client(base) {
  let cookie = '';
  const req = async (method, url, body, extraHeaders = {}) => {
    const headers = { ...extraHeaders };
    if (cookie) headers.cookie = cookie;
    let payload;
    if (body instanceof FormData || typeof body === 'string') payload = body;
    else if (body !== undefined) {
      headers['content-type'] ??= 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(base + url, { method, headers, body: payload });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  };
  return {
    get: (u) => req('GET', u),
    post: (u, b = {}) => req('POST', u, b),
    put: (u, b = {}) => req('PUT', u, b),
    del: (u) => req('DELETE', u),
    raw: req,
    async login(username, password) {
      const r = await req('POST', '/api/auth/login', { username, password });
      if (r.status !== 200) throw new Error(`login failed ${r.status} ${JSON.stringify(r.data)}`);
      return r.data;
    },
  };
}

/** 시안(디자인) 기준 제품 견적 데이터 */
export function designProductData(items, overrides = {}) {
  const by = (code) => items.find((i) => i.code === code);
  const line = (code, qty, extra = {}) => {
    const it = by(code);
    const approved = it.approved_price != null;
    return { id: `${code}-${Math.random().toString(36).slice(2, 6)}`, itemId: it.id, name: it.name, spec: it.spec, qty, unitPrice: approved ? it.approved_price : it.pending_price ?? 0, priceSource: approved ? 'approved' : it.pending_price != null ? 'pending' : 'missing', note: '', ...extra };
  };
  return {
    header: {
      customerName: '티티에스', contactName: '홍길동', contactEmail: 'buyer@example.com', projectName: '가공라인 절삭유 자동희석 설비 도입',
      quoteDate: '2026-12-11', validity: '발행일로부터 1개월', delivery: '발주서 계약후 60일 이내', paymentTerms: '발주서 계약금 50%, 설치완료후 2주 이내 잔금',
      ownerName: '관리부', ownerEmail: 'seltec@daum.net',
    },
    groups: [
      { ...line('SMP-PLUS', 1), note: '절삭유 자동희석 공급장치', children: [line('SMP-VALVE-S', 7, { kind: 'option' }), line('SMP-INSTALL', 1, { kind: 'install' })] },
      { ...line('CLEANFIT-FS', 1), children: [line('CFS-INSTALL', 1, { kind: 'install' })] },
    ],
    notes: ['배관공사비 별도(필요시 추후 견적)', '기본 전압 - 220V'],
    ...overrides,
  };
}
