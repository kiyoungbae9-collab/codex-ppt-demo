// 견적 업무 로직: 번호 부여, 버전 관리, 공식 발행(불변 저장), 상태 관리
import { all, nextSequence, one, peekSequence, run, tx } from './db.js';
import { HttpError } from './auth.js';
import { computeQuote, todayIso, toNumber } from '../shared/calc.js';
import { BUSINESS_TYPES, FREE_SERVICE_TYPES, QUOTE_STATUS, REVISION_TYPES, SERVICE_TYPES } from '../shared/constants.js';
import { PRODUCT_PDF_MARGIN, QUOTE_DOC_FORM, SERVICE_PDF_MARGIN, renderQuoteHtml, renderTechDetailHtml } from '../shared/quoteTemplate.js';
import { getSetting } from './settings.js';
import { embeddedFontCss, htmlToPdf } from './pdf.js';
import { storeFile } from './storage.js';
import { issuedPdfName } from './filenames.js';
import { companyLogoDataUri } from './branding.js';

const uid = () => Math.random().toString(36).slice(2, 10);

export function quoteNoPrefix(type, date = todayIso()) {
  const p = BUSINESS_TYPES[type]?.numberPrefix;
  if (!p) throw new HttpError(400, '업무 유형이 올바르지 않습니다.');
  return `${p}-${date.replace(/-/g, '')}`;
}

/** SEL-Q-P-YYYYMMDD-001 / SEL-Q-AS-YYYYMMDD-001 (트랜잭션 안에서 호출) */
export function nextQuoteNo(type, date = todayIso()) {
  const prefix = quoteNoPrefix(type, date);
  return `${prefix}-${String(nextSequence(prefix)).padStart(3, '0')}`;
}

export function previewQuoteNo(type, date = todayIso()) {
  const prefix = quoteNoPrefix(type, date);
  return `${prefix}-${String(peekSequence(prefix)).padStart(3, '0')}`;
}

export function nextReceiptNo(date = todayIso()) {
  const prefix = `AS-${date.replace(/-/g, '')}`;
  return `${prefix}-${String(nextSequence(prefix)).padStart(3, '0')}`;
}

const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const idOrNull = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

function normLine(l, extra = {}) {
  return {
    id: l.id || uid(),
    kind: l.kind || 'item',
    itemId: idOrNull(l.itemId),
    name: str(l.name),
    spec: str(l.spec),
    qty: l.qty === '' || l.qty === undefined ? 1 : toNumber(l.qty),
    unitPrice: toNumber(l.unitPrice),
    note: str(l.note),
    priceSource: l.priceSource || 'manual',
    priceVersionId: idOrNull(l.priceVersionId),
    ...extra,
  };
}

