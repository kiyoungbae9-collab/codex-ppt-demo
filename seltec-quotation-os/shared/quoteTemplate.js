// 셀텍 공식 견적 문서 템플릿 (A4) — 화면 미리보기와 PDF 발행이 같은 HTML 을 사용한다.
//  · 제품 견적서: 셀텍 기존 견적서 양식(엑셀)을 유지하고 정리한 1쪽 양식
//  · AS 견적서: 1쪽 양식 (SERVICE & MAINTENANCE QUOTATION)
//  · 기술지원 내역서: AS 견적서 별첨 (필요할 때만)
// 기존 Excel 견적서의 매크로 버튼은 포함하지 않는다.
import { computeQuote, formatKoreanDate, formatWon, koreanAmountWords, toNumber } from './calc.js';
import { FREE_SERVICE_TYPES, SERVICE_COST_CATEGORIES } from './constants.js';
import { esc, fontFaceCss, logoImg, nl2br } from './templateCommon.js';
import { renderLegacyQuoteHtml } from './quoteTemplateLegacy.js';

export { esc, fontFaceCss };

/** 발행 시 data.docForm 에 기록하는 양식 번호. 값이 없는 발행본은 이전 양식으로 미리보기한다. */
export const QUOTE_DOC_FORM = 2;

const DETAIL_REF = '상세 점검 결과와 작업 범위는 별첨 「기술지원 내역서」를 참조 바랍니다.';

/**
 * AS 견적 자동 문구. 대상 장비·작업 범위·일정·보증 조건은 AS 견적서의 정해진 칸에 들어가므로,
 * 특기사항에는 내역서 별첨 안내만 자동으로 붙는다.
 */
export function serviceAutoNotes(data) {
  if (data?.businessType !== 'SERVICE') return [];
  const flags = { detail: true, ...(data.autoNoteFlags || {}) };
  return flags.detail !== false && data.techDetail?.attach ? [DETAIL_REF] : [];
}

export function allNotes(data) {
  return [...(data?.notes || []).map((s) => String(s).trim()).filter(Boolean), ...serviceAutoNotes(data)];
}

const docNoText = (o) => [o.quoteNo || '(발행 시 부여)', o.versionLabel].filter(Boolean).join(' ');
const qtyText = (q) => (q === '' || q === null || q === undefined ? '' : esc(Number(q).toLocaleString('ko-KR', { maximumFractionDigits: 2 })));
const join = (arr, sep) => arr.filter((x) => x !== undefined && x !== null && String(x).trim() !== '').join(sep);

/** 받으실분: '한상목 차장님 / 기술연구소' */
function recipientText(h) {
  const person = join([h.contactName, h.contactTitle], ' ');
  const honor = person && !/님$/.test(person) ? `${person}님` : person;
  return join([honor, h.contactDept], ' / ');
}

/** 공식 견적서 HTML. 이미 발행된 이전 양식 버전(docForm 없음)은 보관된 PDF 와 같은 이전 양식으로 보여준다. */
export function renderQuoteHtml(o) {
  const data = o.data || {};
  if (o.issued && !data.docForm) return renderLegacyQuoteHtml(o);
  return data.businessType === 'SERVICE' ? renderServiceQuoteHtml(o) : renderProductQuoteHtml(o);
}

/* ───────────────────────── 공통 ───────────────────────── */

const docShell = (title, css, body) =>
  `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head><body>${body}</body></html>`;

const commonCss = (fontCss, margin) => `
${fontCss}
@page { size: A4; margin: ${margin}; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: 'Pretendard', 'Malgun Gothic', '맑은 고딕', 'Apple SD Gothic Neo', sans-serif; color: #111; font-size: 9pt; line-height: 1.35; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.sheet { position: relative; }
@media screen {
  body { background: #e9edeb; padding: 14px 0; }
  .sheet { width: 210mm; min-height: 297mm; margin: 0 auto; padding: ${margin}; background: #fff; box-shadow: 0 2px 10px rgba(0,0,0,.18); }
}
.watermark { position: fixed; top: 38%; left: 0; right: 0; text-align: center; font-size: 54pt; font-weight: 800; color: rgba(200, 40, 40, .10); transform: rotate(-24deg); pointer-events: none; z-index: 20; }
`;

/* ───────────────────────── 제품 견적서 ───────────────────────── */

export const PRODUCT_PDF_MARGIN = { top: '11mm', right: '11mm', bottom: '13mm', left: '11mm' };

