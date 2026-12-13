import test from 'node:test';
import assert from 'node:assert/strict';
import { computeQuote, formatKoreanDate, koreanAmountWords, lineAmount, vatOf } from '../shared/calc.js';
import { QUOTE_DOC_FORM, renderQuoteHtml, renderTechDetailHtml, serviceAutoNotes, techDetailRecommended } from '../shared/quoteTemplate.js';

// 받으실분 칸 문자열 (제품 견적서 HTML 에서 추출)
const recipientOf = (header) => {
  const html = renderQuoteHtml({ data: { businessType: 'PRODUCT', header, groups: [] }, company: {}, quoteNo: 'Q', versionLabel: 'V1.0', vatRate: 10 });
  return html.match(/<th>받으실분<\/th><td class="colon">:<\/td><td class="strong">([^<]*)<\/td>/)[1];
};

const designData = {
  businessType: 'PRODUCT',
  header: { customerName: '티티에스', quoteDate: '2026-12-11' },
  groups: [
    { id: 'g1', name: 'SMP-PLUS', spec: 'SET', qty: 1, unitPrice: 18500000, children: [
      { id: 'c1', kind: 'option', name: '자동정수위 밸브(소형)', spec: 'SET', qty: 7, unitPrice: 55000 },
      { id: 'c2', kind: 'install', name: '설치시운전', spec: '식', qty: 1, unitPrice: 1500000 },
    ] },
    { id: 'g2', name: 'CLEANFIT-FS', spec: 'SET', qty: 1, unitPrice: 7500000, children: [
      { id: 'c3', kind: 'install', name: '설치시운전', spec: '식', qty: 1, unitPrice: 800000 },
    ] },
  ],
  notes: [],
};

test('시안 견적 금액: 소계·공급가·부가세·합계', () => {
  const c = computeQuote(designData, 10);
  assert.deepEqual(c.groups.map((g) => g.subtotal), [20385000, 8300000]);
  assert.equal(c.supply, 28685000);
  assert.equal(c.vat, 2868500);
  assert.equal(c.total, 31553500);
});

test('할인 라인은 차감되고 특별 할인도 반영', () => {
  assert.equal(lineAmount({ kind: 'discount', qty: 1, unitPrice: 300000 }), -300000);
  const d = structuredClone(designData);
  d.groups[0].children.push({ id: 'd', kind: 'discount', name: '할인', qty: 1, unitPrice: 385000 });
  d.extraDiscount = 1000000;
  const c = computeQuote(d, 10);
  assert.equal(c.supply, 28685000 - 385000 - 1000000);
});

test('부가세는 원 단위 절사', () => {
  assert.equal(vatOf(12345, 10), 1234);
  assert.equal(vatOf(28685000, 10), 2868500);
});

test('한글 금액 (일금 … 원정)', () => {
  assert.equal(koreanAmountWords(28685000), '이천팔백육십팔만오천');
  assert.equal(koreanAmountWords(31553500), '삼천일백오십오만삼천오백');
  assert.equal(koreanAmountWords(100000000), '일억');
});

test('날짜 표기', () => {
  assert.equal(formatKoreanDate('2026-12-11'), '2026년 12월 11일 (금)');
});

test('AS 견적: 분류별 소계, 보증/무상 차감', () => {
  const d = {
    businessType: 'SERVICE',
    header: { customerName: '한빛정밀' },
    serviceType: '보증수리',
    equipment: { model: 'SMP-PLUS', serialNo: 'SMP-2024-0117', warrantyApplied: true },
    tech: { workScope: '1. 밸브 교체' },
    costs: [
      { id: 'a', category: 'parts', name: '자동정수위 밸브(소형)', qty: 1, unitPrice: 55000, covered: true },
      { id: 'b', category: 'labor', name: '기술지원비', qty: 3, unitPrice: 80000 },
      { id: 'c', category: 'travel', name: '출장비(경기)', qty: 1, unitPrice: 100000 },
    ],
    notes: [],
    autoNoteFlags: { equipment: true, scope: true, conditions: true, detail: true },
  };
  const c = computeQuote(d, 10);
  assert.equal(c.supply, 55000 + 240000 + 100000 - 55000);
  assert.deepEqual(c.categories.map((x) => x.key), ['parts', 'labor', 'travel']);
  // 대상 장비·보증은 AS 견적서의 정해진 칸에 들어가고, 자동 특기사항은 내역서 별첨 안내만
  const html = renderQuoteHtml({ data: d, company: {}, quoteNo: 'Q', versionLabel: 'V1.0', vatRate: 10 });
  assert.ok(html.includes('SMP-PLUS / S/N SMP-2024-0117'));
  assert.ok(html.includes('보증수리 · 보증 적용'));
  assert.ok(html.includes('보증/무상 적용 항목 차감'));
  assert.deepEqual(serviceAutoNotes(d), []);
  assert.equal(serviceAutoNotes({ ...d, techDetail: { attach: true } }).length, 1);
  assert.equal(serviceAutoNotes({ ...d, techDetail: { attach: true }, autoNoteFlags: { detail: false } }).length, 0);
});