/** 저장 전 데이터 정규화 (알 수 없는 필드는 버리고 숫자/문자 정리) */
export function normalizeData(input, businessType) {
  const d = input || {};
  const h = d.header || {};
  const header = {
    customerId: idOrNull(h.customerId),
    customerName: str(h.customerName),
    contactId: idOrNull(h.contactId),
    contactName: str(h.contactName),
    contactTitle: str(h.contactTitle),
    contactDept: str(h.contactDept),
    contactEmail: str(h.contactEmail),
    projectId: idOrNull(h.projectId),
    projectName: str(h.projectName),
    quoteDate: str(h.quoteDate) || todayIso(),
    validity: str(h.validity),
    delivery: str(h.delivery),
    paymentTerms: str(h.paymentTerms),
    ownerName: str(h.ownerName),
    ownerEmail: str(h.ownerEmail),
    ownerPhone: str(h.ownerPhone),
    customSpec: str(h.customSpec),
  };
  const base = {
    businessType,
    header,
    notes: (d.notes || []).map(str).filter(Boolean),
    attachments: [...new Set((d.attachments || []).map(Number).filter(Boolean))],
    extraDiscount: Math.abs(toNumber(d.extraDiscount)),
    extraDiscountLabel: str(d.extraDiscountLabel),
    requirements: str(d.requirements),
    internalMemo: str(d.internalMemo),
    emailPrefs: { cc: str(d.emailPrefs?.cc), bcc: str(d.emailPrefs?.bcc), intro: str(d.emailPrefs?.intro).slice(0, 4000) },
  };
  if (businessType === 'PRODUCT') {
    base.groups = (d.groups || []).map((g) => ({
      ...normLine(g, { kind: 'product' }),
      children: (g.children || []).map((c) => normLine(c)),
    }));
    return base;
  }
  header.siteId = idOrNull(h.siteId);
  header.siteName = str(h.siteName);
  header.siteAddress = str(h.siteAddress);
  header.asTicketId = idOrNull(h.asTicketId);
  header.asReceiptNo = str(h.asReceiptNo);
  const eq = d.equipment || {};
  const t = d.tech || {};
  return {
    ...base,
    serviceType: SERVICE_TYPES.includes(d.serviceType) ? d.serviceType : '유상 AS',
    equipment: {
      equipmentId: idOrNull(eq.equipmentId),
      model: str(eq.model),
      serialNo: str(eq.serialNo),
      installDate: str(eq.installDate),
      warrantyEnd: str(eq.warrantyEnd),
      warrantyApplied: Boolean(eq.warrantyApplied),
      warrantyNote: str(eq.warrantyNote),
    },
    history: (d.history || []).slice(0, 50).map((x) => ({ date: str(x.date), receiptNo: str(x.receiptNo), summary: str(x.summary), status: str(x.status) })),
    tech: {
      request: str(t.request),
      symptom: str(t.symptom),
      cause: str(t.cause),
      causeConfirmed: Boolean(t.causeConfirmed),
      inspection: str(t.inspection),
      workScope: str(t.workScope),
      partsNote: str(t.partsNote),
      workHours: t.workHours === '' || t.workHours === undefined ? '' : toNumber(t.workHours),
      visitDate: str(t.visitDate),
      engineer: str(t.engineer),
    },
    costs: (d.costs || []).map((c) => normLine(c, { category: c.category || 'etc', covered: Boolean(c.covered) })),
    autoNoteFlags: { equipment: true, scope: true, conditions: true, detail: true, ...(d.autoNoteFlags || {}) },
    techDetail: { attach: Boolean(d.techDetail?.attach) },
  };
}

/** 고객사·프로젝트·담당자·사업장·장비·AS 접수를 데이터 기준으로 연결(없으면 생성) */
function syncMasterData(data, userId) {
  const h = data.header;
  if (!h.customerId && h.customerName) {
    const found = one('SELECT id FROM customers WHERE name = ? AND active = 1', h.customerName);
    h.customerId = found ? found.id : run('INSERT INTO customers(name) VALUES (?)', h.customerName).id;
  }
  if (!h.customerId) return data;
  if (!h.contactId && h.contactName) {
    const found = one('SELECT id FROM contacts WHERE customer_id = ? AND name = ? AND active = 1', h.customerId, h.contactName);
    h.contactId = found
      ? found.id
      : run('INSERT INTO contacts(customer_id, name, title, dept, email) VALUES (?,?,?,?,?)', h.customerId, h.contactName, h.contactTitle, h.contactDept, h.contactEmail).id;
  }
  if (!h.projectId && h.projectName) {
    const found = one('SELECT id FROM projects WHERE customer_id = ? AND name = ? AND active = 1', h.customerId, h.projectName);
    h.projectId = found ? found.id : run('INSERT INTO projects(customer_id, name, business_type) VALUES (?,?,?)', h.customerId, h.projectName, data.businessType).id;
  }
  if (data.businessType !== 'SERVICE') return data;
  if (!h.siteId && h.siteName) {
    const found = one('SELECT id FROM sites WHERE customer_id = ? AND name = ? AND active = 1', h.customerId, h.siteName);
    h.siteId = found ? found.id : run('INSERT INTO sites(customer_id, name, address) VALUES (?,?,?)', h.customerId, h.siteName, h.siteAddress).id;
  }
  const eq = data.equipment;
  if (!eq.equipmentId && eq.model) {
    const found = eq.serialNo
      ? one('SELECT id FROM equipment WHERE customer_id = ? AND serial_no = ? AND active = 1', h.customerId, eq.serialNo)
      : one("SELECT id FROM equipment WHERE customer_id = ? AND model = ? AND IFNULL(serial_no,'') = '' AND active = 1", h.customerId, eq.model);
    eq.equipmentId = found
      ? found.id
      : run('INSERT INTO equipment(customer_id, site_id, model, serial_no, install_date, warranty_end) VALUES (?,?,?,?,?,?)', h.customerId, h.siteId, eq.model, eq.serialNo, eq.installDate || null, eq.warrantyEnd || null).id;
  }
  if (!h.asTicketId) {
    const receiptNo = nextReceiptNo();
    h.asTicketId = run(
      `INSERT INTO as_tickets(receipt_no, customer_id, contact_id, site_id, equipment_id, received_at, service_type, symptom, request, status, engineer, visit_date, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,'견적',?,?,?)`,
      receiptNo, h.customerId, h.contactId, h.siteId, eq.equipmentId, todayIso(), data.serviceType, data.tech.symptom, data.tech.request, data.tech.engineer, data.tech.visitDate || null, userId,
    ).id;
    h.asReceiptNo = receiptNo;
  } else {
    const t = one('SELECT * FROM as_tickets WHERE id = ?', h.asTicketId);
    if (!t) throw new HttpError(400, 'AS 접수 정보를 찾을 수 없습니다.');
    h.asReceiptNo = t.receipt_no;
    run(
      `UPDATE as_tickets SET service_type = ?, equipment_id = COALESCE(?, equipment_id), site_id = COALESCE(?, site_id),
       engineer = COALESCE(NULLIF(?, ''), engineer), visit_date = COALESCE(NULLIF(?, ''), visit_date),
       status = CASE WHEN status = '접수' THEN '견적' ELSE status END, updated_at = datetime('now','localtime') WHERE id = ?`,
      data.serviceType, eq.equipmentId, h.siteId, data.tech.engineer, data.tech.visitDate, h.asTicketId,
    );
  }
  return data;
}

