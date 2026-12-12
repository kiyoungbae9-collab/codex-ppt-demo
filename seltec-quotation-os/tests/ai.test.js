// AI 지원: 키가 없으면 규칙 기반만, 키가 있으면 Claude API(가짜 fetch 로 대체) + 규칙 기반.
// 실제 api.anthropic.com 호출은 이 테스트 환경에서 불가하므로 요청 형식과 응답 처리만 검증한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { client, designProductData, startApp } from './helpers.js';

delete process.env.ANTHROPIC_API_KEY;
const DUMMY_KEY = 'sk-ant-test-0000000000000000';

let app;
let admin;
let setAnthropicFetch;
let calls = [];
let reply; // (body) => Response

const message = (obj, extra = {}) => new Response(JSON.stringify({
  id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5',
  content: [{ type: 'text', text: JSON.stringify(obj) }], stop_reason: 'end_turn', stop_sequence: null,
  usage: { input_tokens: 1200, output_tokens: 300 }, ...extra,
}), { status: 200, headers: { 'content-type': 'application/json', 'request-id': 'req_test' } });

test.before(async () => {
  app = await startApp();
  ({ setAnthropicFetch } = await import('../server/ai/claude.js'));
  setAnthropicFetch(async (url, init) => {
    calls.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) });
    return reply(calls.at(-1).body);
  });
  admin = client(app.base);
  await admin.login('admin', 'seltec1234!');
  for (const p of (await admin.get('/api/prices/pending?domain=PRODUCT')).data) await admin.post(`/api/prices/${p.id}/approve`, {});
});
test.after(async () => {
  setAnthropicFetch(undefined);
  await app.close();
});

function productData(items) {
  const d = designProductData(items);
  d.groups[1].children = []; // CLEANFIT-FS 설치시운전 누락
  return d;
}

test('API 키 없음: 규칙 기반 제안만 제공, Claude 호출 안 함', async () => {
  calls = [];
  const items = (await admin.get('/api/items?domain=PRODUCT')).data;
  const r = await admin.post('/api/ai/recommend', { businessType: 'PRODUCT', data: productData(items) });
  assert.equal(r.status, 200);
  assert.equal(r.data.provider, 'rules');
  assert.equal(r.data.claudeConfigured, false);
  assert.equal(r.data.ai, null);
  assert.equal(calls.length, 0);
  const install = r.data.rules.recommendations.find((x) => x.name.includes('설치시운전') && x.parentName === 'CLEANFIT-FS');
  assert.ok(install, '누락된 설치시운전 추천');
  assert.equal(install.unitPrice, 800000, '승인된 표준가 사용');

  const rv = await admin.post('/api/ai/review', { businessType: 'PRODUCT', data: productData(items) });
  assert.ok(rv.data.rules.items.some((i) => i.message.includes('CLEANFIT-FS') && i.message.includes('설치시운전')));
});

test('지원하지 않는 기능은 400', async () => {
  assert.equal((await admin.post('/api/ai/history', { businessType: 'PRODUCT', data: {} })).status, 400);
  assert.equal((await admin.post('/api/ai/unknown', { businessType: 'PRODUCT', data: {} })).status, 400);
});

test('API 키 저장: 암호화 저장, 응답에는 존재 여부만', async () => {
  const r = await admin.put('/api/settings/ai', { enabled: true, model: 'claude-opus-5-5', effort: 'medium', apiKey: DUMMY_KEY });
  assert.equal(r.status, 200);
  const s = (await admin.get('/api/settings')).data.ai;
  assert.equal(s.hasKey, true);
  assert.equal(JSON.stringify(s).includes(DUMMY_KEY), false);
  const { getDb } = await import('../server/db.js');
  const row = getDb().prepare("SELECT value FROM settings WHERE key = 'anthropic_api_key'").get();
  assert.equal(row.value.includes(DUMMY_KEY), false, '평문 저장 금지');
});