const productCss = (fontCss) => `${commonCss(fontCss, '11mm 11mm 13mm 11mm')}
/* 내용이 한 장이면 특기사항 칸이 쪽 아래까지 채워진다 (기존 양식과 같게) */
.sheet.prod { display: flex; flex-direction: column; min-height: 271mm; padding: 0 0.4mm; }
@media screen { .sheet.prod { min-height: 297mm; padding: 11mm 11.4mm 13mm; } }
h1.title { text-align: center; margin: 1mm 0 5mm; }
h1.title span { display: inline-block; font-size: 24pt; font-weight: 800; letter-spacing: 16pt; padding: 0 0 0.6mm 16pt; border-bottom: 1.6px solid #111; line-height: 1.15; }
.top { display: flex; gap: 4mm; align-items: flex-end; }
.top .left { flex: 1 1 50%; min-width: 0; padding-bottom: 1.2mm; }
.top .right { flex: 1 1 50%; min-width: 0; }
.cust { display: flex; align-items: flex-end; border-bottom: 1.2px solid #111; padding: 0 1mm 1mm; margin-bottom: 1.8mm; }
.cust .name { flex: 1; text-align: center; font-size: 15pt; font-weight: 700; overflow-wrap: anywhere; }
.cust .hon { font-size: 9.5pt; padding: 0 0 0.8mm 2mm; white-space: nowrap; }
table.info { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 8.6pt; }
table.info th { width: 14mm; padding: 0.5mm 0 0.5mm 0.6mm; font-weight: 500; text-align: justify; text-align-last: justify; vertical-align: top; white-space: nowrap; color: #222; }
table.info td.colon { width: 4mm; padding: 0.5mm 0; text-align: center; vertical-align: top; color: #222; }
table.info td { padding: 0.5mm 0 0.5mm 0.6mm; vertical-align: top; overflow-wrap: anywhere; }
table.info td.strong { font-weight: 700; font-size: 9.2pt; }
.greet { font-size: 9.2pt; text-align: center; margin-top: 2.6mm; }
.docno { text-align: right; font-size: 8.8pt; margin: 0 0.5mm 1mm; }
.cobox { border: 1.2px solid #111; padding: 2mm 3.2mm 0; }
.slogan { text-align: right; font-size: 7.6pt; color: #222; letter-spacing: 0.2px; }
.brand { display: flex; align-items: center; justify-content: space-between; gap: 2.5mm; margin: 0.6mm 0 1.4mm; }
.brand img { height: 10.5mm; max-width: 52mm; object-fit: contain; }
.brand .cname { font-size: 17pt; font-weight: 700; letter-spacing: 0.5px; white-space: nowrap; margin-left: auto; }
.cinfo { font-size: 8.4pt; line-height: 1.5; }
.owner { border-top: 1px solid #111; margin: 1.6mm -3.2mm 0; padding: 1.2mm 3.2mm 1.3mm; font-size: 8.6pt; }
.owner b { font-weight: 600; }
.frame { flex: 1 0 auto; display: flex; flex-direction: column; margin-top: 3mm; border: 1.4px solid #111; }
.blk + .blk { border-top: 1.2px solid #111; }
.frame table { width: 100%; border-collapse: collapse; border-style: hidden; table-layout: fixed; }
table.sum td { border: 1px solid #111; padding: 1.6mm 2mm; }
table.sum td.k { text-align: center; font-weight: 600; font-size: 8.8pt; line-height: 1.25; }
table.sum td.w { text-align: center; font-weight: 600; font-size: 10pt; }
table.sum td.v { text-align: right; font-weight: 700; font-size: 11pt; white-space: nowrap; }
.itemsblk { position: relative; }
.bg-logo { position: absolute; left: 17%; top: 52%; width: 62%; transform: translateY(-50%) rotate(-22deg); opacity: 0.08; pointer-events: none; z-index: 2; }
table.items th, table.items td { border: 0.6px solid #666; padding: 0 1.5mm; height: 6.3mm; font-size: 8.6pt; overflow: hidden; }
table.items thead th { background: #e4e6e5; font-weight: 600; text-align: center; border-bottom: 1px solid #111; }
table.items tr { page-break-inside: avoid; }
table.items td.c { text-align: center; }
table.items td.r { text-align: right; white-space: nowrap; }
table.items td.name { white-space: nowrap; text-overflow: ellipsis; }
table.items tr.lv0 td.name { font-weight: 600; }
table.items td.lv1 { padding-left: 4.5mm; }
table.items tr.discount td.r { color: #b42318; }
table.items tr.subtotal td { background: #efefef; font-weight: 700; }
table.items tr.end td.lbl { text-align: center; color: #444; }
table.items tr.sum1 td { border-top: 1.2px solid #111; background: #e4e6e5; font-weight: 700; }
table.items tr.tot td { font-size: 9pt; height: 6.6mm; }
table.items tr.tot td.lbl { text-align: center; }
table.items tr.tot td.blank { background: #fff; }
table.items tr.grand td { font-weight: 800; font-size: 9.6pt; }
.closing { padding: 1.6mm 2.2mm; font-size: 8.8pt; line-height: 1.6; }
.closing .greet2 { font-weight: 700; }
.notesblk { flex: 1 0 auto; min-height: 30mm; padding: 1.6mm 2.2mm 2mm; font-size: 8.6pt; }
.notesblk h3 { font-size: 9pt; margin: 0 0 0.8mm; }
.notesblk ol { margin: 0 0 1.5mm; padding-left: 5mm; }
.notesblk li { margin: 0.3mm 0; }
.notesblk .spec { margin-top: 1.5mm; }
`;

