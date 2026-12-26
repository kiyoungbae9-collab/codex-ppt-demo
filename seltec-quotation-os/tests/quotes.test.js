import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { client, designProductData, startApp } from './helpers.js';

// 발행 PDF 에 로고 이미지가 실제로 들어갔는지 (PDF 이미지 객체 존재)
const hasEmbeddedImage = (buf) => /\/Subtype\s*\/Image/.test(buf.toString('latin1'));
const pdfPages = (buf) => (buf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g) || []).length;

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date()).replace(/-/g, '');

let app;
let admin;
let staff;
let manager;

test.before(async () => {
  app = await startApp();
  admin = client(app.base);
  staff = client(app.base);
  manager = client(app.base);
  const me = await admin.login('admin', 'seltec1234!');
  assert.equal(me.user.mustChangePassword, true, '초기 관리자 비밀번호 변경 요구');
  await staff.login('engineer', 'demo1234!');
  await manager.login('manager', 'demo1234!');
});
test.after(async () => app.close());

test('인증: 로그인 없이 API 접근 불가, 잘못된 비밀번호 거부', async () => {
  const anon = client(app.base);
  assert.equal((await anon.get('/api/quotes')).status, 401);
  assert.equal((await anon.post('/api/auth/login', { username: 'admin', password: 'wrong' })).status, 401);
});

test('표준가격: 초기 시안 단가는 승인 대기, 담당자는 승인 불가, 승인권자 승인 후 공식 단가', async () => {
  const items = (await admin.get('/api/items?domain=PRODUCT')).data;
  const smp = items.find((i) => i.code === 'SMP-PLUS');
  assert.equal(smp.approved_price, null, '시안 단가가 공식 단가로 확정되면 안 됨');
  assert.equal(smp.pending_price, 18500000);
  const svc = (await admin.get('/api/items?domain=SERVICE')).data;
  assert.ok(svc.length > 10 && svc.every((i) => i.approved_price == null && i.pending_price == null), 'AS 표준가격은 임의 등록하지 않음');

  const pending = (await admin.get('/api/prices/pending?domain=PRODUCT')).data;
  assert.ok(pending.length >= 5);
  const smpPending = pending.find((p) => p.code === 'SMP-PLUS');
  assert.equal((await staff.post(`/api/prices/${smpPending.id}/approve`, {})).status, 403, '담당자 승인 불가');
  assert.equal((await staff.post(`/api/items/${smp.id}/prices`, { price: 1 })).status, 403, '담당자 가격 등록 불가');

  for (const p of pending) assert.equal((await manager.post(`/api/prices/${p.id}/approve`, { note: '테스트 승인' })).status, 200);
  const after = (await admin.get(`/api/items/${smp.id}`)).data;
  assert.equal(after.approved_price, 18500000);
  assert.equal(after.prices[0].status, 'approved');

  // 가격 변경 요청 → 기존 승인가는 유지, 승인 시 이전 단가로 전환
  const r = await manager.post(`/api/items/${smp.id}/prices`, { price: 19000000, note: '인상' });
  assert.equal(r.data.approved_price, 18500000);
  assert.equal(r.data.pending_price, 19000000);
  const rej = await manager.post(`/api/prices/${r.data.pending_price_id}/reject`, { note: '보류' });
  assert.equal(rej.data.approved_price, 18500000);
  assert.equal(rej.data.pending_price, null);
});

let productQuote;

