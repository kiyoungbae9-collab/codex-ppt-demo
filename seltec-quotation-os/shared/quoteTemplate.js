// 셀텍 공식 견적서 템플릿 (A4) — 화면 미리보기와 PDF 발행이 같은 HTML 을 사용한다.
// 기존 Excel 견적서의 매크로 버튼은 포함하지 않는다.
import { computeQuote, formatKoreanDate, formatWon, koreanAmountWords } from './calc.js';
import { FREE_SERVICE_TYPES } from './constants.js';

export const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const nl2br = (v) => esc(v).replace(/\n/g, '<br>');

export const DEFAULT_LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 64"><path d="M8 44 C40 18 112 8 150 22 C112 12 52 22 20 44 Z" fill="#2f9a40"/><ellipse cx="72" cy="38" rx="64" ry="15" fill="none" stroke="#2f9a40" stroke-width="3.4" transform="rotate(-7 72 38)"/><text x="84" y="47" font-family="Arial, Helvetica, sans-serif" font-weight="800" font-style="italic" font-size="34" letter-spacing="-1" fill="#1d6a2b">SELTEC</text></svg>`;

export const DEFAULT_LOGO_DATA_URI = `data:image/svg+xml;base64,${typeof btoa === 'function' ? btoa(DEFAULT_LOGO_SVG) : Buffer.from(DEFAULT_LOGO_SVG).toString('base64')}`;