function quoteTitle(data) {
  if (data.businessType === 'SERVICE') return [data.equipment.model, data.serviceType].filter(Boolean).join(' ') || 'AS 기술지원';
  return data.header.projectName || data.groups.map((g) => g.name).filter(Boolean).join(', ') || '제품 도입';
}

function vatRate() {
  return getSetting('quote').vatRate ?? 10;
}

function totals(data) {
  const c = computeQuote(data, vatRate());
  return { supply: c.supply, vat: c.vat, total: c.total };
}

function logEvent(quoteId, versionId, event, detail, userId) {
  run('INSERT INTO quote_events(quote_id, version_id, event, detail, user_id) VALUES (?,?,?,?,?)', quoteId, versionId, event, detail || null, userId || null);
}

export function createQuote(businessType, rawData, userId) {
  if (!BUSINESS_TYPES[businessType]) throw new HttpError(400, '업무 유형이 올바르지 않습니다.');
  return tx(() => {
    const data = syncMasterData(normalizeData(rawData, businessType), userId);
    const quoteNo = nextQuoteNo(businessType);
    const h = data.header;
    const { id: quoteId } = run(
      `INSERT INTO quotes(quote_no, business_type, customer_id, project_id, as_ticket_id, title, service_type, status, owner_id, created_by)
       VALUES (?,?,?,?,?,?,?,'draft',?,?)`,
      quoteNo, businessType, h.customerId, h.projectId, h.asTicketId || null, quoteTitle(data), data.serviceType || null, userId, userId,
    );
    const t = totals(data);
    const { id: versionId } = run(
      `INSERT INTO quote_versions(quote_id, version_no, label, revision_type, status, data_json, supply_amount, vat_amount, total_amount, created_by)
       VALUES (?,1,'V1.0','최초 견적','draft',?,?,?,?,?)`,
      quoteId, JSON.stringify(data), t.supply, t.vat, t.total, userId,
    );
    logEvent(quoteId, versionId, '견적 생성', `${quoteNo} V1.0 (최초 견적)`, userId);
    return getQuote(quoteId);
  });
}

function getVersionRow(quoteId, versionId) {
  const v = one('SELECT * FROM quote_versions WHERE id = ? AND quote_id = ?', versionId, quoteId);
  if (!v) throw new HttpError(404, '견적 버전을 찾을 수 없습니다.');
  return v;
}

/**
 * 여러 사람이 같은 견적을 동시에 고칠 때, 내가 불러온 뒤 다른 사람이 먼저 저장했으면 덮어쓰지 않고 409 로 알린다.
 * baseUpdatedAt 은 화면이 불러온(또는 마지막으로 저장한) 버전의 updated_at. 비어 있으면 검사하지 않는다(덮어쓰기 선택).
 */