function productInfoRows(h) {
  const rows = [
    ['견적일자', formatKoreanDate(h.quoteDate), true],
    ['받으실분', recipientText(h), true],
    ['납기', h.delivery],
    ['결제조건', h.paymentTerms],
    ['유효기간', h.validity],
  ];
  if (h.projectName) rows.push(['프로젝트', h.projectName]);
  return rows;
}

function productItemRows(calc, minRows) {
  const out = [];
  for (const r of calc.rows) {
    if (r.type === 'subtotal') {
      out.push(`<tr class="subtotal"><td colspan="2" class="c">${esc(r.label)}</td><td></td><td></td><td></td><td class="r">${formatWon(r.amount)}</td><td></td></tr>`);
      continue;
    }
    const isDiscount = r.type === 'discount';
    out.push(
      `<tr class="${esc(r.type)} lv${r.level ? 1 : 0}"><td class="c">${esc(r.no)}</td><td class="name${r.level ? ' lv1' : ''}">${esc(r.name)}</td>` +
        `<td class="c">${esc(r.spec)}</td><td class="c">${r.qty !== undefined ? qtyText(r.qty) : ''}</td>` +
        `<td class="r">${r.unitPrice !== undefined && r.unitPrice !== null && !isDiscount ? formatWon(r.unitPrice) : ''}</td>` +
        `<td class="r">${formatWon(r.amount)}</td><td class="name">${esc(r.note)}</td></tr>`,
    );
  }
  out.push('<tr class="end"><td></td><td class="lbl">이하여백</td><td></td><td></td><td></td><td></td><td></td></tr>');
  for (let i = out.length; i < minRows; i++) out.push('<tr class="blank"><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>');
  return out.join('');
}

