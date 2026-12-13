import test from 'node:test';
import assert from 'node:assert/strict';
import { computeQuote, formatKoreanDate, koreanAmountWords, lineAmount, vatOf } from '../shared/calc.js';
import { renderQuoteHtml, renderTechDetailHtml, serviceAutoNotes, techDetailRecommended } from '../shared/quoteTemplate.js';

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
  const notes = serviceAutoNotes(d);
  assert.ok(notes.some((n) => n.includes('SMP-PLUS') && n.includes('SMP-2024-0117')));
  assert.ok(notes.some((n) => n.includes('보증')));
});

test('기술지원 내역서 권장 판단 (긴 점검 내용)', () => {
  assert.equal(techDetailRecommended({ businessType: 'SERVICE', tech: { inspection: '짧음' }, costs: [] }), false);
  assert.equal(techDetailRecommended({ businessType: 'SERVICE', tech: { inspection: '가'.repeat(900) }, costs: [] }), true);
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
  const svc = { businessType: 'SERVICE', header: { customerName: '한빛정밀' }, equipment: {}, tech: {}, costs: [], notes: [] };
  const detail = renderTechDetailHtml({ data: svc, company, quoteNo: 'Q', versionLabel: 'V1.0', logoSrc });
  assert.equal(detail.match(/<img[^>]+src="data:image\/png;base64,AAAA"/g)?.length, 2, '상단 로고 + 하단 발행처');
  assert.ok(!/<img/.test(renderQuoteHtml({ data: designData, company, quoteNo: 'Q', versionLabel: 'V1.0', vatRate: 10 })));
  assert.ok(!/<img/.test(renderTechDetailHtml({ data: svc, company, quoteNo: 'Q', versionLabel: 'V1.0' })));
});