function assertNotChangedSince(quoteId, v, baseUpdatedAt) {
  if (!baseUpdatedAt || !v.updated_at || baseUpdatedAt === v.updated_at) return;
  const last = one(
    `SELECT e.created_at, u.name AS user_name FROM quote_events e LEFT JOIN users u ON u.id = e.user_id
     WHERE e.quote_id = ? AND e.version_id = ? ORDER BY e.id DESC LIMIT 1`,
    quoteId, v.id,
  );
  const who = last?.user_name ? `${last.user_name}님이` : '다른 사용자가';
  const when = String(last?.created_at || v.updated_at).slice(11, 16);
  throw Object.assign(
    new HttpError(409, `${who} ${when}에 이 견적(${v.label})을 먼저 저장했습니다. 최신 내용을 불러오거나, 내 내용으로 덮어쓸지 선택하세요.`, 'VERSION_CONFLICT'),
    { details: { updatedAt: v.updated_at, by: last?.user_name || null } },
  );
}

export function saveDraft(quoteId, versionId, rawData, userId, changeNote, baseUpdatedAt) {
  return tx(() => {
    const quote = one('SELECT * FROM quotes WHERE id = ?', quoteId);
    if (!quote) throw new HttpError(404, '견적을 찾을 수 없습니다.');
    const v = getVersionRow(quoteId, versionId);
    if (v.status === 'issued') throw new HttpError(409, '공식 발행된 버전은 수정할 수 없습니다. 새 버전을 만들어 수정하세요.', 'ISSUED_VERSION_IMMUTABLE');
    assertNotChangedSince(quoteId, v, baseUpdatedAt);
    const data = syncMasterData(normalizeData(rawData, quote.business_type), userId);
    const t = totals(data);
    run(
      // updated_at 은 밀리초까지 기록 — 같은 초에 두 사람이 저장해도 충돌 검사가 가능하도록
      `UPDATE quote_versions SET data_json = ?, supply_amount = ?, vat_amount = ?, total_amount = ?, change_note = COALESCE(?, change_note), updated_at = strftime('%Y-%m-%d %H:%M:%f','now','localtime') WHERE id = ?`,
      JSON.stringify(data), t.supply, t.vat, t.total, changeNote ?? null, versionId,
    );
    run(
      `UPDATE quotes SET customer_id = ?, project_id = ?, as_ticket_id = ?, title = ?, service_type = ?, updated_at = datetime('now','localtime') WHERE id = ?`,
      data.header.customerId, data.header.projectId, data.header.asTicketId || null, quoteTitle(data), data.serviceType || null, quoteId,
    );
    logEvent(quoteId, versionId, '임시저장', `${v.label} 저장 (공급가 ${t.supply.toLocaleString('ko-KR')}원)`, userId);
    return getQuote(quoteId);
  });
}

export function createVersion(quoteId, revisionType, changeNote, userId) {
  if (!REVISION_TYPES.includes(revisionType) || revisionType === '최초 견적') throw new HttpError(400, '버전 구분을 선택하세요 (사양 변경 / 가격 협상 / 최종 확정).');
  return tx(() => {
    const quote = one('SELECT * FROM quotes WHERE id = ?', quoteId);
    if (!quote) throw new HttpError(404, '견적을 찾을 수 없습니다.');
    const latest = one('SELECT * FROM quote_versions WHERE quote_id = ? ORDER BY version_no DESC LIMIT 1', quoteId);
    if (latest.status !== 'issued') throw new HttpError(409, `작성 중인 ${latest.label} 버전이 있습니다. 먼저 발행하거나 그 버전을 수정하세요.`);
    const no = latest.version_no + 1;
    const label = `V${no}.0`;
    const data = JSON.parse(latest.data_json);
    delete data.companySnapshot;
    delete data.docForm;
    data.header.quoteDate = todayIso();
    const t = totals(data);
    const { id } = run(
      `INSERT INTO quote_versions(quote_id, version_no, label, revision_type, status, data_json, supply_amount, vat_amount, total_amount, change_note, created_by)
       VALUES (?,?,?,?,'draft',?,?,?,?,?,?)`,
      quoteId, no, label, revisionType, JSON.stringify(data), t.supply, t.vat, t.total, changeNote || null, userId,
    );
    if (revisionType === '가격 협상' && ['issued', 'sent'].includes(quote.status)) {
      run("UPDATE quotes SET status = 'negotiating', updated_at = datetime('now','localtime') WHERE id = ?", quoteId);
    }
    logEvent(quoteId, id, '새 버전', `${label} (${revisionType})${changeNote ? ` - ${changeNote}` : ''}`, userId);
    return getQuote(quoteId);
  });
}