function renderProductQuoteHtml(o) {
  const data = o.data || {};
  const company = o.company || {};
  const h = data.header || {};
  const calc = o.calc || computeQuote(data, o.vatRate ?? 10);
  const notes = allNotes(data);
  const docNo = docNoText(o);
  const tel = join([company.tel ? `TEL:${esc(company.tel)}` : '', company.fax ? `FAX:${esc(company.fax)}` : ''], '&nbsp;&nbsp;');
  const webMail = join([company.web ? esc(company.web) : '', company.email ? `e-mail:${esc(company.email)}` : ''], ' / ');
  const owner = join([h.ownerName ? `<b>${esc(h.ownerName)}</b>` : '', h.ownerPhone ? `(${esc(h.ownerPhone)})` : ''], ' ');

  const body = `<div class="sheet prod">
${o.watermark ? `<div class="watermark">${esc(o.watermark)}</div>` : ''}
<h1 class="title"><span>견적서</span></h1>
<div class="top">
  <div class="left">
    <div class="cust"><div class="name">${esc(h.customerName || '고객사')}</div><div class="hon">귀하</div></div>
    <table class="info">${productInfoRows(h)
      .map(([k, v, strong]) => `<tr><th>${esc(k)}</th><td class="colon">:</td><td class="${strong ? 'strong' : ''}">${esc(v)}</td></tr>`)
      .join('')}</table>
    <div class="greet">하기와 같이 견적합니다.</div>
  </div>
  <div class="right">
    <div class="docno">견적서번호 : ${esc(docNo)}</div>
    <div class="cobox">
      ${company.slogan ? `<div class="slogan">${esc(company.slogan)}</div>` : ''}
      <div class="brand">${logoImg(o, 'logo')}<div class="cname">${esc(company.name || '(주)셀텍')}</div></div>
      <div class="cinfo">${join([company.address ? esc(company.address) : '', tel, webMail], '<br>')}</div>
      <div class="owner">담당자 : ${owner}${h.ownerEmail ? ` · ${esc(h.ownerEmail)}` : ''}</div>
    </div>
  </div>
</div>
<div class="frame">
  <div class="blk"><table class="sum">
    <colgroup><col style="width:31.4%"><col style="width:41.6%"><col style="width:27%"></colgroup>
    <tr><td class="k">견적 합계<br>(VAT별도)</td><td class="w">일금 ${koreanAmountWords(calc.supply)}원정</td><td class="v">(₩ ${formatWon(calc.supply)})</td></tr>
  </table></div>
  <div class="blk itemsblk">
    ${o.logoSrc ? `<img class="bg-logo" src="${esc(o.logoSrc)}" alt="">` : ''}
    <table class="items">
      <colgroup><col style="width:6.9%"><col style="width:24.5%"><col style="width:7.3%"><col style="width:6.9%"><col style="width:14.2%"><col style="width:13.2%"><col style="width:27%"></colgroup>
      <thead><tr><th>No</th><th>품목</th><th>규격</th><th>수량</th><th>단가</th><th>공급가</th><th>비고</th></tr></thead>
      <tbody>${productItemRows(calc, o.minRows ?? 16)}
        <tr class="tot sum1"><td colspan="5" class="lbl">합&nbsp;&nbsp;&nbsp;&nbsp;계</td><td class="r">${formatWon(calc.supply)}</td><td rowspan="3" class="blank"></td></tr>
        <tr class="tot"><td colspan="5" class="lbl">부가세 (${esc(calc.vatRate)}%)</td><td class="r">${formatWon(calc.vat)}</td></tr>
        <tr class="tot grand"><td colspan="5" class="lbl">총액 (VAT 포함)</td><td class="r">${formatWon(calc.total)}</td></tr>
      </tbody>
    </table>
  </div>
  <div class="blk closing">
    <div class="greet2">귀사의 일익 번창하심을 기원합니다.</div>
    ${company.bankAccount ? `<div>입금계좌번호 : ${esc(company.bankAccount)}</div>` : ''}
  </div>
  <div class="blk notesblk">
    <h3>[특기사항]</h3>
    ${notes.length ? `<ol>${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ol>` : ''}
    ${h.customSpec ? `<div class="spec"><h3>[고객 맞춤 제작 사양]</h3>${nl2br(h.customSpec)}</div>` : ''}
  </div>
</div>
</div>`;
  return docShell(`견적서 ${docNo}`, productCss(o.fontCss || ''), body);
}

/* ───────────────────────── AS 견적서 · 기술지원 내역서 (1쪽 양식) ───────────────────────── */

export const SERVICE_PDF_MARGIN = { top: '11mm', right: '13mm', bottom: '13mm', left: '13mm' };

const serviceCss = (fontCss) => `${commonCss(fontCss, '11mm 13mm 13mm 13mm')}
:root { --teal: #0f7c7a; --navy: #17324d; --lab: #eaf1f4; --line: #d2dbe2; --zebra: #f5f8fa; --muted: #5b6b78; }
body { color: #1f2a33; font-size: 8.6pt; }
.as-head { display: flex; align-items: center; gap: 3mm; padding-bottom: 2mm; border-bottom: 1.6px solid var(--teal); }
.as-head img { height: 8mm; max-width: 40mm; object-fit: contain; }
.as-head .co { font-size: 12pt; font-weight: 800; color: var(--teal); letter-spacing: 0.5px; }
.as-head .sep { color: #9aa7b1; }
.as-head .ref { font-size: 8pt; color: var(--muted); }
.kicker { margin-top: 4.5mm; font-size: 8.4pt; font-weight: 700; color: var(--teal); letter-spacing: 0.3px; }
h1.as-title { margin: 0.8mm 0 0; font-size: 22pt; font-weight: 800; color: var(--navy); letter-spacing: -0.3px; line-height: 1.2; }
.as-sub { margin: 1mm 0 3.5mm; color: var(--muted); font-size: 8.8pt; }
table.kv, table.grid { width: 100%; border-collapse: collapse; table-layout: fixed; }
table.kv th, table.kv td, table.grid td { border: 0.6px solid var(--line); padding: 1.5mm 2mm; vertical-align: middle; overflow-wrap: anywhere; }
table.kv th { background: var(--lab); text-align: left; font-weight: 700; color: #22313d; }
table.kv td.num { text-align: right; white-space: nowrap; }
table.kv td.total { font-weight: 800; font-size: 10pt; color: var(--navy); }
table.kv td.total small { display: block; font-weight: 500; font-size: 7.6pt; color: var(--muted); }
h2.sec { display: flex; align-items: baseline; gap: 2mm; margin: 4.2mm 0 1.8mm; font-size: 11pt; font-weight: 800; color: var(--teal); page-break-after: avoid; }
table.grid thead th { background: var(--navy); color: #fff; font-weight: 700; padding: 1.8mm 2mm; border: 0.6px solid var(--navy); text-align: center; }
table.grid tbody tr:nth-child(even) td { background: var(--zebra); }
table.grid tr { page-break-inside: avoid; }
table.grid td.c { text-align: center; }
table.grid td.r { text-align: right; white-space: nowrap; }
table.grid td.k { font-weight: 600; color: #22313d; }
table.grid td .sub { display: block; font-size: 7.6pt; color: var(--muted); }
table.grid tr.minus td.r { color: #b42318; }
table.grid td.empty { text-align: center; color: var(--muted); }
.tag { display: inline-block; margin-left: 1.2mm; padding: 0 1.2mm; border-radius: 2px; background: #e3f1ee; color: var(--teal); font-size: 7.2pt; font-weight: 700; vertical-align: 1px; }
.basis { margin: 1.2mm 0 2mm; font-size: 7.8pt; color: var(--muted); }
.stamp { color: #9aa7b1; text-align: right; }
.closing-as { margin-top: 2.6mm; font-size: 8.2pt; color: var(--muted); }
/* 기술지원 내역서 — 짧은 내용이면 한 장에 들어가도록 간격을 줄인다 */
.detail h2.sec { margin: 3mm 0 1.2mm; font-size: 10.5pt; }
.detail .as-sub { margin-bottom: 2.6mm; }
.detail table.kv th, .detail table.kv td, .detail table.grid td { padding: 1.2mm 2mm; }
.detail table.grid thead th { padding: 1.4mm 2mm; }
.box { border: 0.6px solid var(--line); padding: 1.6mm 2.4mm; min-height: 7mm; }
.box .none { color: #9aa7b1; }
.issuer { display: flex; align-items: center; justify-content: flex-end; gap: 3mm; margin-top: 5mm; padding-top: 2.2mm; border-top: 0.6px solid var(--line); font-size: 8.2pt; color: var(--muted); }
.issuer img { height: 6.5mm; max-width: 32mm; object-fit: contain; }
.section { page-break-inside: avoid; }
`;

const CATEGORY_SHORT = { parts: '교체 부품', labor: '인건비', travel: '출장비', freight: '운송비', repair: '수리비', consumable: '소모품', outsourcing: '외주 작업', etc: '기타' };

const asHeader = (o, company, label) =>
  `<header class="as-head">${o.logoSrc ? logoImg(o) : `<span class="co">${esc(company.name || 'SELTEC')}</span>`}<span class="sep">|</span><span class="ref">${label}</span></header>`;

const kvRow = (a, b) => `<tr><th>${esc(a[0])}</th><td>${a[1] ?? ''}</td><th>${esc(b[0])}</th><td>${b[1] ?? ''}</td></tr>`;
const kvCols = '<colgroup><col style="width:17%"><col style="width:35%"><col style="width:16%"><col style="width:32%"></colgroup>';

/** 줄 단위 요약: 내역서를 첨부할 때만 앞쪽 n줄만 견적서에 싣고 나머지는 내역서로 넘긴다 */
function summarizeLines(text, attach, n = 4) {
  const lines = String(text || '').split('\n').map((s) => s.trim()).filter(Boolean);
  if (!attach || lines.length <= n) return lines.map(esc).join('<br>');
  return `${lines.slice(0, n).map(esc).join('<br>')}<br><span class="sub">외 ${lines.length - n}건 · 상세 내용은 별첨 「기술지원 내역서」 참조</span>`;
}

function summarizeText(text, attach, max = 110) {
  const s = String(text || '').replace(/\s*\n\s*/g, ' / ').trim();
  if (!attach || s.length <= max) return esc(s);
  return `${esc(s.slice(0, max))}… <span class="sub">(별첨 내역서 참조)</span>`;
}

function warrantyText(eq) {
  if (eq.warrantyApplied) return join(['보증 적용', eq.warrantyEnd ? `(보증기간 ${eq.warrantyEnd}까지)` : '', eq.warrantyNote], ' ');
  if (eq.warrantyEnd) return join([`보증기간 ${eq.warrantyEnd}까지 (보증 미적용)`, eq.warrantyNote], ' ');
  return eq.warrantyNote || '';
}

function renderServiceQuoteHtml(o) {
  const data = o.data || {};
  const company = o.company || {};
  const h = data.header || {};
  const eq = data.equipment || {};
  const t = data.tech || {};
  const calc = o.calc || computeQuote(data, o.vatRate ?? 10);
  const attach = Boolean(data.techDetail?.attach);
  const docNo = docNoText(o);
  const free = FREE_SERVICE_TYPES.includes(data.serviceType) && calc.supply === 0;

  // 01 작업 및 비용 내역 — 비용 분류 순서대로 번호를 매긴다
  let no = 0;
  const costRows = [];
  for (const cat of calc.categories || []) {
    for (const l of cat.lines) {
      no += 1;
      const minus = l.kind === 'discount';
      const unit = minus ? -Math.abs(toNumber(l.unitPrice)) : toNumber(l.unitPrice);
      costRows.push(
        `<tr class="${minus ? 'minus' : ''}"><td class="c">${no}</td><td class="c">${esc(CATEGORY_SHORT[cat.key] || cat.label)}</td>` +
          `<td>${esc(l.name)}${l.covered ? '<span class="tag">보증/무상</span>' : ''}${l.note ? `<span class="sub">${esc(l.note)}</span>` : ''}</td>` +
          `<td class="c">${join([qtyText(l.qty), esc(l.spec)], ' ')}</td><td class="r">${formatWon(unit)}</td><td class="r">${formatWon(l.amount)}</td></tr>`,
      );
    }
  }
  if (calc.covered) costRows.push(`<tr class="minus"><td></td><td class="c">차감</td><td>보증/무상 적용 항목 차감</td><td></td><td></td><td class="r">-${formatWon(calc.covered)}</td></tr>`);
  if (calc.extraDiscount) costRows.push(`<tr class="minus"><td></td><td class="c">할인</td><td>${esc(data.extraDiscountLabel || '특별 할인')}</td><td></td><td></td><td class="r">-${formatWon(calc.extraDiscount)}</td></tr>`);
  if (!costRows.length) costRows.push(`<tr><td colspan="6" class="empty">청구 비용 없음${free ? ` (${esc(data.serviceType)})` : ''}</td></tr>`);

  const basis = join(['단가·금액은 부가세 별도 금액입니다', calc.covered ? `보증/무상 적용 항목 ₩${formatWon(calc.covered)} 차감` : '', free ? `${esc(data.serviceType)} 처리` : ''], ' · ');

  // 02 작업 범위 및 조건
  const schedule = join([t.visitDate ? `방문 예정 ${esc(t.visitDate)}` : '', t.workHours ? `예상 작업 ${esc(t.workHours)}시간` : '', h.delivery ? `작업 기간 ${esc(h.delivery)}` : '', t.engineer ? `담당 엔지니어 ${esc(t.engineer)}` : ''], ' · ') || '견적 승인 후 협의';
  const notes = allNotes(data);
  const condRows = [
    ['작업 범위', summarizeLines(t.workScope, attach) || '<span class="sub">현장 점검 후 확정</span>'],
    ['예정 일정 / 소요시간', schedule],
    ['결제 조건', esc(h.paymentTerms)],
    ['보증 / 추가 비용', join([esc(warrantyText(eq)), '현장 확인 결과 추가 작업 발생 시 별도 협의'], ' · ')],
  ];
  if (notes.length) condRows.push(['특기사항', notes.map((n, i) => `${i + 1}. ${esc(n)}`).join('<br>')]);

  const ownerLine = join([h.ownerName ? esc(h.ownerName) : '', h.ownerPhone ? esc(h.ownerPhone) : '', h.ownerEmail ? esc(h.ownerEmail) : ''], ' · ');
  const nowrap = (x) => `<span style="white-space:nowrap">${x}</span>`;
  const coContact = join([join([company.tel ? nowrap(`TEL ${esc(company.tel)}`) : '', company.fax ? nowrap(`FAX ${esc(company.fax)}`) : ''], ' · '), company.email ? esc(company.email) : ''], '<br>');

  const body = `<div class="sheet as">
${o.watermark ? `<div class="watermark">${esc(o.watermark)}</div>` : ''}
${asHeader(o, company, `AS 견적 · 견적번호 ${esc(docNo)}`)}
<div class="kicker">SERVICE &amp; MAINTENANCE QUOTATION</div>
<h1 class="as-title">AS 견적서</h1>
<div class="as-sub">설비 점검 · 수리 · 부품 교체 및 유지보수</div>
<table class="kv">${kvCols}
  ${kvRow(['고객사 / 현장', esc(join([h.customerName, h.siteName], ' / '))], ['견적일자', esc(h.quoteDate)])}
  ${kvRow(['고객 담당자', esc(join([join([h.contactName, h.contactTitle], ' '), h.contactDept, h.contactEmail], ' / '))], ['견적번호', esc(docNo)])}
  ${kvRow(['대상 설비', esc(join([eq.model, eq.serialNo ? `S/N ${eq.serialNo}` : '', eq.installDate ? `설치 ${eq.installDate}` : ''], ' / '))], ['유효기간', esc(h.validity)])}
  ${kvRow(['요청 / 증상', summarizeText(join([t.request, t.symptom], ' / '), attach)], ['AS 구분', esc(join([data.serviceType, eq.warrantyApplied ? '보증 적용' : '', h.asReceiptNo ? `접수 ${h.asReceiptNo}` : ''], ' · '))])}
</table>

<h2 class="sec"><span>01</span>작업 및 비용 내역</h2>
<table class="grid costs">
  <colgroup><col style="width:7%"><col style="width:11%"><col style="width:40%"><col style="width:12%"><col style="width:14%"><col style="width:16%"></colgroup>
  <thead><tr><th>No.</th><th>구분</th><th>작업 / 부품 내역</th><th>수량·단위</th><th>단가 (원)</th><th>금액 (원)</th></tr></thead>
  <tbody>${costRows.join('')}</tbody>
</table>
<div class="basis">금액 산정 기준: ${basis}</div>
<table class="kv amt"><colgroup><col style="width:22%"><col style="width:30%"><col style="width:20%"><col style="width:28%"></colgroup>
  <tr><th>공급가액</th><td class="num">${formatWon(calc.supply)} 원</td><th>부가세 (${esc(calc.vatRate)}%)</th><td class="num">${formatWon(calc.vat)} 원</td></tr>
  <tr><th>견적 합계 (VAT 포함)</th><td class="num total">${formatWon(calc.total)} 원<small>일금 ${koreanAmountWords(calc.total)}원정${free ? ' (무상)' : ''}</small></td><th>통화</th><td>KRW</td></tr>
</table>

<h2 class="sec"><span>02</span>작업 범위 및 조건</h2>
<table class="grid cond">
  <colgroup><col style="width:24%"><col style="width:76%"></colgroup>
  <thead><tr><th>항목</th><th>제안 조건</th></tr></thead>
  <tbody>${condRows.map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td>${v}</td></tr>`).join('')}</tbody>
