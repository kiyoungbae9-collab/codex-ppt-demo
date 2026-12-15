import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { client, startApp } from './helpers.js';
import { buildTwin } from '../server/twin.js';

let app;
let manager;
let staff;
let smp;
let cfs;
let asPart;

test.before(async () => {
  app = await startApp();
  manager = client(app.base);
  staff = client(app.base);
  await manager.login('manager', 'demo1234!');
  await staff.login('engineer', 'demo1234!');
  const items = (await manager.get('/api/items?domain=PRODUCT')).data;
  smp = items.find((i) => i.code === 'SMP-PLUS');
  cfs = items.find((i) => i.code === 'CLEANFIT-FS');
  asPart = (await manager.get('/api/items?domain=SERVICE')).data.find((i) => i.code === 'PART-VALVE-S');
});
test.after(async () => app.close());

const valve = {
  domain: 'PRODUCT', category: 'option', name: '자동 급수 밸브', specification: '25A · DC24V', spec: 'EA', price: 120000,
  group_name: '  밸브 ', spec_details: [{ label: '구경', value: '25A' }, { label: '전원', value: 'DC24V' }],
};

let opt;
test('옵션 하나를 여러 제품에 연결: 제품별 목록·제품 상세에 함께 나옴', async () => {
  const r = await manager.post('/api/items', { ...valve, product_ids: [cfs.id, smp.id, smp.id] });
  assert.equal(r.status, 200, r.data?.error);
  opt = r.data;
  assert.deepEqual([...opt.product_ids].sort(), [smp.id, cfs.id].sort(), '중복은 한 번만');
  assert.equal(opt.product_names, 'SMP-PLUS, CLEANFIT-FS', '제품 정렬 순서');
  assert.equal(opt.group_name, '밸브', '세부 분류 앞뒤 공백 제거');
  assert.deepEqual(JSON.parse(opt.spec_details), valve.spec_details, '옵션도 상세 사양 표');
  assert.equal(opt.approved_price, 120000, '등록과 동시에 공식 단가');

  for (const p of [smp, cfs]) {
    const list = (await manager.get(`/api/items?domain=PRODUCT&productId=${p.id}`)).data;
    assert.ok(list.some((i) => i.id === opt.id), `${p.name} 연결 목록에 나옴`);
    assert.ok((await manager.get(`/api/items/${p.id}`)).data.children.some((i) => i.id === opt.id), `${p.name} 상세의 연결 품목`);
  }
  assert.ok((await manager.get('/api/items?domain=PRODUCT&q=밸브')).data.some((i) => i.id === opt.id), '세부 분류로 검색');

  // 기존 품목: 설치시운전은 원래 제품에 연결된 채로 옮겨져 있음 (데모 데이터)
  const install = (await manager.get(`/api/items/${smp.id}`)).data.children.find((i) => i.code === 'SMP-INSTALL');
  assert.deepEqual(install.product_ids, [smp.id]);
});

test('연결 바꾸기: 일부 수정은 연결 유지, 비우면 모든 제품 공통', async () => {
  const keep = await manager.put(`/api/items/${opt.id}`, { sort: 5 });
  assert.equal(keep.status, 200);
  assert.equal(keep.data.product_ids.length, 2, '적용 제품을 보내지 않으면 그대로');

  const one = await manager.put(`/api/items/${opt.id}`, { product_ids: [smp.id] });
  assert.deepEqual(one.data.product_ids, [smp.id]);
  assert.ok(!(await manager.get(`/api/items?domain=PRODUCT&productId=${cfs.id}`)).data.some((i) => i.id === opt.id), '빠진 제품 목록에서 사라짐');

  const common = await manager.put(`/api/items/${opt.id}`, { product_ids: [], group_name: '' });
  assert.deepEqual(common.data.product_ids, [], '비우면 공통');
  assert.equal(common.data.product_names, '');
  assert.equal(common.data.group_name, null, '세부 분류 비우기');

  // 이전 방식(parent_id)으로 보내도 연결로 저장
  const legacy = await manager.put(`/api/items/${opt.id}`, { parent_id: cfs.id });
  assert.deepEqual(legacy.data.product_ids, [cfs.id]);
});