/** 발행 전 검증: errors 는 발행 불가, warnings 는 확인 후 발행 가능 */
export function validateForIssue(data) {
  const errors = [];
  const warnings = [];
  const h = data.header;
  if (!h.customerName) errors.push('고객사를 입력하세요.');
  if (!h.quoteDate) errors.push('견적일자를 입력하세요.');
  if (!h.ownerName) warnings.push('견적 담당자가 비어 있습니다.');
  if (data.businessType === 'PRODUCT') {
    if (!data.groups.length) errors.push('견적 품목을 1개 이상 추가하세요.');
    const lines = data.groups.flatMap((g) => [g, ...g.children]);
    if (lines.some((l) => !l.name)) errors.push('품목명이 비어 있는 행이 있습니다.');
    if (!h.delivery) warnings.push('납기가 비어 있습니다.');
    if (!h.paymentTerms) warnings.push('결제조건이 비어 있습니다.');
    const unapproved = lines.filter((l) => l.priceSource === 'pending');
    if (unapproved.length) warnings.push(`승인되지 않은 표준가격이 사용되었습니다: ${unapproved.map((l) => l.name).join(', ')}`);
    const missing = lines.filter((l) => l.priceSource === 'missing' || (l.kind !== 'discount' && !toNumber(l.unitPrice)));
    if (missing.length) warnings.push(`단가가 0원인 품목이 있습니다: ${missing.map((l) => l.name).join(', ')}`);
  } else {
    if (!data.equipment.model) errors.push('대상 장비 모델명을 입력하세요.');
    if (!data.costs.length && !FREE_SERVICE_TYPES.includes(data.serviceType)) errors.push('견적 비용 항목을 1개 이상 추가하세요.');
    if (data.costs.some((l) => !l.name)) errors.push('비용 항목명이 비어 있는 행이 있습니다.');
    const unapproved = data.costs.filter((l) => l.priceSource === 'pending');
    if (unapproved.length) warnings.push(`승인되지 않은 AS 표준가격이 사용되었습니다: ${unapproved.map((l) => l.name).join(', ')}`);
    if (!data.tech.workScope) warnings.push('예상 작업 범위가 비어 있습니다.');
    if (FREE_SERVICE_TYPES.includes(data.serviceType) && totals(data).supply > 0) warnings.push(`${data.serviceType}로 구분되었지만 청구 금액이 있습니다. 보증/무상 적용 항목을 확인하세요.`);
    if (data.equipment.warrantyApplied && data.serviceType === '유상 AS') warnings.push('보증 적용으로 표시되었지만 유상 AS로 구분되어 있습니다.');
  }
  return { errors, warnings };
}

export async function renderPdfs({ data, quoteNo, versionLabel, company, watermark }) {
  const common = {
    data,
    company,
    quoteNo,
    versionLabel,
    vatRate: data.vatRate ?? vatRate(),
    logoSrc: companyLogoDataUri(company), // 업로드 로고 또는 셀텍 공식 로고 — 발행 문서에는 항상 로고가 들어간다
    fontCss: embeddedFontCss(),
    minRows: getSetting('quote').minRows,
    watermark,
  };
  const footer = `${quoteNo || 'PREVIEW'} ${versionLabel || ''}`.trim();
  const isService = data.businessType === 'SERVICE';
  const margin = isService ? SERVICE_PDF_MARGIN : PRODUCT_PDF_MARGIN;
  const quotePdf = await htmlToPdf(renderQuoteHtml(common), { footer: isService ? `SELTEC · ${footer}` : footer, margin });
  const detailPdf = isService && data.techDetail?.attach ? await htmlToPdf(renderTechDetailHtml(common), { footer: `SELTEC · ${footer} 기술지원 내역서`, margin }) : null;
  return { quotePdf, detailPdf };
}

export function storageDir(quote, data, label) {
  const h = data.header;
  const group = quote.business_type === 'SERVICE' ? h.asReceiptNo || '_AS' : h.projectName || '_프로젝트미지정';
  return ['quotes', h.customerName || '_고객사미지정', quote.business_type === 'SERVICE' ? 'AS기술지원' : '제품도입', group, quote.quote_no, label].join('/');
}

