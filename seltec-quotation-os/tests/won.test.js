// 수주 확정: 수주일(계약일)·수주 금액 기록, 날짜 제한, 수주 정보 수정
import { after, before, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { client, designProductData, startApp } from './helpers.js';
import { todayIso } from '../shared/calc.js';

let app, staff, manager;
const day = (offset) => todayIso(new Date(Date.now() + offset * 86400000));

before(async () => {
  app = await startApp();
  staff = client(app.base);
  manager = client(app.base);
  await staff.login('engineer', 'demo1234!');
  await manager.login('manager', 'demo1234!');
});
after(() => app.close());

async function issuedQuote() {
  const items = (await manager.get('/api/items?domain=PRODUCT')).data;
  const r = await manager.post('/api/quotes', { businessType: 'PRODUCT', data: designProductData(items) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const iss = await manager.post(`/api/quotes/${r.data.quote.id}/versions/${r.data.versions[0].id}/issue`, { confirmWarnings: true });
  assert.equal(iss.status, 200, JSON.stringify(iss.data));
  return iss.data;
}

test('수주 확정: 수주일을 비우면 오늘, 금액을 비우면 발행 공급가액, 이력에 수주일·금액', async () => {
  const b = await issuedQuote();
  const id = b.quote.id;
  assert.equal((await staff.post(`/api/quotes/${id}/status`, { status: 'won' })).status, 403, '담당자는 수주 처리 불가');
  const r = await manager.post(`/api/quotes/${id}/status`, { status: 'won', note: '계약 체결' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.quote.status, 'won');
  assert.equal(r.data.quote.won_at, todayIso());
  assert.equal(r.data.quote.won_amount, b.versions[0].supply_amount);
  assert.match(r.data.events[0].detail, new RegExp(`수주일 ${todayIso()}`));
});

test('수주일 제한: 오늘보다 뒤·처음 발행한 날보다 앞·없는 날짜는 거부, 상태는 그대로', async () => {
  const b = await issuedQuote();
  const id = b.quote.id;
  const future = await manager.post(`/api/quotes/${id}/status`, { status: 'won', wonDate: day(1) });
  assert.equal(future.status, 400);
  assert.match(future.data.error, /오늘.*뒤로 정할 수 없습니다/);
  const early = await manager.post(`/api/quotes/${id}/status`, { status: 'won', wonDate: day(-1) });
  assert.equal(early.status, 400);
  assert.match(early.data.error, /처음 발행한 날/);
  for (const bad of ['2026-02-30', '2026/12/01', 'abc']) {
    assert.equal((await manager.post(`/api/quotes/${id}/status`, { status: 'won', wonDate: bad })).status, 400, bad);
  }
  assert.equal((await manager.post(`/api/quotes/${id}/status`, { status: 'won', wonAmount: -1 })).status, 400, '음수 금액');
  assert.equal((await manager.post(`/api/quotes/${id}/status`, { status: 'won', wonAmount: 1e12 })).status, 400, '1조 원 이상');
  assert.equal((await manager.get(`/api/quotes/${id}`)).data.quote.status, 'issued', '거부되면 상태 그대로');
});

test('늦게 입력해도 실제 계약일로 기록 → 대시보드는 수주일 기준으로 집계', async () => {
  const b = await issuedQuote();
  const id = b.quote.id;
  const { changeStatus } = await import('../server/quotes.js');
  const { one } = await import('../server/db.js');
  const userId = one("SELECT id FROM users WHERE username = 'manager'").id;
  // 10일 뒤에 입력하는 상황: 계약은 5일 뒤(발행일 이후)에 했다
  const contract = day(5);
  mock.timers.enable({ apis: ['Date'], now: Date.now() + 10 * 86400000 });
  try {
    const q = changeStatus(id, { status: 'won', wonDate: contract, wonAmount: 30000000 }, userId);
    assert.equal(q.quote.won_at, contract);
  } finally {
    mock.timers.reset();
  }
  const inside = (await manager.get(`/api/dashboard?from=${contract}&to=${contract}`)).data.product;
  assert.equal(inside.wonCount, 1);
  assert.equal(inside.wonAmount, 30000000);
  const outside = (await manager.get(`/api/dashboard?from=${day(6)}&to=${day(10)}`)).data.product;
  assert.equal(outside.wonCount, 0, '입력한 날이 아니라 수주일로 집계');
});

test('수주 정보 수정: 수주일·금액·메모를 고치면 전후 값이 이력에, 그대로면 이력 추가 없음', async () => {
  const b = await issuedQuote();
  const id = b.quote.id;
  await manager.post(`/api/quotes/${id}/status`, { status: 'won', wonAmount: 20000000, note: '1차 계약' });
  const edit = await manager.post(`/api/quotes/${id}/status`, { status: 'won', wonAmount: 19500000, wonDate: todayIso(), note: '최종 계약' });
  assert.equal(edit.status, 200, JSON.stringify(edit.data));
  assert.equal(edit.data.quote.status, 'won');
  assert.equal(edit.data.quote.won_amount, 19500000);
  assert.equal(edit.data.quote.closed_note, '최종 계약');
  assert.equal(edit.data.events[0].event, '수주 정보 수정');
  assert.match(edit.data.events[0].detail, /수주 금액 20,000,000 → 19,500,000원/);
  assert.match(edit.data.events[0].detail, /메모 수정/);
  const events = edit.data.events.length;
  const same = await manager.post(`/api/quotes/${id}/status`, { status: 'won', wonAmount: 19500000, wonDate: todayIso(), note: '최종 계약' });
  assert.equal(same.data.events.length, events, '바뀐 것이 없으면 이력 추가 없음');
  assert.equal((await staff.post(`/api/quotes/${id}/status`, { status: 'won', wonAmount: 1 })).status, 403, '담당자는 수정 불가');
  const back = await manager.post(`/api/quotes/${id}/status`, { status: 'negotiating' });
  assert.equal(back.data.quote.won_at, null, '협상 중으로 되돌리면 수주일·금액 지움');
  assert.equal(back.data.quote.won_amount, null);
});