</table>

<h2 class="sec"><span>03</span>공급자 및 문의</h2>
<table class="kv">${kvCols}
  ${kvRow(['공급자', esc(company.name || '(주)셀텍')], ['사업자번호', esc(company.bizNo)])}
  ${kvRow(['주소', esc(company.address)], ['대표자', esc(company.ceo)])}
  ${kvRow(['대표 연락처', coContact], ['입금계좌', esc(company.bankAccount)])}
  ${kvRow(['견적 담당자', ownerLine], ['발행 승인', '<div class="stamp">(인)</div>'])}
</table>
<div class="closing-as">견적 검토 후 작업 승인 및 방문 가능 일정을 회신하여 주시기 바랍니다.</div>
</div>`;
  return docShell(`AS 견적서 ${docNo}`, serviceCss(o.fontCss || ''), body);
}

/** AS 기술지원 내역서 (견적서 1장에 다 싣지 못하는 상세 내용을 별도 첨부) */
export function renderTechDetailHtml(o) {
  const data = o.data || {};
  const company = o.company || {};
  const h = data.header || {};
  const eq = data.equipment || {};
  const t = data.tech || {};
  const calc = o.calc || computeQuote(data, o.vatRate ?? 10);
  const docNo = docNoText(o);
  const parts = (data.costs || []).filter((c) => c.category === 'parts');
  const history = data.history || [];
  let n = 0;
  const sec = (title) => `<h2 class="sec"><span>${String(++n).padStart(2, '0')}</span>${esc(title)}</h2>`;
  const box = (title, text) => `<div class="section">${sec(title)}<div class="box">${text ? nl2br(text) : '<span class="none">-</span>'}</div></div>`;
  const body = `<div class="sheet as detail">