export async function issueVersion(quoteId, versionId, { data: rawData, confirmWarnings, baseUpdatedAt }, user) {
  const quote = one('SELECT * FROM quotes WHERE id = ?', quoteId);
  if (!quote) throw new HttpError(404, '견적을 찾을 수 없습니다.');
  if (rawData) saveDraft(quoteId, versionId, rawData, user.id, undefined, baseUpdatedAt);
  const v = getVersionRow(quoteId, versionId);
  if (v.status === 'issued') throw new HttpError(409, '이미 공식 발행된 버전입니다.', 'ISSUED_VERSION_IMMUTABLE');
  // 화면에서 본 내용과 다른(그 사이 다른 사람이 고친) 내용을 발행하지 않는다
  if (!rawData) assertNotChangedSince(quoteId, v, baseUpdatedAt);
  const data = JSON.parse(v.data_json);
  const { errors, warnings } = validateForIssue(data);
  if (errors.length) throw Object.assign(new HttpError(422, errors.join(' ')), { details: { errors, warnings } });
  if (warnings.length && !confirmWarnings) throw Object.assign(new HttpError(428, '확인이 필요한 항목이 있습니다.', 'CONFIRM_WARNINGS'), { details: { errors, warnings } });

  const company = getSetting('company');
  data.companySnapshot = company;
  data.vatRate = vatRate();
  data.docForm = QUOTE_DOC_FORM; // 발행 당시 양식 — 이후 양식이 바뀌어도 이 버전의 미리보기는 발행 PDF 와 같게 유지
  const { quotePdf, detailPdf } = await renderPdfs({ data, quoteNo: quote.quote_no, versionLabel: v.label, company });
  const t = totals(data);

  return tx(() => {
    const cur = one('SELECT status FROM quote_versions WHERE id = ?', versionId);
    if (cur.status === 'issued') throw new HttpError(409, '이미 공식 발행된 버전입니다.', 'ISSUED_VERSION_IMMUTABLE');
    const relDir = storageDir(quote, data, v.label);
    const pdfName = (kind) => issuedPdfName(kind, { quoteNo: quote.quote_no, label: v.label, customerName: data.header?.customerName });
    const pdfFile = storeFile({ relDir, fileName: pdfName('quote'), buffer: quotePdf, mime: 'application/pdf', category: 'quote_pdf', userId: user.id });
    const detailFile = detailPdf
      ? storeFile({ relDir, fileName: pdfName('detail'), buffer: detailPdf, mime: 'application/pdf', category: 'tech_detail_pdf', userId: user.id })
      : null;
    const snapshot = { quoteNo: quote.quote_no, version: v.label, revisionType: v.revision_type, issuedAt: new Date().toISOString(), totals: t, data };
    storeFile({ relDir, fileName: `견적데이터_${quote.quote_no}_${v.label}.json`, buffer: Buffer.from(JSON.stringify(snapshot, null, 2)), mime: 'application/json', category: 'quote_data', userId: user.id });
    run(
      `UPDATE quote_versions SET status = 'issued', data_json = ?, supply_amount = ?, vat_amount = ?, total_amount = ?, pdf_file_id = ?, detail_pdf_file_id = ?,
       pdf_sha256 = ?, issued_at = datetime('now','localtime'), issued_by = ?, updated_at = datetime('now','localtime') WHERE id = ?`,
      JSON.stringify(data), t.supply, t.vat, t.total, pdfFile.id, detailFile?.id || null, pdfFile.sha256, user.id, versionId,
    );
    if (['draft', 'review'].includes(quote.status)) run("UPDATE quotes SET status = 'issued', updated_at = datetime('now','localtime') WHERE id = ?", quoteId);
    logEvent(quoteId, versionId, '공식 발행', `${v.label} 발행 · 공급가 ${t.supply.toLocaleString('ko-KR')}원 · PDF ${pdfFile.stored_path}${warnings.length ? ` · 확인 항목 ${warnings.length}건` : ''}`, user.id);
    return getQuote(quoteId);
  });
}

export function requestReview(quoteId, versionId, userId, note) {
  return tx(() => {
    const v = getVersionRow(quoteId, versionId);
    if (v.status === 'issued') throw new HttpError(409, '이미 발행된 버전입니다.');
    run("UPDATE quotes SET status = 'review', updated_at = datetime('now','localtime') WHERE id = ? AND status = 'draft'", quoteId);
    logEvent(quoteId, versionId, '검토 요청', note || `${v.label} 승인 요청`, userId);
    return getQuote(quoteId);
  });
}

const MAX_AMOUNT = 1e12; // 1조 원 — 이보다 크면 잘못 입력한 금액으로 본다
const fmtWon = (n) => Number(n || 0).toLocaleString('ko-KR');