test('기술지원 내역서 권장 판단 (긴 점검 내용)', () => {
  assert.equal(techDetailRecommended({ businessType: 'SERVICE', tech: { inspection: '짧음' }, costs: [] }), false);
  assert.equal(techDetailRecommended({ businessType: 'SERVICE', tech: { inspection: '가'.repeat(900) }, costs: [] }), true);
});

test('소계: 제품 그룹 2개 이상일 때 하위 항목이 있는 그룹에만', () => {
  const subtotals = (data, opts) => computeQuote(data, 10, opts).rows.filter((r) => r.type === 'subtotal').map((r) => r.amount);
  assert.deepEqual(subtotals(designData), [20385000, 8300000], '2개 그룹 모두 하위 항목 있음');
  assert.deepEqual(subtotals({ ...designData, groups: [designData.groups[0]] }), [], '제품 1개면 소계 없음');
  const noChildren = { ...designData.groups[1], children: [] };
  assert.deepEqual(subtotals({ ...designData, groups: [designData.groups[0], noChildren] }), [20385000], '본체만 있는 그룹은 소계 없음');
  assert.deepEqual(subtotals({ ...designData, groups: [designData.groups[0]] }, { legacySubtotals: true }), [20385000], '이전 양식 규칙');
});

test('제품 견적서: 받으실분·부가세·총액·인사말·입금계좌', () => {
  const data = { ...designData, header: { ...designData.header, contactName: '한상목', contactTitle: '차장', contactDept: '기술연구소', ownerName: '김영업', ownerPhone: '031-000-0000' } };
  const html = renderQuoteHtml({ data, company: { name: '(주)셀텍' }, quoteNo: 'Q', versionLabel: 'V1.0', vatRate: 10 });
  for (const s of ['한상목 차장님 / 기술연구소', '견적 합계<br>(VAT별도)', '부가세 (10%)', '2,868,500', '총액 (VAT 포함)', '31,553,500', '귀사의 일익 번창하심을 기원합니다.', '[특기사항]', '김영업</b> (031-000-0000)'])
    assert.ok(html.includes(s), s);
  assert.ok(!html.includes('입금계좌번호'), '계좌 미등록 시 표시 안 함');
  const withBank = renderQuoteHtml({ data, company: { name: '(주)셀텍', bankAccount: '○○은행 000-00 예금주 ㈜셀텍' }, quoteNo: 'Q', versionLabel: 'V1.0', vatRate: 10 });
  assert.ok(withBank.includes('입금계좌번호 : ○○은행 000-00 예금주 ㈜셀텍'));
  assert.equal(recipientOf({ contactName: '권오성', contactTitle: '대표이사님' }), '권오성 대표이사님', '님 중복 없음');
});

test('AS 견적서 1장 양식: 개요·비용·조건·공급자, 내역서 첨부 시 요약', () => {
  const d = {
    businessType: 'SERVICE', serviceType: '유상 AS',
    header: { customerName: '한빛정밀', siteName: '화성공장', quoteDate: '2026-12-13', validity: '발행일로부터 1개월', paymentTerms: '작업 완료 후 30일 이내', ownerName: '박기술' },
    equipment: { model: 'SMP-PLUS', serialNo: 'SP-1' },
    tech: { request: '농도 불안정', workScope: '1. 밸브 교체\n2. 농도 교정\n3. 배관 점검\n4. 시운전\n5. 결과 보고\n6. 교육', visitDate: '2026-12-20', workHours: 4 },
    costs: [{ id: 'a', category: 'labor', name: '점검 및 수리', spec: '식', qty: 1, unitPrice: 350000 }, { id: 'b', category: 'parts', name: '밸브', spec: 'EA', qty: 2, unitPrice: 55000 }],
    notes: ['부품 재고 확인 후 일정 확정'],
  };
  const company = { name: '(주)셀텍', bizNo: '000-00-00000', bankAccount: '○○은행 1' };
  const html = renderQuoteHtml({ data: d, company, quoteNo: 'SEL-Q-AS-1', versionLabel: 'V1.0', vatRate: 10 });
  for (const s of ['SERVICE &amp; MAINTENANCE QUOTATION', 'AS 견적서', '한빛정밀 / 화성공장', 'SMP-PLUS / S/N SP-1', '01</span>작업 및 비용 내역', '02</span>작업 범위 및 조건', '03</span>공급자 및 문의', '460,000 원', '46,000 원', '506,000 원', '방문 예정 2026-12-20 · 예상 작업 4시간', '000-00-00000', '○○은행 1', '1. 부품 재고 확인 후 일정 확정', '6. 교육'])
    assert.ok(html.includes(s), s);
  // 비용은 분류 순서(교체 부품 → 인건비)로 번호를 매긴다
  assert.ok(html.indexOf('밸브') < html.indexOf('점검 및 수리'));
  const attached = renderQuoteHtml({ data: { ...d, techDetail: { attach: true } }, company, quoteNo: 'Q', versionLabel: 'V1.0', vatRate: 10 });
  assert.ok(attached.includes('외 2건 · 상세 내용은 별첨 「기술지원 내역서」 참조'));
  assert.ok(!attached.includes('6. 교육'));
  assert.ok(attached.includes('별첨 「기술지원 내역서」를 참조 바랍니다.'));
});