${o.watermark ? `<div class="watermark">${esc(o.watermark)}</div>` : ''}
${asHeader(o, company, `기술지원 내역서 · 관련 견적서 ${esc(docNo)}`)}
<div class="kicker">TECHNICAL SERVICE REPORT</div>
<h1 class="as-title">기술지원 내역서</h1>
<div class="as-sub">AS 견적서 별첨 · 점검 결과 및 작업 범위 상세</div>
<table class="kv">${kvCols}
  ${kvRow(['고객사', esc(h.customerName)], ['고객 담당자', esc(join([h.contactName, h.contactTitle], ' '))])}
  ${kvRow(['설치 사업장', `${esc(h.siteName)}${h.siteAddress ? `<br><span style="color:#5b6b78">${esc(h.siteAddress)}</span>` : ''}`], ['AS 접수번호', esc(h.asReceiptNo)])}
  ${kvRow(['대상 장비', esc(eq.model)], ['제조번호', esc(eq.serialNo)])}
  ${kvRow(['장비 설치일', esc(eq.installDate)], ['보증기간', esc(join([eq.warrantyEnd ? `${eq.warrantyEnd}까지` : '', eq.warrantyApplied ? '(보증 적용)' : eq.warrantyEnd ? '(보증 미적용)' : ''], ' '))])}
  ${kvRow(['업무 구분', esc(data.serviceType)], ['방문 예정일', esc(t.visitDate)])}
  ${kvRow(['기술지원 담당', esc(t.engineer)], ['예상 작업시간', t.workHours ? `${esc(t.workHours)}시간` : ''])}
