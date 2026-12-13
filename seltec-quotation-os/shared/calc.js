// 견적 금액 계산 — 화면(실시간 미리보기)과 서버(공식 발행)가 동일한 코드를 사용한다.
import { SERVICE_COST_CATEGORIES } from './constants.js';

export const toNumber = (v) => {
  if (v === null || v === undefined || v === '') return 0;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/** 라인 금액 = 수량 × 단가 (원 단위 반올림). 할인 라인은 음수. */
export function lineAmount(line) {
  const amount = Math.round(toNumber(line.qty) * toNumber(line.unitPrice));
  return line.kind === 'discount' ? -Math.abs(amount) : amount;
}

/** 부가세: 공급가액 × 세율, 원 미만 절사 */
export function vatOf(supply, vatRate = 10) {
  return Math.floor((supply * toNumber(vatRate)) / 100);
}

// 소계: 제품 그룹이 2개 이상일 때, 하위 항목(옵션·설치 등)이 있는 그룹에만 표시한다.
// (legacySubtotals: 이 규칙 이전에 발행된 견적서 미리보기용 — 하위 항목이 있으면 항상 표시)
function computeProduct(data, { legacySubtotals = false } = {}) {
  const rows = [];
  let supply = 0;
  const multi = (data.groups || []).length >= 2;
  const groups = (data.groups || []).map((g, gi) => {
    const mainAmount = lineAmount({ ...g, kind: 'product' });
    const lines = (g.children || []).map((c) => ({ ...c, amount: lineAmount(c) }));
    const subtotal = mainAmount + lines.reduce((s, l) => s + l.amount, 0);
    supply += subtotal;
    rows.push({ type: 'item', level: 0, no: gi + 1, name: g.name, spec: g.spec, qty: g.qty, unitPrice: toNumber(g.unitPrice), amount: mainAmount, note: g.note });
    for (const l of lines) {
      rows.push({
        type: l.kind === 'discount' ? 'discount' : 'item', level: 1, no: '',
        name: l.name, spec: l.spec, qty: l.qty,
        unitPrice: l.kind === 'discount' ? -Math.abs(toNumber(l.unitPrice)) : toNumber(l.unitPrice),
        amount: l.amount, note: l.note,
      });
    }
    if (lines.length && (multi || legacySubtotals)) rows.push({ type: 'subtotal', label: '소계', amount: subtotal });
    return { ...g, amount: mainAmount, subtotal, children: lines };
  });
  const extraDiscount = Math.abs(toNumber(data.extraDiscount));
  if (extraDiscount) {
    supply -= extraDiscount;
    rows.push({ type: 'discount', level: 0, no: '', name: data.extraDiscountLabel || '특별 할인', amount: -extraDiscount });
  }
  return { groups, rows, supply: Math.max(0, supply), extraDiscount };
}

function computeService(data) {
  const rows = [];
  let supply = 0;
  let covered = 0;
  const lines = (data.costs || []).map((l) => ({ ...l, amount: lineAmount(l) }));
  const categories = [];
  let no = 0;
  for (const cat of SERVICE_COST_CATEGORIES) {
    const catLines = lines.filter((l) => (l.category || 'etc') === cat.key);
    if (!catLines.length) continue;
    no += 1;
    const subtotal = catLines.reduce((s, l) => s + l.amount, 0);
    supply += subtotal;
    covered += catLines.filter((l) => l.covered).reduce((s, l) => s + l.amount, 0);
    categories.push({ ...cat, lines: catLines, subtotal });
    rows.push({ type: 'group', level: 0, no, name: cat.label });
    for (const l of catLines) {
      rows.push({
        type: l.kind === 'discount' ? 'discount' : 'item', level: 1, no: '',
        name: l.name, spec: l.spec, qty: l.qty,
        unitPrice: l.kind === 'discount' ? -Math.abs(toNumber(l.unitPrice)) : toNumber(l.unitPrice),
        amount: l.amount, note: [l.covered ? '보증/무상 적용' : '', l.note || ''].filter(Boolean).join(' · '),
      });
    }
    rows.push({ type: 'subtotal', label: `${cat.label} 소계`, amount: subtotal });
  }
  if (covered) {
    supply -= covered;
    rows.push({ type: 'discount', level: 0, no: '', name: '보증/무상 적용 차감', amount: -covered });
  }
  const extraDiscount = Math.abs(toNumber(data.extraDiscount));
  if (extraDiscount) {
    supply -= extraDiscount;
    rows.push({ type: 'discount', level: 0, no: '', name: data.extraDiscountLabel || '특별 할인', amount: -extraDiscount });
  }
  return { categories, rows, supply: Math.max(0, supply), covered, extraDiscount };
}

export function computeQuote(data, vatRate = 10, opts = {}) {
  const base = data?.businessType === 'SERVICE' ? computeService(data) : computeProduct(data || {}, opts);
  const vat = vatOf(base.supply, vatRate);
  return { ...base, vat, total: base.supply + vat, vatRate: toNumber(vatRate) };
}

export function formatWon(n) {
  const v = Math.round(toNumber(n));
  return v.toLocaleString('ko-KR');
}

const DIGITS = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
const SMALL = ['', '십', '백', '천'];
const BIG = ['', '만', '억', '조', '경'];

/** 28685000 → '이천팔백육십팔만오천' (공식 견적서 금액 한글 표기) */
export function koreanAmountWords(n) {
  let v = Math.floor(Math.abs(toNumber(n)));
  if (v === 0) return '영';
  const parts = [];
  let bigIdx = 0;
  while (v > 0) {
    const chunk = v % 10000;
    if (chunk) {
      let s = '';
      const ds = String(chunk).padStart(4, '0').split('').map(Number);
      ds.forEach((d, i) => {
        if (!d) return;
        const pos = 3 - i;
        s += DIGITS[d] + SMALL[pos]; // 공식 문서 표기: 일천, 일백, 일십
      });
      parts.unshift(s + BIG[bigIdx]);
    }
    v = Math.floor(v / 10000);
    bigIdx++;
  }
  return parts.join('');
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
/** '2026-12-11' → '2026년 12월 11일 (금)' */
export function formatKoreanDate(iso, withWeekday = true) {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso);
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const s = `${m[1]}년 ${Number(m[2])}월 ${Number(m[3])}일`;
  return withWeekday ? `${s} (${WEEKDAYS[d.getDay()]})` : s;
}

export function todayIso(d = new Date()) {
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