test('Claude 제안: 요청 형식(모델·구조화 출력·폴백) 및 카탈로그 코드 → 품목 매핑', async () => {
  calls = [];
  reply = () => message({
    recommendations: [
      { itemCode: 'CFS-INSTALL', parentProduct: 'CLEANFIT-FS', qty: 1, reason: '설치시운전 누락' },
      { itemCode: 'NOT-IN-CATALOG', parentProduct: 'SMP-PLUS', qty: 1, reason: '존재하지 않는 코드' },
    ],
    notes: ['배관 거리 확인 필요'],
  });
  const items = (await admin.get('/api/items?domain=PRODUCT')).data;
  const r = await admin.post('/api/ai/recommend', { businessType: 'PRODUCT', data: productData(items) });
  assert.equal(r.status, 200);
  assert.equal(r.data.provider, 'claude+rules');
  assert.equal(r.data.aiError, null);
  assert.equal(calls.length, 1);
  const c = calls[0];
  assert.match(c.url, /\/v1\/messages/);
  assert.ok(c.headers.get('x-api-key') === DUMMY_KEY || c.headers.get('authorization') === `Bearer ${DUMMY_KEY}`, '저장된 키로 인증');
  assert.match(c.headers.get('anthropic-beta') || '', /server-side-fallback-2026-07-01/);
  assert.equal(c.body.model, 'claude-opus-5-5');
  assert.equal(c.body.fallbacks, 'default');
  assert.equal(c.body.output_config.effort, 'medium');
  assert.equal(c.body.output_config.format.type, 'json_schema');
  assert.equal(c.body.thinking, undefined);
  assert.equal(c.body.temperature, undefined);
  assert.ok(c.body.messages[0].content.includes('CFS-INSTALL'), '카탈로그 전달');

  assert.equal(r.data.ai.recommendations.length, 1, '카탈로그에 없는 코드는 제외');
  const rec = r.data.ai.recommendations[0];
  assert.equal(rec.itemId, items.find((i) => i.code === 'CFS-INSTALL').id);
  assert.equal(rec.unitPrice, 800000, '가격은 AI가 아닌 승인 표준가');
  assert.equal(rec.parentName, 'CLEANFIT-FS');
  assert.deepEqual(r.data.ai.notes, ['배관 거리 확인 필요']);

  // 담당자 적용 기록
  const a = await admin.post(`/api/ai/logs/${r.data.logId}/accept`, {});
  assert.equal(a.data.ok, true);
  const { getDb } = await import('../server/db.js');
  const log = getDb().prepare('SELECT * FROM ai_logs WHERE id = ?').get(r.data.logId);
  assert.equal(log.accepted, 1);
  assert.equal(log.provider, 'claude+rules');
});

test('AS 점검 추천: 부품 코드 → AS 비용 항목으로 변환', async () => {
  reply = () => message({ checklist: ['플로트 고착 여부', '급수 압력'], parts: [{ itemCode: 'PART-VALVE-S', qty: 2, reason: '반복 불량' }], notes: [] });
  const r = await admin.post('/api/ai/inspection', {
    businessType: 'SERVICE',
    data: { equipment: { model: 'SMP-PLUS' }, tech: { symptom: '탱크 수위 과다' }, costs: [] },
  });
  assert.equal(r.data.provider, 'claude+rules');
  assert.deepEqual(r.data.ai.checklist, ['플로트 고착 여부', '급수 압력']);
  const p = r.data.ai.parts[0];
  assert.equal(p.category, 'parts');
  assert.equal(p.qty, 2);
  assert.equal(p.unitPrice, 0, 'AS 표준가 미승인 → 0원(담당자 입력 필요)');
});

test('API 오류(401): 원인 안내 + 규칙 기반 결과는 계속 제공', async () => {
  reply = () => new Response(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }), { status: 401, headers: { 'content-type': 'application/json' } });
  const items = (await admin.get('/api/items?domain=PRODUCT')).data;
  const r = await admin.post('/api/ai/review', { businessType: 'PRODUCT', data: productData(items) });
  assert.equal(r.status, 200);
  assert.equal(r.data.provider, 'rules');
  assert.match(r.data.aiError, /API 키가 올바르지 않습니다/);
  assert.ok(r.data.rules.items.length > 0);
});

test('거절(refusal)·길이 초과 응답 처리', async () => {
  const items = (await admin.get('/api/items?domain=PRODUCT')).data;
  reply = () => message({}, { content: [], stop_reason: 'refusal' });
  let r = await admin.post('/api/ai/draft', { businessType: 'PRODUCT', data: productData(items) });
  assert.match(r.data.aiError, /거절/);
  assert.ok(r.data.rules.paragraphs.length >= 2, '규칙 기반 초안은 제공');
  reply = () => message({}, { content: [{ type: 'text', text: '{"subj' }], stop_reason: 'max_tokens' });
  r = await admin.post('/api/ai/draft', { businessType: 'PRODUCT', data: productData(items) });
  assert.match(r.data.aiError, /너무 길어/);
});

test('AI 비활성화 시 키가 있어도 호출하지 않음', async () => {
  calls = [];
  await admin.put('/api/settings/ai', { enabled: false, model: 'claude-opus-5-5', effort: 'medium' });
  const items = (await admin.get('/api/items?domain=PRODUCT')).data;
  const r = await admin.post('/api/ai/review', { businessType: 'PRODUCT', data: productData(items) });
  assert.equal(r.data.provider, 'rules');
  assert.equal(calls.length, 0);
  assert.equal((await admin.get('/api/settings')).data.ai.hasKey, true, '키는 유지');
});