</table>
${box('고객 요청사항', t.request)}
${box('고장 및 이상 증상', t.symptom)}
${box(t.causeConfirmed ? '확인된 원인' : '예상 원인', t.cause)}
${box('현장 점검 내용', t.inspection)}
${box('예상 작업 범위', t.workScope)}
<div class="section">${sec('교체 예정 부품')}
<table class="grid"><colgroup><col style="width:38%"><col style="width:18%"><col style="width:12%"><col style="width:32%"></colgroup>
<thead><tr><th>부품명</th><th>규격</th><th>수량</th><th>비고</th></tr></thead><tbody>
${parts.length ? parts.map((p) => `<tr><td>${esc(p.name)}</td><td class="c">${esc(p.spec)}</td><td class="c">${qtyText(p.qty)}</td><td>${esc(p.note)}</td></tr>`).join('') : '<tr><td colspan="4" class="empty">교체 예정 부품 없음</td></tr>'}
</tbody></table>${t.partsNote ? `<div class="box" style="margin-top:1.5mm">${nl2br(t.partsNote)}</div>` : ''}</div>
<div class="section">${sec('이전 AS 이력')}
<table class="grid"><colgroup><col style="width:18%"><col style="width:22%"><col style="width:44%"><col style="width:16%"></colgroup>
<thead><tr><th>일자</th><th>접수번호</th><th>내용</th><th>상태</th></tr></thead><tbody>
${history.length ? history.map((x) => `<tr><td class="c">${esc(x.date)}</td><td class="c">${esc(x.receiptNo)}</td><td>${esc(x.summary)}</td><td class="c">${esc(x.status)}</td></tr>`).join('') : '<tr><td colspan="4" class="empty">이전 이력 없음</td></tr>'}
</tbody></table></div>
<div class="section">${sec('비용 요약 (VAT 별도)')}
<table class="kv"><colgroup><col style="width:30%"><col style="width:70%"></colgroup>
${(calc.categories || []).map((c) => `<tr><th>${esc(c.label)}</th><td class="num">₩ ${formatWon(c.subtotal)}</td></tr>`).join('')}
${calc.covered ? `<tr><th>보증/무상 차감</th><td class="num">-₩ ${formatWon(calc.covered)}</td></tr>` : ''}
<tr><th>합계</th><td class="num total">₩ ${formatWon(calc.supply)}</td></tr></table></div>
<div class="issuer">${logoImg(o)}<div><b>${esc(company.name || '(주)셀텍')}</b>${company.tel ? ` · TEL ${esc(company.tel)}` : ''}${company.email ? ` · ${esc(company.email)}` : ''}</div></div>
</div>`;
  return docShell(`기술지원 내역서 ${docNo}`, serviceCss(o.fontCss || ''), body);
}

/** 내역서 별도 첨부가 필요한지 (AS 견적서 1장을 넘길 가능성) */
export function techDetailRecommended(data) {
  const t = data?.tech || {};
  const text = [t.request, t.symptom, t.cause, t.inspection, t.workScope, t.partsNote].filter(Boolean).join('\n');
  const lines = text.split('\n').length;
  return text.length > 500 || lines > 12 || (data?.costs || []).length > 10;
}
