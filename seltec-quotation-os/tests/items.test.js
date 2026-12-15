import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { client, designProductData, startApp } from './helpers.js';

let app;
let manager;
let staff;

test.before(async () => {
  app = await startApp();
  manager = client(app.base);
  staff = client(app.base);
  await manager.login('manager', 'demo1234!');
  await staff.login('engineer', 'demo1234!');
});
test.after(async () => app.close());

const base = {
  domain: 'PRODUCT', category: 'product', name: '테스트 자동희석기 T-100', specification: '220V · 0.5HP · 처리량 300L/h', spec: 'SET', price: 9800000,
  lead_time: '발주 후 45일 이내', warranty_months: 18,
  spec_details: [{ label: '전원', value: 'AC 220V 단상' }, { label: '치수', value: '600×400×1200 mm' }, { label: '', value: '' }],
};

let created;
test('품목 등록: 규격·단위·표준견적가는 필수, 승인권자가 넣은 가격은 바로 공식 단가', async () => {
  for (const [field, msg] of [['specification', /규격/], ['spec', /단위/], ['price', /표준견적가/]]) {
    const r = await manager.post('/api/items', { ...base, [field]: '' });
    assert.equal(r.status, 400, `${field} 비우면 거부`);
    assert.match(r.data.error, msg);
  }
  assert.equal((await manager.post('/api/items', { ...base, price: 'abc' })).status, 400, '숫자가 아닌 가격 거부');
  assert.equal((await manager.post('/api/items', { ...base, warranty_months: -1 })).status, 400, '잘못된 보증기간 거부');
  assert.equal((await staff.post('/api/items', base)).status, 403, '담당자는 품목 등록 불가');

  const r = await manager.post('/api/items', base);
  assert.equal(r.status, 200);
  created = r.data;
  assert.equal(created.specification, base.specification);
  assert.equal(created.spec, 'SET');
  assert.equal(created.lead_time, '발주 후 45일 이내');
  assert.equal(created.warranty_months, 18);
  assert.deepEqual(JSON.parse(created.spec_details), base.spec_details.slice(0, 2), '빈 사양 줄은 버림');
  assert.equal(created.approved_price, 9800000, '등록과 동시에 공식 단가');
  assert.equal(created.pending_price, null);
  assert.equal(created.prices.length, 1);
  assert.equal(created.prices[0].status, 'approved');
  assert.equal(created.prices[0].decided_by_name, '김영업');
  assert.equal(created.prices[0].decision_note, '등록과 동시에 승인');

  // 설치시운전·운송비는 규격 없이도 등록 가능, 단위·가격은 필수
  const install = await manager.post('/api/items', { domain: 'PRODUCT', category: 'install', name: '설치시운전(T-100)', spec: '식', price: 500000, parent_id: created.id });
  assert.equal(install.status, 200);
  assert.equal(install.data.approved_price, 500000);
});

test('품목 수정: 가격을 바꾸면 새 공식 단가(이전 단가는 이력), 그대로면 이력 추가 없음', async () => {
  const same = await manager.put(`/api/items/${created.id}`, { ...base, price: 9800000 });
  assert.equal(same.status, 200);
  assert.equal(same.data.prices.length, 1, '가격이 같으면 새 이력 없음');

  const up = await manager.put(`/api/items/${created.id}`, { ...base, price: 10500000, specification: '220V · 0.5HP · 처리량 350L/h' });
  assert.equal(up.status, 200);
  assert.equal(up.data.approved_price, 10500000);
  assert.equal(up.data.specification, '220V · 0.5HP · 처리량 350L/h');
  assert.deepEqual(up.data.prices.map((p) => p.status), ['approved', 'superseded']);

  assert.equal((await manager.put(`/api/items/${created.id}`, { ...base, specification: ' ' })).status, 400, '수정 화면에서 규격을 지우면 거부');
});

test('기존 품목: 규격이 없어도 사용 여부 같은 부분 변경은 되고, 수정 화면 저장 때는 규격·가격을 요구', async () => {
  const items = (await manager.get('/api/items?domain=PRODUCT')).data;
  const legacy = items.find((i) => i.code === 'CLEANFIT-FS');
  assert.equal(legacy.specification, null);
  assert.equal(legacy.approved_price, null, '시안 단가는 승인 대기');
  assert.equal((await manager.put(`/api/items/${legacy.id}`, { sort: 7 })).status, 200, '부분 변경 허용');
  const form = { ...legacy, price: '' };
  const r1 = await manager.put(`/api/items/${legacy.id}`, form);
  assert.equal(r1.status, 400);
  assert.match(r1.data.error, /규격/);
  const r2 = await manager.put(`/api/items/${legacy.id}`, { ...form, specification: '데모 규격' });
  assert.equal(r2.status, 400);
  assert.match(r2.data.error, /표준견적가/, '승인된 가격이 없으면 가격 필수');
  const r3 = await manager.put(`/api/items/${legacy.id}`, { ...form, specification: '데모 규격', price: legacy.pending_price });
  assert.equal(r3.status, 200);
  assert.equal(r3.data.approved_price, legacy.pending_price);
  assert.equal(r3.data.pending_price, null, '대기 중이던 가격은 대체됨');
});