/** 수주일(계약일): 비우면 오늘. 오늘보다 뒤이거나 처음 발행한 날보다 앞이면 거부. */
function checkWonDate(quoteId, value) {
  const today = todayIso();
  const date = value === undefined || value === null || value === '' ? today : String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
    throw new HttpError(400, '수주일을 다시 선택하세요.');
  }
  if (date > today) throw new HttpError(400, `수주일은 오늘(${today})보다 뒤로 정할 수 없습니다.`);
  const first = one("SELECT MIN(issued_at) AS d FROM quote_versions WHERE quote_id = ? AND issued_at IS NOT NULL", quoteId)?.d;
  if (first && date < String(first).slice(0, 10)) throw new HttpError(400, `수주일이 처음 발행한 날(${String(first).slice(0, 10)})보다 앞섭니다. 날짜를 확인하세요.`);
  return date;
}

export function changeStatus(quoteId, { status, wonAmount, wonDate, note }, userId) {
  if (!QUOTE_STATUS[status]) throw new HttpError(400, '상태 값이 올바르지 않습니다.');
  return tx(() => {
    const quote = one('SELECT * FROM quotes WHERE id = ?', quoteId);
    if (!quote) throw new HttpError(404, '견적을 찾을 수 없습니다.');
    const latestIssued = one("SELECT * FROM quote_versions WHERE quote_id = ? AND status = 'issued' ORDER BY version_no DESC LIMIT 1", quoteId);
    if (['sent', 'negotiating', 'won'].includes(status) && !latestIssued) throw new HttpError(409, '공식 발행된 버전이 없습니다. 먼저 발행하세요.');
    if (status === 'won') {
      const amount = wonAmount === undefined || wonAmount === null || wonAmount === '' ? latestIssued.supply_amount : toNumber(wonAmount);
      if (!(amount >= 0)) throw new HttpError(400, '수주 금액을 다시 확인하세요.');
      if (amount >= MAX_AMOUNT) throw new HttpError(400, '수주 금액이 너무 큽니다. 금액을 다시 확인하세요.');
      const date = checkWonDate(quoteId, wonDate);
      const memo = str(note) || null;
      if (quote.status === 'won') {
        // 이미 수주 확정된 견적: 수주일·금액·메모만 고치고, 전후 값을 이력에 남긴다.
        const changes = [];
        if (String(quote.won_at || '').slice(0, 10) !== date) changes.push(`수주일 ${String(quote.won_at || '-').slice(0, 10)} → ${date}`);
        if (quote.won_amount !== amount) changes.push(`수주 금액 ${fmtWon(quote.won_amount)} → ${fmtWon(amount)}원`);
        if ((quote.closed_note || null) !== memo) changes.push('메모 수정');
        if (!changes.length) return getQuote(quoteId);
        run("UPDATE quotes SET won_amount = ?, won_at = ?, closed_note = ?, updated_at = datetime('now','localtime') WHERE id = ?", amount, date, memo, quoteId);
        logEvent(quoteId, latestIssued.id, '수주 정보 수정', changes.join(', '), userId);
        return getQuote(quoteId);
      }
      run("UPDATE quotes SET status = 'won', won_amount = ?, won_at = ?, closed_note = ?, updated_at = datetime('now','localtime') WHERE id = ?", amount, date, memo, quoteId);
      if (quote.as_ticket_id) run("UPDATE as_tickets SET status = CASE WHEN status IN ('접수','견적') THEN '작업예정' ELSE status END, updated_at = datetime('now','localtime') WHERE id = ?", quote.as_ticket_id);
      logEvent(quoteId, latestIssued.id, '상태 변경', `${QUOTE_STATUS[quote.status].label} → 수주 확정 (수주일 ${date}, ${fmtWon(amount)}원)${memo ? ` (${memo})` : ''}`, userId);
      return getQuote(quoteId);
    } else {
      run("UPDATE quotes SET status = ?, closed_note = COALESCE(?, closed_note), won_amount = CASE WHEN ? = 'won' THEN won_amount ELSE NULL END, won_at = CASE WHEN ? = 'won' THEN won_at ELSE NULL END, updated_at = datetime('now','localtime') WHERE id = ?", status, note || null, status, status, quoteId);
    }
    logEvent(quoteId, latestIssued?.id, '상태 변경', `${QUOTE_STATUS[quote.status].label} → ${QUOTE_STATUS[status].label}${note ? ` (${note})` : ''}`, userId);
    return getQuote(quoteId);
  });
}