/** 웹 폰트(Pretendard) @font-face. base 는 '/fonts/' 같은 URL 접두사, 또는 weight→dataURI 맵 */
export function fontFaceCss(src) {
  const weights = { 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold' };
  return Object.entries(weights)
    .map(([w, name]) => {
      const url = typeof src === 'string' ? `${src}Pretendard-${name}.woff2` : src?.[w];
      return url ? `@font-face{font-family:'Pretendard';font-weight:${w};font-style:normal;src:url('${url}') format('woff2');}` : '';
    })
    .join('');
}

/** AS 견적 특이사항 자동 문구 (대상 장비 / 작업 범위 / 기술지원 조건) */
export function serviceAutoNotes(data) {
  if (data?.businessType !== 'SERVICE') return [];
  const flags = { equipment: true, scope: true, conditions: true, detail: true, ...(data.autoNoteFlags || {}) };
  const eq = data.equipment || {};
  const t = data.tech || {};
  const out = [];
  if (flags.equipment && (eq.model || eq.serialNo)) {
    const parts = [eq.model, eq.serialNo ? `S/N ${eq.serialNo}` : '', eq.installDate ? `설치일 ${eq.installDate}` : ''].filter(Boolean);
    out.push(`대상 장비: ${parts.join(', ')}`);
  }
  if (flags.scope && t.workScope) {
    const first = String(t.workScope).split('\n').map((s) => s.trim()).filter(Boolean);
    const summary = first.slice(0, 2).join(' / ');
    out.push(`작업 범위: ${summary}${first.length > 2 ? ' 외' : ''}`);
  }
  if (flags.conditions) {
    const cond = [];
    if (data.serviceType) cond.push(`구분 ${data.serviceType}`);
    if (eq.warrantyApplied) cond.push('보증 적용');
    else if (eq.warrantyEnd) cond.push(`보증기간 ${eq.warrantyEnd}까지${eq.warrantyApplied === false ? '(미적용)' : ''}`);
    if (t.workHours) cond.push(`예상 작업시간 ${t.workHours}시간`);
    if (t.visitDate) cond.push(`방문 예정일 ${t.visitDate}`);
    cond.push('현장 확인 결과 추가 작업 발생 시 별도 협의');
    out.push(`기술지원 조건: ${cond.join(', ')}`);
  }
  if (flags.detail && data.techDetail?.attach) out.push('상세 점검 결과 및 작업 범위는 별첨 「기술지원 내역서」를 참조 바랍니다.');
  return out;
}

export function allNotes(data) {
  return [...serviceAutoNotes(data), ...(data?.notes || []).map((s) => String(s).trim()).filter(Boolean)];
}

const baseCss = (fontCss) => `
${fontCss}
@page { size: A4; margin: 11mm 11mm 13mm 11mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: 'Pretendard', 'Malgun Gothic', '맑은 고딕', 'Apple SD Gothic Neo', sans-serif; color: #111; font-size: 9.2pt; line-height: 1.35; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
@media screen {
  body { background: #e9edeb; padding: 14px 0; }
  .sheet { width: 210mm; min-height: 297mm; margin: 0 auto; padding: 11mm; background: #fff; box-shadow: 0 2px 10px rgba(0,0,0,.18); }
}
.sheet { position: relative; }
.watermark { position: fixed; top: 38%; left: 0; right: 0; text-align: center; font-size: 54pt; font-weight: 800; color: rgba(200, 40, 40, .10); transform: rotate(-24deg); pointer-events: none; z-index: 5; }
h1.title { text-align: center; font-size: 25pt; font-weight: 800; letter-spacing: 22pt; margin: 2mm 0 0; padding-left: 22pt; }
.title-line { width: 64mm; margin: 1.2mm auto 0; border-top: 1.6px solid #111; border-bottom: 0.6px solid #111; height: 2.2px; }
.subtitle { text-align: center; font-size: 9pt; color: #333; margin-top: 1.5mm; }
.docno { text-align: right; font-size: 9.5pt; margin: 2mm 1mm 1.5mm; text-decoration: underline; text-underline-offset: 2px; }
.head { display: flex; gap: 3mm; align-items: stretch; }
.head .left { flex: 1 1 52%; display: flex; flex-direction: column; justify-content: space-between; }
.head .right { flex: 1 1 48%; border: 1px solid #111; padding: 2mm 3mm; }
.cust { display: flex; align-items: flex-end; border-bottom: 1.4px solid #111; padding: 0 1mm 1mm; margin-bottom: 1.5mm; }
.cust .name { flex: 1; font-size: 15pt; font-weight: 700; text-align: center; }
.cust .hon { font-size: 10pt; padding-bottom: 1mm; }
.cust-contact { font-size: 8.4pt; color: #333; text-align: center; margin: -0.5mm 0 1.2mm; }
.info { width: 100%; border-collapse: collapse; font-size: 8.6pt; }
.info th { text-align: left; font-weight: 500; white-space: nowrap; width: 18mm; padding: 0.55mm 0; vertical-align: top; text-align-last: justify; }
.info td { padding: 0.55mm 0 0.55mm 2mm; vertical-align: top; }
.info td.hl { background: #fff7c2; }
.info td.colon { width: 2mm; padding: 0.55mm 0; }
.greet { font-size: 9.5pt; padding: 2mm 0 0 1mm; }
.slogan { text-align: center; font-size: 7.6pt; color: #222; margin-bottom: 0.8mm; }
.brand { display: flex; align-items: center; gap: 2.5mm; margin-bottom: 1.2mm; }
.brand img { height: 11mm; max-width: 40mm; object-fit: contain; }
.brand .cname { font-size: 17pt; font-weight: 700; letter-spacing: 1px; }
.cinfo { font-size: 8.3pt; line-height: 1.45; }
.owner { border-top: 1px solid #111; margin: 1.6mm -3mm 0; padding: 1.2mm 3mm 0; font-size: 8.5pt; }
table.sum { width: 100%; border-collapse: collapse; margin-top: 3mm; border: 1.4px solid #111; }
table.sum td { border: 1px solid #111; padding: 2mm 2mm; font-size: 10pt; }
table.sum td.k { width: 30mm; text-align: center; font-weight: 600; font-size: 9pt; line-height: 1.25; }
table.sum td.w { text-align: center; font-weight: 600; }
table.sum td.v { width: 46mm; text-align: right; font-weight: 700; font-size: 11pt; white-space: nowrap; }
table.items { width: 100%; border-collapse: collapse; margin-top: 2mm; border: 1.4px solid #111; table-layout: fixed; }
table.items th, table.items td { border: 0.6px solid #555; padding: 0 1.4mm; height: 6.1mm; font-size: 8.6pt; overflow: hidden; }
table.items thead th { background: #f1f3f2; font-weight: 600; border-bottom: 1.2px solid #111; text-align: center; }
table.items tr { page-break-inside: avoid; }
table.items td.c { text-align: center; }
table.items td.r { text-align: right; white-space: nowrap; }
table.items td.lv1 { padding-left: 4.5mm; }
table.items tr.subtotal td { font-weight: 600; }
table.items tr.subtotal td.lbl { text-align: center; }
table.items tr.group td.name { font-weight: 700; }
table.items tr.end td.lbl { text-align: center; color: #333; }
table.items tr.total td { border-top: 1.4px solid #111; font-weight: 700; font-size: 10pt; height: 7.4mm; }
table.items tr.total td.lbl { text-align: center; letter-spacing: 10pt; }
.notes { margin-top: 3mm; font-size: 8.6pt; page-break-inside: avoid; }
.notes h3 { font-size: 9.4pt; margin: 0 0 1mm; }
.notes ol { margin: 0; padding-left: 6mm; }
.notes li { margin: 0.4mm 0; }
.custom-spec { margin-top: 2.5mm; font-size: 8.6pt; border: 0.6px solid #777; padding: 1.6mm 2.2mm; page-break-inside: avoid; }
.custom-spec h3 { font-size: 9pt; margin: 0 0 0.8mm; }
.vatline { text-align: right; font-size: 8.4pt; margin-top: 1.2mm; color: #222; }
/* 기술지원 내역서 */
.td-table { width: 100%; border-collapse: collapse; margin-top: 3mm; }
.td-table th, .td-table td { border: 0.6px solid #555; padding: 1.4mm 2mm; font-size: 8.8pt; vertical-align: top; }
.td-table th { background: #f1f3f2; width: 30mm; text-align: left; font-weight: 600; }
.section { margin-top: 4mm; page-break-inside: avoid; }
.section h2 { font-size: 10.5pt; margin: 0 0 1.5mm; padding-left: 2mm; border-left: 3px solid #1f7a3a; }
.section .box { border: 0.6px solid #777; padding: 2mm 2.5mm; font-size: 9pt; min-height: 8mm; white-space: normal; }
`;

function infoRows(data) {
  const h = data.header || {};
  const rows = [['견적일자', formatKoreanDate(h.quoteDate), true]];
  if (data.businessType === 'SERVICE') {
    const eq = data.equipment || {};
    if (h.asReceiptNo) rows.push(['AS 접수번호', h.asReceiptNo]);
    if (eq.model) rows.push(['대상 장비', [eq.model, eq.serialNo ? `S/N ${eq.serialNo}` : ''].filter(Boolean).join(' / ')]);
    if (h.siteName) rows.push(['설치 사업장', h.siteName]);
    rows.push(['구    분', [data.serviceType, eq.warrantyApplied ? '보증 적용' : ''].filter(Boolean).join(' · ')]);
    if (data.tech?.visitDate) rows.push(['방문 예정', formatKoreanDate(data.tech.visitDate)]);
    if (h.delivery) rows.push(['작업 기간', h.delivery]);
  } else {
    rows.push(['납    기', h.delivery]);
  }
  rows.push(['결제조건', h.paymentTerms]);
  rows.push(['유효기간', h.validity]);
  if (h.projectName) rows.push(['프로젝트', h.projectName]);
  return rows;
}

function itemRowsHtml(calc, minRows) {
  const out = [];
  const qtyText = (q) => (q === '' || q === null || q === undefined ? '' : esc(Number(q).toLocaleString('ko-KR', { maximumFractionDigits: 2 })));
  for (const r of calc.rows) {
    if (r.type === 'subtotal') {
      out.push(`<tr class="subtotal"><td></td><td class="lbl">${esc(r.label)}</td><td></td><td></td><td></td><td class="r">${formatWon(r.amount)}</td><td></td></tr>`);
    } else if (r.type === 'group') {
      out.push(`<tr class="group"><td class="c">${esc(r.no)}</td><td class="name">${esc(r.name)}</td><td></td><td></td><td></td><td></td><td></td></tr>`);
    } else {
      out.push(
        `<tr class="${r.type}"><td class="c">${esc(r.no)}</td><td class="name ${r.level ? 'lv1' : ''}">${esc(r.name)}</td>` +
          `<td class="c">${esc(r.spec)}</td><td class="c">${r.qty !== undefined ? qtyText(r.qty) : ''}</td>` +
          `<td class="r">${r.unitPrice !== undefined && r.unitPrice !== null && r.type !== 'discount' ? formatWon(r.unitPrice) : ''}</td>` +
          `<td class="r">${formatWon(r.amount)}</td><td>${esc(r.note)}</td></tr>`,
      );
    }
  }
  out.push('<tr class="end"><td></td><td class="lbl">이하여백</td><td></td><td></td><td></td><td></td><td></td></tr>');
  const blanks = Math.max(0, minRows - out.length);
  for (let i = 0; i < blanks; i++) out.push('<tr class="blank"><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>');
  return out.join('');
}

/**
 * 공식 견적서 HTML
 * @param {object} o { company, quoteNo, versionLabel, data, vatRate, logoSrc, fontCss, watermark, minRows }
 */
export function renderQuoteHtml(o) {
  const data = o.data || {};
  const company = o.company || {};
  const h = data.header || {};
  const calc = o.calc || computeQuote(data, o.vatRate ?? 10);
  const isService = data.businessType === 'SERVICE';
  const notes = allNotes(data);
  const docNo = [o.quoteNo || '(발행 시 부여)', o.versionLabel].filter(Boolean).join(' ');
  const contactLine = [h.contactName, h.contactTitle].filter(Boolean).join(' ');
  const freeNote = isService && FREE_SERVICE_TYPES.includes(data.serviceType) && calc.supply === 0 ? ' (무상)' : '';

  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>견적서 ${esc(docNo)}</title><style>${baseCss(o.fontCss || '')}</style></head>
<body><div class="sheet">
${o.watermark ? `<div class="watermark">${esc(o.watermark)}</div>` : ''}
<h1 class="title">견적서</h1><div class="title-line"></div>
${isService ? '<div class="subtitle">AS · 기술지원</div>' : ''}
<div class="docno">견적서번호 : ${esc(docNo)}</div>
<div class="head">
  <div class="left">
    <div>
      <div class="cust"><div class="name">${esc(h.customerName || '고객사')}</div><div class="hon">귀하</div></div>
      ${contactLine ? `<div class="cust-contact">수신: ${esc(contactLine)}${h.contactDept ? ` (${esc(h.contactDept)})` : ''}</div>` : ''}
      <table class="info">${infoRows(data)
        .map(([k, v, hl]) => `<tr><th>${esc(k)}</th><td class="colon">:</td><td class="${hl ? 'hl' : ''}">${esc(v)}</td></tr>`)
        .join('')}</table>
    </div>
    <div class="greet">하기와 같이 견적합니다.</div>
  </div>
  <div class="right">
    ${company.slogan ? `<div class="slogan">${esc(company.slogan)}</div>` : ''}
    <div class="brand"><img src="${esc(o.logoSrc || DEFAULT_LOGO_DATA_URI)}" alt=""><div class="cname">${esc(company.name || '(주)셀텍')}</div></div>
    <div class="cinfo">
      ${company.address ? `${esc(company.address)}<br>` : ''}
      ${[company.tel ? `TEL:${esc(company.tel)}` : '', company.fax ? `FAX:${esc(company.fax)}` : ''].filter(Boolean).join('&nbsp;&nbsp;')}<br>
      ${[company.web ? esc(company.web) : '', company.email ? `e-mail:${esc(company.email)}` : ''].filter(Boolean).join(' / ')}
    </div>
    <div class="owner">담당자 : ${esc(h.ownerName || '')}${h.ownerEmail ? `(${esc(h.ownerEmail)})` : ''}${h.ownerPhone ? ` ${esc(h.ownerPhone)}` : ''}</div>
  </div>
</div>
<table class="sum"><tr>
  <td class="k">견적 합계<br>(VAT별도)</td>
  <td class="w">일금 ${koreanAmountWords(calc.supply)}원정${freeNote}</td>
  <td class="v">(₩ ${formatWon(calc.supply)})</td>
</tr></table>
<table class="items">
  <colgroup><col style="width:7%"><col style="width:29%"><col style="width:7%"><col style="width:6%"><col style="width:13%"><col style="width:14%"><col style="width:24%"></colgroup>
  <thead><tr><th>No.</th><th>품목</th><th>규격</th><th>수량</th><th>단가</th><th>공급가</th><th>비고</th></tr></thead>
  <tbody>${itemRowsHtml(calc, o.minRows ?? 16)}
  <tr class="total"><td colspan="4" class="lbl">합계</td><td class="c">₩</td><td class="r">${formatWon(calc.supply)}</td><td></td></tr>
  </tbody>
</table>
<div class="vatline">부가세(${calc.vatRate}%) ₩ ${formatWon(calc.vat)} · 총액(VAT 포함) ₩ ${formatWon(calc.total)}</div>
${h.customSpec ? `<div class="custom-spec"><h3>[고객 맞춤 제작 사양]</h3>${nl2br(h.customSpec)}</div>` : ''}
${notes.length ? `<div class="notes"><h3>[특기사항]</h3><ol>${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ol></div>` : ''}
</div></body></html>`;
}

/** AS 기술지원 내역서 (견적서가 한 페이지를 넘는 상세 내용을 별도 첨부) */
export function renderTechDetailHtml(o) {
  const data = o.data || {};
  const company = o.company || {};
  const h = data.header || {};
  const eq = data.equipment || {};
  const t = data.tech || {};
  const calc = o.calc || computeQuote(data, o.vatRate ?? 10);
  const docNo = [o.quoteNo || '(발행 시 부여)', o.versionLabel].filter(Boolean).join(' ');
  const parts = (data.costs || []).filter((c) => c.category === 'parts');
  const history = data.history || [];
  const box = (title, body) => `<div class="section"><h2>${esc(title)}</h2><div class="box">${body ? nl2br(body) : '<span style="color:#888">-</span>'}</div></div>`;
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>기술지원 내역서 ${esc(docNo)}</title><style>${baseCss(o.fontCss || '')}</style></head>
<body><div class="sheet">
${o.watermark ? `<div class="watermark">${esc(o.watermark)}</div>` : ''}
<h1 class="title" style="letter-spacing:8pt;padding-left:8pt">기술지원 내역서</h1><div class="title-line"></div>
<div class="docno">관련 견적서 : ${esc(docNo)}</div>
<table class="td-table">
  <tr><th>고객사</th><td>${esc(h.customerName)}</td><th>담당자</th><td>${esc([h.contactName, h.contactTitle].filter(Boolean).join(' '))}</td></tr>
  <tr><th>설치 사업장</th><td>${esc(h.siteName)}${h.siteAddress ? `<br><span style="color:#555">${esc(h.siteAddress)}</span>` : ''}</td><th>AS 접수번호</th><td>${esc(h.asReceiptNo)}</td></tr>
  <tr><th>대상 장비</th><td>${esc(eq.model)}</td><th>제조번호</th><td>${esc(eq.serialNo)}</td></tr>
  <tr><th>장비 설치일</th><td>${esc(eq.installDate)}</td><th>보증기간</th><td>${esc(eq.warrantyEnd ? `${eq.warrantyEnd}까지` : '')} ${eq.warrantyApplied ? '(보증 적용)' : eq.warrantyEnd ? '(보증 미적용)' : ''}</td></tr>
  <tr><th>업무 구분</th><td>${esc(data.serviceType)}</td><th>방문 예정일</th><td>${esc(t.visitDate)}</td></tr>
  <tr><th>기술지원 담당</th><td>${esc(t.engineer)}</td><th>예상 작업시간</th><td>${t.workHours ? `${esc(t.workHours)}시간` : ''}</td></tr>
</table>
${box('고객 요청사항', t.request)}
${box('고장 및 이상 증상', t.symptom)}
${box(t.causeConfirmed ? '확인된 원인' : '예상 원인', t.cause)}
${box('현장 점검 내용', t.inspection)}
${box('예상 작업 범위', t.workScope)}
<div class="section"><h2>교체 예정 부품</h2>
<table class="td-table" style="margin-top:0"><tr><th style="width:auto">부품명</th><th style="width:22mm">규격</th><th style="width:16mm">수량</th><th style="width:auto">비고</th></tr>
${parts.length ? parts.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.spec)}</td><td style="text-align:center">${esc(p.qty)}</td><td>${esc(p.note)}</td></tr>`).join('') : '<tr><td colspan="4" style="color:#888">교체 예정 부품 없음</td></tr>'}
</table>${t.partsNote ? `<div class="box" style="margin-top:1.5mm">${nl2br(t.partsNote)}</div>` : ''}</div>
<div class="section"><h2>이전 AS 이력</h2>
<table class="td-table" style="margin-top:0"><tr><th style="width:26mm">일자</th><th style="width:30mm">접수번호</th><th style="width:auto">내용</th><th style="width:20mm">상태</th></tr>
${history.length ? history.map((x) => `<tr><td>${esc(x.date)}</td><td>${esc(x.receiptNo)}</td><td>${esc(x.summary)}</td><td>${esc(x.status)}</td></tr>`).join('') : '<tr><td colspan="4" style="color:#888">이전 이력 없음</td></tr>'}
</table></div>
<div class="section"><h2>비용 요약 (VAT 별도)</h2>
<table class="td-table" style="margin-top:0">${calc.categories.map((c) => `<tr><th>${esc(c.label)}</th><td style="text-align:right">₩ ${formatWon(c.subtotal)}</td></tr>`).join('')}
${calc.covered ? `<tr><th>보증/무상 차감</th><td style="text-align:right">-₩ ${formatWon(calc.covered)}</td></tr>` : ''}
<tr><th>합계</th><td style="text-align:right;font-weight:700">₩ ${formatWon(calc.supply)}</td></tr></table></div>
<div style="margin-top:6mm;font-size:8.6pt;color:#333">${esc(company.name || '(주)셀텍')} · ${esc(company.tel ? `TEL ${company.tel}` : '')} ${esc(company.email || '')}</div>
</div></body></html>`;
}

/** 내역서 별도 첨부가 필요한지 (견적서 한 페이지 초과 가능성) */
export function techDetailRecommended(data) {
  const t = data?.tech || {};
  const text = [t.request, t.symptom, t.cause, t.inspection, t.workScope, t.partsNote].filter(Boolean).join('\n');
  const lines = text.split('\n').length;
  return text.length > 500 || lines > 12 || (data?.costs || []).length > 14;
}