test('가격 등록: "바로 공식 단가로 적용"이면 즉시 승인, 끄면 승인 대기', async () => {
  const now = await manager.post(`/api/items/${created.id}/prices`, { price: 11000000, approve: true, note: '단가 조정' });
  assert.equal(now.status, 200);
  assert.equal(now.data.approved_price, 11000000);
  const later = await manager.post(`/api/items/${created.id}/prices`, { price: 12000000, note: '검토 요청' });
  assert.equal(later.data.approved_price, 11000000, '승인 전에는 기존 공식 단가 유지');
  assert.equal(later.data.pending_price, 12000000);
  assert.equal((await staff.post(`/api/items/${created.id}/prices`, { price: 1, approve: true })).status, 403, '담당자는 가격 등록 불가');
});

test('디지털 트윈: 품목 MD 에 규격·단위·납기·보증·상세 사양이 들어감', async () => {
  const { buildTwin } = await import('../server/twin.js');
  const md = buildTwin().get(`품목/제품/${created.code}.md`);
  assert.ok(md.includes('**규격**: 220V · 0.5HP · 처리량 350L/h'));
  assert.ok(md.includes('**단위**: SET'));
  assert.ok(md.includes('**기본 납기**: 발주 후 45일 이내'));
  assert.ok(md.includes('**무상 보증기간**: 18개월'));
  assert.ok(md.includes('| 전원 | AC 220V 단상 |'));
});

test('장비 등록: 보증기간을 넣으면 보증 만료일 자동 계산, 제품 연결 저장', async () => {
  const cust = (await manager.get('/api/customers')).data[0];
  const r = await manager.post(`/api/customers/${cust.id}/equipment`, { item_id: created.id, model: created.name, install_date: '2026-12-01', warranty_months: 18 });
  assert.equal(r.status, 200);
  const eq = (await manager.get(`/api/customers/${cust.id}`)).data.equipment.find((e) => e.item_id === created.id);
  assert.equal(eq.warranty_end, '2028-05-31');
});

test('이전 버전 DB: 새 칸(규격·상세 사양·납기·보증)이 자동으로 추가됨', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sqos-migrate-'));
  try {
    const dbPath = path.join(dir, 'old.db');
    const dbModule = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../server/db.js');
    const script = `
      import { DatabaseSync } from 'node:sqlite';
      const old = new DatabaseSync(${JSON.stringify(dbPath)});
      old.exec("CREATE TABLE price_items (id INTEGER PRIMARY KEY, domain TEXT NOT NULL, category TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, spec TEXT, parent_id INTEGER, region TEXT, equipment_model TEXT, description TEXT, default_notes TEXT, web_url TEXT, sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT, updated_at TEXT, UNIQUE (domain, code))");
      old.exec("INSERT INTO price_items(domain, category, code, name, spec) VALUES ('PRODUCT','product','OLD-1','기존 제품','SET')");
      old.close();
      const { openDb, all } = await import(${JSON.stringify(dbModule)});
      openDb(${JSON.stringify(dbPath)});
      openDb(${JSON.stringify(dbPath)});
      console.log(JSON.stringify({ cols: all('PRAGMA table_info(price_items)').map((c) => c.name), rows: all('SELECT code, name, specification FROM price_items') }));
    `;
    const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', script], { encoding: 'utf8', env: { ...process.env, SELTEC_DATA_DIR: dir } });
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout.trim().split('\n').pop());
    for (const c of ['specification', 'spec_details', 'lead_time', 'warranty_months']) assert.ok(out.cols.includes(c), `${c} 추가`);
    assert.deepEqual(out.rows, [{ code: 'OLD-1', name: '기존 제품', specification: null }], '기존 데이터 보존, 두 번 열어도 오류 없음');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('표준가격을 바꾸면 제품 관리·새 견적에는 새 단가, 이미 만든 견적 금액은 그대로', async () => {
  const items = (await manager.get('/api/items?domain=PRODUCT')).data;
  const smp = items.find((i) => i.code === 'SMP-PLUS');
  const q = await manager.post('/api/quotes', { businessType: 'PRODUCT', data: designProductData(items) });
  assert.equal(q.status, 200, JSON.stringify(q.data));
  const before = q.data.versions[0];
  const oldPrice = before.data.groups[0].unitPrice;

  const r = await manager.post(`/api/items/${smp.id}/prices`, { price: oldPrice + 1000000, approve: true });
  assert.equal(r.status, 200);
  const list = (await manager.get('/api/items?domain=PRODUCT')).data.find((i) => i.id === smp.id);
  assert.equal(list.approved_price, oldPrice + 1000000, '제품 관리·견적 품목 선택에 쓰는 목록에 새 단가');
  assert.equal((await manager.get(`/api/items/${smp.id}`)).data.approved_price, oldPrice + 1000000, '품목 수정 창에 새 단가');

  const after = (await manager.get(`/api/quotes/${q.data.quote.id}`)).data.versions[0];
  assert.equal(after.data.groups[0].unitPrice, oldPrice, '이미 만든 견적의 단가는 그대로');
  assert.equal(after.supply_amount, before.supply_amount, '견적 금액도 그대로');
});

test('잘못 입력한 엄청난 금액(1조 원 이상)은 공식 단가로 저장하지 않음', async () => {
  const r = await manager.post('/api/items', { ...base, name: '큰 금액 시험', price: 1850000021000000 });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /너무 큽니다/);
  const p = await manager.post(`/api/items/${created.id}/prices`, { price: 2e12, approve: true });
  assert.equal(p.status, 400, '가격 등록 화면도 같은 확인');
  assert.equal((await manager.post(`/api/items/${created.id}/prices`, { price: 999999999999, approve: true })).status, 200, '1조 원 미만은 그대로 저장');
});