export function addComment(quoteId, { body, kind, versionId }, userId) {
  if (!str(body)) throw new HttpError(400, '내용을 입력하세요.');
  run('INSERT INTO quote_comments(quote_id, version_id, kind, body, user_id) VALUES (?,?,?,?,?)', quoteId, versionId || null, ['comment', 'negotiation', 'customer'].includes(kind) ? kind : 'comment', str(body), userId);
  return getQuote(quoteId);
}

export function getQuote(id) {
  const quote = one(
    `SELECT q.*, c.name AS customer_name, p.name AS project_name, t.receipt_no AS receipt_no, u.name AS owner_name
     FROM quotes q LEFT JOIN customers c ON c.id = q.customer_id LEFT JOIN projects p ON p.id = q.project_id
     LEFT JOIN as_tickets t ON t.id = q.as_ticket_id LEFT JOIN users u ON u.id = q.owner_id WHERE q.id = ?`,
    id,
  );
  if (!quote) throw new HttpError(404, '견적을 찾을 수 없습니다.');
  const versions = all(
    `SELECT v.*, cu.name AS created_by_name, iu.name AS issued_by_name FROM quote_versions v
     LEFT JOIN users cu ON cu.id = v.created_by LEFT JOIN users iu ON iu.id = v.issued_by WHERE v.quote_id = ? ORDER BY v.version_no`,
    id,
  ).map(({ data_json, ...v }) => ({ ...v, data: JSON.parse(data_json) }));
  const events = all('SELECT e.*, u.name AS user_name FROM quote_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.quote_id = ? ORDER BY e.id DESC', id);
  const comments = all('SELECT c.*, u.name AS user_name FROM quote_comments c LEFT JOIN users u ON u.id = c.user_id WHERE c.quote_id = ? ORDER BY c.id DESC', id);
  const emails = all(
    'SELECT id, version_id, to_addrs, cc_addrs, subject, status, error_message, created_at, sent_at, retry_of FROM emails WHERE quote_id = ? ORDER BY id DESC',
    id,
  );
  return { quote, versions, events, comments, emails };
}

export function listQuotes({ type, status, customerId, q, from, to, limit = 300 } = {}) {
  const where = ['1=1'];
  const params = [];
  if (type) where.push('q.business_type = ?') && params.push(type);
  if (status) where.push('q.status = ?') && params.push(status);
  if (customerId) where.push('q.customer_id = ?') && params.push(Number(customerId));
  if (from) where.push('date(q.created_at) >= date(?)') && params.push(from);
  if (to) where.push('date(q.created_at) <= date(?)') && params.push(to);
  if (q) {
    where.push("(q.quote_no LIKE ? OR c.name LIKE ? OR IFNULL(p.name,'') LIKE ? OR IFNULL(q.title,'') LIKE ? OR IFNULL(t.receipt_no,'') LIKE ?)");
    params.push(...Array(5).fill(`%${q}%`));
  }
  return all(
    `SELECT q.id, q.quote_no, q.business_type, q.status, q.title, q.service_type, q.won_amount, q.won_at, q.created_at, q.updated_at,
       c.name AS customer_name, p.name AS project_name, t.receipt_no, u.name AS owner_name,
       lv.id AS latest_version_id, lv.label AS latest_label, lv.status AS latest_status, lv.revision_type AS latest_revision,
       lv.supply_amount, lv.total_amount, li.label AS issued_label, li.supply_amount AS issued_supply, li.pdf_file_id AS issued_pdf_file_id, li.issued_at,
       (SELECT COUNT(*) FROM quote_versions WHERE quote_id = q.id) AS version_count
     FROM quotes q
     LEFT JOIN customers c ON c.id = q.customer_id
     LEFT JOIN projects p ON p.id = q.project_id
     LEFT JOIN as_tickets t ON t.id = q.as_ticket_id
     LEFT JOIN users u ON u.id = q.owner_id
     LEFT JOIN quote_versions lv ON lv.id = (SELECT id FROM quote_versions WHERE quote_id = q.id ORDER BY version_no DESC LIMIT 1)
     LEFT JOIN quote_versions li ON li.id = (SELECT id FROM quote_versions WHERE quote_id = q.id AND status = 'issued' ORDER BY version_no DESC LIMIT 1)
     WHERE ${where.join(' AND ')} ORDER BY q.id DESC LIMIT ?`,
    ...params,
    Number(limit),
  );
}