test('이전 양식으로 발행된 버전은 미리보기도 이전 양식, 새 발행본·작성 중은 새 양식', () => {
  const o = { data: designData, company: {}, quoteNo: 'Q', versionLabel: 'V1.0', vatRate: 10 };
  const legacy = renderQuoteHtml({ ...o, issued: true });
  assert.ok(legacy.includes('class="vatline"') && !legacy.includes('귀사의 일익 번창'), '이전 양식');
  assert.ok(renderQuoteHtml({ ...o, issued: true, data: { ...designData, docForm: QUOTE_DOC_FORM } }).includes('귀사의 일익 번창'));
  assert.ok(renderQuoteHtml(o).includes('귀사의 일익 번창'), '작성 중');
  // 이전 양식은 하위 항목이 있으면 제품이 1개여도 소계를 보여주던 그대로
  const one = { ...designData, groups: [designData.groups[0]] };
  assert.equal((renderQuoteHtml({ ...o, data: one, issued: true }).match(/class="subtotal"/g) || []).length, 1);
  assert.equal((renderQuoteHtml({ ...o, data: one }).match(/class="subtotal"/g) || []).length, 0);
});

test('공식 견적서 HTML: 고객사·회사·합계·이하여백', () => {
  const html = renderQuoteHtml({ data: designData, company: { name: '(주)셀텍', address: '경기도 화성시 향남읍 토성로 310-21', tel: '+82-31-366-3817' }, quoteNo: 'SEL-Q-P-20261211-001', versionLabel: 'V1.0', vatRate: 10 });
  for (const s of ['견', '티티에스', '(주)셀텍', '이천팔백육십팔만오천', '28,685,000', '이하여백', 'SEL-Q-P-20261211-001']) assert.ok(html.includes(s), s);
  assert.ok(!/<script/i.test(renderQuoteHtml({ data: { ...designData, header: { customerName: '<script>alert(1)</script>' } }, company: {}, quoteNo: 'X', versionLabel: 'V1.0', vatRate: 10 })), 'XSS escaped');
});

test('로고: 견적서·기술지원 내역서 모두 회사 로고 자리에 로고 이미지, 로고가 없으면 깨진 이미지 없음', () => {
  const logoSrc = 'data:image/png;base64,AAAA';
  const company = { name: '(주)셀텍', tel: '+82-31-366-3817' };
  const quote = renderQuoteHtml({ data: designData, company, quoteNo: 'Q', versionLabel: 'V1.0', vatRate: 10, logoSrc });
  assert.match(quote, /<div class="brand"><img class="logo" src="data:image\/png;base64,AAAA"/);
  assert.match(quote, /<img class="bg-logo" src="data:image\/png;base64,AAAA"/, '품목 표 배경 로고');
  const asQuote = renderQuoteHtml({ data: { businessType: 'SERVICE', header: {}, equipment: {}, tech: {}, costs: [] }, company, quoteNo: 'Q', versionLabel: 'V1.0', vatRate: 10, logoSrc });
  assert.match(asQuote, /<header class="as-head"><img class="" src="data:image\/png;base64,AAAA"/, 'AS 견적서 머리글 로고');
  const svc = { businessType: 'SERVICE', header: { customerName: '한빛정밀' }, equipment: {}, tech: {}, costs: [], notes: [] };
  const detail = renderTechDetailHtml({ data: svc, company, quoteNo: 'Q', versionLabel: 'V1.0', logoSrc });
  assert.equal(detail.match(/<img[^>]+src="data:image\/png;base64,AAAA"/g)?.length, 2, '상단 로고 + 하단 발행처');
  assert.ok(!/<img/.test(renderQuoteHtml({ data: designData, company, quoteNo: 'Q', versionLabel: 'V1.0', vatRate: 10 })));
  assert.ok(!/<img/.test(renderTechDetailHtml({ data: svc, company, quoteNo: 'Q', versionLabel: 'V1.0' })));
});