test('입력 확인: 잘못된 적용 제품 거부, 옵션은 규격·단위·가격 필수, 담당자는 등록 불가', async () => {
  for (const bad of [[asPart.id], [opt.id], [999999], 'x']) {
    const r = await manager.post('/api/items', { ...valve, name: '잘못된 연결', product_ids: bad });
    assert.equal(r.status, 400, `거부: ${JSON.stringify(bad)}`);
  }
  for (const [field, msg] of [['specification', /규격/], ['spec', /단위/], ['price', /표준견적가/]]) {
    const r = await manager.post('/api/items', { ...valve, category: 'part', name: '부속품 필수 확인', [field]: '' });
    assert.equal(r.status, 400, `${field} 비우면 거부`);
    assert.match(r.data.error, msg);
  }
  assert.equal((await staff.post('/api/items', valve)).status, 403);
  assert.equal((await manager.post('/api/items', { domain: 'PRODUCT', category: 'freight', name: '지방 운송비', spec: '식', price: 300000, product_ids: [smp.id] })).status, 200, '운송비는 규격 없이 등록');

  // 옵션을 제품으로 바꾸면 연결은 지워짐
  const p = await manager.post('/api/items', { ...valve, name: '분류 변경 시험', product_ids: [smp.id] });
  const changed = await manager.put(`/api/items/${p.data.id}`, { category: 'product' });
  assert.equal(changed.status, 200);
  assert.deepEqual(changed.data.product_ids, []);
});

test('디지털 트윈: 옵션 MD 에 세부 분류·적용 제품 링크, 제품 MD 에 연결된 옵션·부속품', async () => {
  await manager.put(`/api/items/${opt.id}`, { product_ids: [smp.id, cfs.id], group_name: '밸브' });
  const files = buildTwin();
  const optMd = files.get(`품목/제품/${opt.code}.md`);
  assert.match(optMd, /- \*\*세부 분류\*\*: 밸브\n/);
  assert.match(optMd, /- \*\*적용 제품\*\*: \[SMP-PLUS\]\(SMP-PLUS\.md\), \[CLEANFIT-FS\]\(CLEANFIT-FS\.md\)\n/);
  const smpMd = files.get('품목/제품/SMP-PLUS.md');
  assert.match(smpMd, /## 연결된 옵션·부속품/);
  assert.ok(smpMd.includes(`[자동 급수 밸브](${opt.code}.md)`));
  assert.match(files.get('품목/제품/FREIGHT.md'), /- \*\*적용 제품\*\*: 모든 제품 공통\n/);
});

test('이전 버전 DB: 상위 제품(parent_id)이 연결표로 옮겨지고 두 번 열어도 그대로', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sqos-links-'));
  try {
    const dbPath = path.join(dir, 'old.db');
    const dbModule = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../server/db.js');
    const script = `
      import { DatabaseSync } from 'node:sqlite';
      const old = new DatabaseSync(${JSON.stringify(dbPath)});
      old.exec("CREATE TABLE price_items (id INTEGER PRIMARY KEY, domain TEXT NOT NULL, category TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, spec TEXT, parent_id INTEGER, region TEXT, equipment_model TEXT, description TEXT, default_notes TEXT, web_url TEXT, sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT, updated_at TEXT, UNIQUE (domain, code))");
      old.exec("INSERT INTO price_items(id, domain, category, code, name, spec) VALUES (1,'PRODUCT','product','P-1','제품','SET')");
      old.exec("INSERT INTO price_items(id, domain, category, code, name, spec, parent_id) VALUES (2,'PRODUCT','option','O-1','옵션','EA',1)");
      old.exec("INSERT INTO price_items(id, domain, category, code, name, spec) VALUES (3,'PRODUCT','freight','F-1','운송비','식')");
      old.close();
      const { openDb, all } = await import(${JSON.stringify(dbModule)});
      openDb(${JSON.stringify(dbPath)});
      openDb(${JSON.stringify(dbPath)});
      console.log(JSON.stringify({
        cols: all('PRAGMA table_info(price_items)').map((c) => c.name),
        links: all('SELECT item_id, product_id FROM item_products ORDER BY item_id'),
        parents: all('SELECT id FROM price_items WHERE parent_id IS NOT NULL'),
        rows: all('SELECT code FROM price_items ORDER BY id').map((r) => r.code),
      }));
    `;
    const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', script], { encoding: 'utf8', env: { ...process.env, SELTEC_DATA_DIR: dir } });
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout.trim().split('\n').pop());
    assert.ok(out.cols.includes('group_name'), '세부 분류 칸 추가');
    assert.deepEqual(out.links, [{ item_id: 2, product_id: 1 }], '옵션 → 제품 연결로 옮김, 운송비는 공통');
    assert.deepEqual(out.parents, [], '이전 칸은 비움');
    assert.deepEqual(out.rows, ['P-1', 'O-1', 'F-1'], '기존 품목 보존');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