test('제품 견적: 번호 SEL-Q-P-YYYYMMDD-001, 금액 계산, 고객사·프로젝트 자동 등록', async () => {
  const items = (await admin.get('/api/items?domain=PRODUCT')).data;
  const r = await staff.post('/api/quotes', { businessType: 'PRODUCT', data: designProductData(items) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  productQuote = r.data;
  assert.equal(r.data.quote.quote_no, `SEL-Q-P-${today()}-001`);
  const v = r.data.versions[0];
  assert.equal(v.label, 'V1.0');
  assert.equal(v.revision_type, '최초 견적');
  assert.equal(v.supply_amount, 28685000);
  assert.equal(v.vat_amount, 2868500);
  assert.equal(v.total_amount, 31553500);
  assert.ok(v.data.header.customerId, '기존 고객사 연결');
  assert.ok(v.data.header.projectId, '프로젝트 자동 생성');
  const r2 = await staff.post('/api/quotes', { businessType: 'PRODUCT', data: designProductData(items, { header: { customerName: '신규고객(주)', quoteDate: '2026-12-11' } }) });
  assert.equal(r2.data.quote.quote_no, `SEL-Q-P-${today()}-002`, '일련번호 증가');
  const cust = (await admin.get('/api/customers?q=신규고객')).data;
  assert.equal(cust.length, 1, '새 고객사 자동 등록');
});

test('발행: 담당자는 발행 불가(검토 요청만), 오류는 422, 확인 항목은 428', async () => {
  const { quote, versions } = productQuote;
  const vid = versions[0].id;
  assert.equal((await staff.post(`/api/quotes/${quote.id}/versions/${vid}/issue`, {})).status, 403);
  const rv = await staff.post(`/api/quotes/${quote.id}/versions/${vid}/review`, {});
  assert.equal(rv.data.quote.status, 'review');

  // 필수 누락 → 422
  const items = (await admin.get('/api/items?domain=PRODUCT')).data;
  const bad = await staff.post('/api/quotes', { businessType: 'PRODUCT', data: { header: { customerName: '' }, groups: [] } });
  const e = await manager.post(`/api/quotes/${bad.data.quote.id}/versions/${bad.data.versions[0].id}/issue`, {});
  assert.equal(e.status, 422);
  assert.ok(e.data.details.errors.length >= 1);

  // 단가 0원 품목 → 확인 필요 428
  const d = designProductData(items);
  d.groups[1].children[0].unitPrice = 0;
  const w = await staff.post('/api/quotes', { businessType: 'PRODUCT', data: d });
  const wr = await manager.post(`/api/quotes/${w.data.quote.id}/versions/${w.data.versions[0].id}/issue`, {});
  assert.equal(wr.status, 428);
  assert.equal(wr.data.code, 'CONFIRM_WARNINGS');
});

test('동시 편집: 다른 사람이 먼저 저장하면 409 로 알리고, 덮어쓰기는 명시적으로만', async () => {
  const items = (await admin.get('/api/items?domain=PRODUCT')).data;
  const c = await staff.post('/api/quotes', { businessType: 'PRODUCT', data: designProductData(items) });
  const qid = c.data.quote.id;
  const v0 = c.data.versions[0];
  // 두 사람이 같은 버전을 불러옴 (base = v0.updated_at)
  const d1 = { ...v0.data, requirements: '담당자 수정' };
  const s1 = await staff.put(`/api/quotes/${qid}/versions/${v0.id}`, { data: d1, baseUpdatedAt: v0.updated_at });
  assert.equal(s1.status, 200);
  const d2 = { ...v0.data, requirements: '승인권자 수정' };
  const s2 = await manager.put(`/api/quotes/${qid}/versions/${v0.id}`, { data: d2, baseUpdatedAt: v0.updated_at });
  assert.equal(s2.status, 409, '먼저 저장된 내용을 덮어쓰면 안 됨');
  assert.equal(s2.data.code, 'VERSION_CONFLICT');
  assert.match(s2.data.error, /먼저 저장했습니다/);
  assert.equal((await admin.get(`/api/quotes/${qid}`)).data.versions[0].data.requirements, '담당자 수정');
  // 최신 기준으로 다시 저장하면 성공
  const fresh = s1.data.versions[0];
  const s3 = await manager.put(`/api/quotes/${qid}/versions/${v0.id}`, { data: d2, baseUpdatedAt: fresh.updated_at });
  assert.equal(s3.status, 200);
  // 화면에서 본 내용과 다르면 발행도 막음
  const iss = await manager.post(`/api/quotes/${qid}/versions/${v0.id}/issue`, { confirmWarnings: true, baseUpdatedAt: fresh.updated_at });
  assert.equal(iss.status, 409);
  assert.equal(iss.data.code, 'VERSION_CONFLICT');
  // 덮어쓰기 선택(base 없음)은 허용
  const s4 = await staff.put(`/api/quotes/${qid}/versions/${v0.id}`, { data: d1 });
  assert.equal(s4.status, 200);
});

let issuedV1;

test('공식 발행: PDF 생성·보관 경로·SHA-256, 발행본 수정 불가', async () => {
  const { quote, versions } = productQuote;
  const vid = versions[0].id;
  const r = await manager.post(`/api/quotes/${quote.id}/versions/${vid}/issue`, { confirmWarnings: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  issuedV1 = r.data.versions[0];
  assert.equal(issuedV1.status, 'issued');
  assert.equal(r.data.quote.status, 'issued');
  assert.ok(issuedV1.pdf_file_id);

  const pdf = await admin.get(`/api/files/${issuedV1.pdf_file_id}`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.data.subarray(0, 5).toString(), '%PDF-');
  const sha = crypto.createHash('sha256').update(pdf.data).digest('hex');
  assert.equal(sha, issuedV1.pdf_sha256);
  assert.equal(pdf.headers.get('x-file-sha256'), sha);
  assert.ok(hasEmbeddedImage(pdf.data), '발행 견적서 PDF 에 회사 로고 포함');
  assert.equal(pdfPages(pdf.data), 1, '제품 견적서 1쪽');
  assert.equal(issuedV1.data.docForm, 2, '발행 당시 양식 기록');

  const dir = path.join(app.dir, 'files', 'quotes', '티티에스', '제품도입', '가공라인 절삭유 자동희석 설비 도입', quote.quote_no, 'V1.0');
  const files = fs.readdirSync(dir).sort();
  assert.deepEqual(files, [`견적데이터_${quote.quote_no}_V1.0.json`, `견적서_티티에스_${quote.quote_no}_V1.0.pdf`]);
  const snap = JSON.parse(fs.readFileSync(path.join(dir, files[0]), 'utf8'));
  assert.equal(snap.totals.supply, 28685000);
  assert.ok(snap.data.companySnapshot.name);

  // API 로 수정 시도 → 409
  const put = await staff.put(`/api/quotes/${quote.id}/versions/${vid}`, { data: issuedV1.data });
  assert.equal(put.status, 409);
  assert.equal(put.data.code, 'ISSUED_VERSION_IMMUTABLE');
  // 재발행 시도 → 409
  assert.equal((await manager.post(`/api/quotes/${quote.id}/versions/${vid}/issue`, { confirmWarnings: true })).status, 409);
});

test('DB 트리거: 발행 버전·파일 기록은 직접 수정·삭제도 차단', async () => {
  const { getDb } = await import('../server/db.js');
  const db = getDb();
  assert.throws(() => db.prepare('UPDATE quote_versions SET supply_amount = 1 WHERE id = ?').run(issuedV1.id), /ISSUED_VERSION_IMMUTABLE/);
  assert.throws(() => db.prepare('DELETE FROM quote_versions WHERE id = ?').run(issuedV1.id), /ISSUED_VERSION_IMMUTABLE/);
  assert.throws(() => db.prepare('UPDATE files SET sha256 = ? WHERE id = ?').run('x', issuedV1.pdf_file_id), /FILE_RECORD_IMMUTABLE/);
  assert.throws(() => db.prepare('DELETE FROM files WHERE id = ?').run(issuedV1.pdf_file_id), /FILE_RECORD_IMMUTABLE/);
});

test('새 버전(가격 협상): V2.0 생성, V1.0 발행본 그대로 보존, V2.0 발행', async () => {
  const { quote } = productQuote;
  const r = await manager.post(`/api/quotes/${quote.id}/versions`, { revisionType: '가격 협상', changeNote: '단가 조정' });
  assert.equal(r.status, 200);
  assert.equal(r.data.quote.status, 'negotiating');
  const v2 = r.data.versions[1];
  assert.equal(v2.label, 'V2.0');
  assert.equal(v2.status, 'draft');
  assert.equal(v2.data.docForm, undefined, '양식 번호는 발행할 때 기록');
  // 작성 중 버전이 있으면 또 만들 수 없음
  assert.equal((await manager.post(`/api/quotes/${quote.id}/versions`, { revisionType: '사양 변경' })).status, 409);

  const data = structuredClone(v2.data);
  data.extraDiscount = 685000;
  data.extraDiscountLabel = '특별 할인';
  const s = await staff.put(`/api/quotes/${quote.id}/versions/${v2.id}`, { data });
  assert.equal(s.data.versions[1].supply_amount, 28000000);
  const iss = await manager.post(`/api/quotes/${quote.id}/versions/${v2.id}/issue`, { confirmWarnings: true });
  assert.equal(iss.status, 200, JSON.stringify(iss.data));
  const [v1, v2i] = iss.data.versions;
  assert.equal(v1.pdf_sha256, issuedV1.pdf_sha256, 'V1.0 PDF 불변');
  assert.equal(v1.supply_amount, 28685000);
  assert.equal(v2i.status, 'issued');
  assert.notEqual(v2i.pdf_file_id, v1.pdf_file_id);
  const v1pdf = await admin.get(`/api/files/${v1.pdf_file_id}`);
  assert.equal(crypto.createHash('sha256').update(v1pdf.data).digest('hex'), issuedV1.pdf_sha256);
});

test('상태: 수주 확정은 승인권자만, 대시보드 반영', async () => {
  const { quote } = productQuote;
  assert.equal((await staff.post(`/api/quotes/${quote.id}/status`, { status: 'won' })).status, 403);
  const r = await manager.post(`/api/quotes/${quote.id}/status`, { status: 'won', note: '계약 체결' });
  assert.equal(r.data.quote.status, 'won');
  assert.equal(r.data.quote.won_amount, 28000000, '최종 발행본 공급가');
  const d = (await admin.get('/api/dashboard')).data;
  assert.equal(d.product.wonAmount, 28000000);
  assert.equal(d.product.wonCount, 1);
  assert.ok(d.product.productSales.some((p) => p.name === 'SMP-PLUS'));
  assert.equal(d.combined.wonAmount, 28000000);
});

test('AS 견적: 접수 연결, 번호 SEL-Q-AS-, 발행 시 기술지원 내역서 PDF 별도 생성', async () => {
  // 기존 장비(SMP-PLUS)에 새 AS 접수 → 견적 작성
  const eq = (await admin.get('/api/equipment')).data.find((e) => e.model === 'SMP-PLUS');
  const t = (await staff.post('/api/as-tickets', { customer_id: eq.customer_id, equipment_id: eq.id, site_id: eq.site_id, service_type: '유상 AS', symptom: '자동정수위 밸브 재발 불량', request: '현장 점검 및 수리 견적 요청' })).data;
  assert.equal(t.status, '접수');
  assert.match(t.receipt_no, /^AS-\d{8}-\d{3}$/);
  const detail = (await admin.get(`/api/as-tickets/${t.id}`)).data;
  const data = {
    header: {
      customerId: detail.customer_id, customerName: detail.customer_name, contactName: detail.contact_name, contactEmail: detail.contact_email,
      siteId: detail.site_id, siteName: detail.site_name, asTicketId: detail.id, asReceiptNo: detail.receipt_no, quoteDate: '2026-12-11', ownerName: '기술지원팀',
    },
    serviceType: '유상 AS',
    equipment: { equipmentId: detail.equipment_id, model: detail.model, serialNo: detail.serial_no, installDate: detail.install_date, warrantyEnd: detail.warranty_end },
    tech: { request: detail.request, symptom: detail.symptom, cause: '정수위 밸브 플로트 고착', inspection: '점검 항목 '.repeat(120), workScope: '1. 자동정수위 밸브 교체\n2. 희석 농도 재설정\n3. 시운전', workHours: 3, visitDate: '2026-12-20', engineer: '박기술' },
    costs: [
      { id: 'p1', category: 'parts', name: '자동정수위 밸브(소형)', spec: 'EA', qty: 1, unitPrice: 55000, priceSource: 'manual' },
      { id: 'l1', category: 'labor', name: '엔지니어 기술지원비', spec: '시간', qty: 3, unitPrice: 70000, priceSource: 'manual' },
      { id: 't1', category: 'travel', name: '출장비 (경기)', spec: '회', qty: 1, unitPrice: 100000, priceSource: 'manual' },
    ],
    techDetail: { attach: true },
  };
  const r = await staff.post('/api/quotes', { businessType: 'SERVICE', data });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.quote.quote_no, `SEL-Q-AS-${today()}-001`);
  assert.equal(r.data.versions[0].supply_amount, 55000 + 210000 + 100000);
  const ticketAfter = (await admin.get(`/api/as-tickets/${t.id}`)).data;
  assert.equal(ticketAfter.status, '견적');

  // 장비 모델 누락 시 발행 불가
  const bad = await staff.post('/api/quotes', { businessType: 'SERVICE', data: { ...data, header: { ...data.header, asTicketId: null }, equipment: { model: '' } } });
  assert.equal((await manager.post(`/api/quotes/${bad.data.quote.id}/versions/${bad.data.versions[0].id}/issue`, { confirmWarnings: true })).status, 422);

  const iss = await manager.post(`/api/quotes/${r.data.quote.id}/versions/${r.data.versions[0].id}/issue`, { confirmWarnings: true });
  assert.equal(iss.status, 200, JSON.stringify(iss.data));
  const v = iss.data.versions[0];
  assert.ok(v.pdf_file_id && v.detail_pdf_file_id, '견적서 + 기술지원 내역서');
  const det = await admin.get(`/api/files/${v.detail_pdf_file_id}`);
  assert.equal(det.data.subarray(0, 5).toString(), '%PDF-');
  assert.ok(hasEmbeddedImage(det.data), '기술지원 내역서 PDF 에 회사 로고 포함');
  const asPdf = (await admin.get(`/api/files/${v.pdf_file_id}`)).data;
  assert.ok(hasEmbeddedImage(asPdf), 'AS 견적서 PDF 에 회사 로고 포함');
  assert.equal(pdfPages(asPdf), 1, 'AS 견적서는 1장');
  const dir = path.join(app.dir, 'files', 'quotes', detail.customer_name, 'AS기술지원', detail.receipt_no, r.data.quote.quote_no, 'V1.0');
  assert.equal(fs.readdirSync(dir).length, 3);
  const won = await manager.post(`/api/quotes/${r.data.quote.id}/status`, { status: 'won' });
  assert.equal(won.status, 200);
  assert.equal((await admin.get(`/api/as-tickets/${t.id}`)).data.status, '작업예정');
  const d = (await admin.get('/api/dashboard')).data;
  assert.equal(d.service.revenue, 365000);
  assert.ok(d.service.ticketCount >= 1);
});

test('미리보기 PDF는 저장하지 않음(워터마크), 문서 업로드·다운로드', async () => {
  const items = (await admin.get('/api/items?domain=PRODUCT')).data;
  const before = fs.readdirSync(path.join(app.dir, 'files'), { recursive: true }).length;
  const p = await staff.post('/api/quotes/preview-pdf', { businessType: 'PRODUCT', data: designProductData(items), quoteNo: 'SEL-Q-P-TEST', versionLabel: 'V1.0' });
  assert.equal(p.status, 200);
  assert.equal(p.data.subarray(0, 5).toString(), '%PDF-');
  assert.equal(fs.readdirSync(path.join(app.dir, 'files'), { recursive: true }).length, before);

  const fd = new FormData();
  fd.append('docType', 'brochure');
  fd.append('domain', 'PRODUCT');
  fd.append('itemId', String(items.find((i) => i.code === 'SMP-PLUS').id));
  fd.append('file', new Blob([Buffer.from('%PDF-1.4 test brochure')], { type: 'application/pdf' }), 'SMP-PLUS 제품 브로셔.pdf');
  const up = await staff.raw('POST', '/api/documents', fd);
  assert.equal(up.status, 200, JSON.stringify(up.data));
  assert.equal(up.data.original_name, 'SMP-PLUS 제품 브로셔.pdf');
  const dl = await staff.get(`/api/files/${up.data.file_id}`);
  assert.equal(dl.data.toString(), '%PDF-1.4 test brochure');
  // 같은 이름 다시 업로드 → 덮어쓰지 않고 새 파일
  const fd2 = new FormData();
  fd2.append('docType', 'brochure');
  fd2.append('file', new Blob([Buffer.from('%PDF-1.4 v2')], { type: 'application/pdf' }), 'SMP-PLUS 제품 브로셔.pdf');
  const up2 = await staff.raw('POST', '/api/documents', fd2);
  assert.notEqual(up2.data.file_id, up.data.file_id);
  assert.equal((await staff.get(`/api/files/${up.data.file_id}`)).data.toString(), '%PDF-1.4 test brochure', '기존 파일 보존');
});

test('핸드폰: PDF 링크는 서명 토큰으로 열림(쿠키 없이), 잘못된 토큰·다른 API 는 거부, 미리보기 링크', async () => {
  const me = (await staff.get('/api/auth/me')).data;
  assert.match(me.fileToken, /^\d+\.\d+\.[A-Za-z0-9_-]+$/);
  const items = (await admin.get('/api/items?domain=PRODUCT')).data;
  const fd = new FormData();
  fd.append('docType', 'brochure');
  fd.append('file', new Blob([Buffer.from('%PDF-1.4 token test')], { type: 'application/pdf' }), 'token.pdf');
  const up = await staff.raw('POST', '/api/documents', fd);
  const anon = client(app.base);
  assert.equal((await anon.get(`/api/files/${up.data.file_id}`)).status, 401, '쿠키·토큰 없으면 거부');
  const ok = await anon.get(`/api/files/${up.data.file_id}?t=${encodeURIComponent(me.fileToken)}`);
  assert.equal(ok.status, 200);
  assert.equal(ok.data.toString(), '%PDF-1.4 token test');
  const forged = me.fileToken.replace(/^\d+/, '1');
  assert.equal((await anon.get(`/api/files/${up.data.file_id}?t=${encodeURIComponent(forged)}`)).status, 401, '위조 토큰 거부');
  assert.equal((await anon.get(`/api/quotes?t=${encodeURIComponent(me.fileToken)}`)).status, 401, '토큰은 파일 주소에만');

  const link = await staff.post('/api/quotes/preview-pdf?link=1', { businessType: 'PRODUCT', data: designProductData(items), quoteNo: 'SEL-Q-P-TEST', versionLabel: 'V1.0' });
  assert.equal(link.status, 200);
  assert.match(link.data.url, /^\/api\/quotes\/preview-pdf\/[a-f0-9]+$/);
  const pv = await anon.get(`${link.data.url}?t=${encodeURIComponent(me.fileToken)}`);
  assert.equal(pv.status, 200);
  assert.equal(pv.data.subarray(0, 5).toString(), '%PDF-');
  assert.equal((await manager.get(link.data.url)).status, 404, '다른 사람의 미리보기는 열 수 없음');
});

test('보안: 다른 형식의 상태 변경 요청 거부, 환경설정 변경은 관리자만', async () => {
  const r = await staff.raw('POST', '/api/quotes', 'x=1', { 'content-type': 'application/x-www-form-urlencoded' });
  assert.equal(r.status, 415);
  assert.equal((await staff.put('/api/settings/company', { name: 'x' })).status, 403);
  const s = (await staff.get('/api/settings')).data;
  assert.equal(s.smtp.pass, undefined);
  assert.equal(typeof s.smtp.hasPassword, 'boolean');
});

test('회사 로고: 기본은 셀텍 공식 로고, 업로드 시 교체, 되돌리기 가능', async () => {
  const official = fs.readFileSync(new URL('../server/assets/seltec-logo.png', import.meta.url));
  const anon = client(app.base);
  const def = await anon.get('/api/settings/logo'); // 로그인 화면에서도 쓰므로 공개
  assert.equal(def.status, 200);
  assert.equal(def.headers.get('content-type'), 'image/png');
  assert.equal(def.headers.get('x-logo-source'), 'default');
  assert.ok(def.data.equals(official), '기본 로고 = 셀텍 공식 로고 파일');

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const fd = new FormData();
  fd.append('file', new Blob([png], { type: 'image/png' }), 'other-logo.png');
  assert.equal((await staff.post('/api/settings/logo', fd)).status, 403, '로고 변경은 관리자만');
  assert.equal((await admin.post('/api/settings/logo', fd)).status, 200);
  const up = await anon.get('/api/settings/logo');
  assert.equal(up.headers.get('x-logo-source'), 'uploaded');
  assert.ok(up.data.equals(png));

  assert.equal((await admin.del('/api/settings/logo')).status, 200);
  const back = await anon.get('/api/settings/logo');
  assert.equal(back.headers.get('x-logo-source'), 'default');
  assert.ok(back.data.equals(official));
});
