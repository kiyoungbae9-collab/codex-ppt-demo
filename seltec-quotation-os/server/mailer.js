// 이메일 자동 작성 및 직접 발송 (SMTP, 기본: Daum 메일)
import nodemailer from 'nodemailer';
import { all, one, run } from './db.js';
import { HttpError } from './auth.js';
import { getSetting, smtpPassword } from './settings.js';
import { fileRecord, readFile } from './storage.js';
import { issuedFileName, issuedPdfName } from './filenames.js';
import { computeQuote, formatKoreanDate, formatWon } from '../shared/calc.js';
import { DOC_TYPES } from '../shared/constants.js';
import { allNotes, esc } from '../shared/quoteTemplate.js';

const EMAIL_RE = /^[^\s@<>(),;:]+@[^\s@<>(),;:]+\.[^\s@<>(),;:]+$/;

export function parseAddresses(v) {
  return String(v || '')
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = s.match(/<([^>]+)>/);
      return (m ? m[1] : s).trim();
    });
}

function fill(tpl, vars) {
  return String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? '').toString()).replace(/[ \t]+\n/g, '\n').replace(/ {2,}/g, ' ').trim();
}

const para = (text) => `<p style="margin:0 0 12px">${esc(text).replace(/\n/g, '<br>')}</p>`;

export function transportOptions() {
  const s = getSetting('smtp');
  return {
    host: s.host,
    port: Number(s.port) || 465,
    secure: Boolean(s.secure),
    auth: s.user ? { user: s.user, pass: smtpPassword() } : undefined,
    connectionTimeout: (Number(s.timeoutSec) || 30) * 1000,
    greetingTimeout: (Number(s.timeoutSec) || 30) * 1000,
    socketTimeout: (Number(s.timeoutSec) || 30) * 1000 * 2,
    tls: s.allowSelfSigned ? { rejectUnauthorized: false } : undefined,
    ignoreTLS: Boolean(s.ignoreTLS),
  };
}

export function fromAddress() {
  const s = getSetting('smtp');
  const addr = s.fromAddress || s.user;
  return addr ? { name: s.fromName || '(주)셀텍', address: addr } : null;
}

/** nodemailer 오류 → 사용자에게 보여줄 한국어 실패 원인 */
export function explainError(err) {
  const s = getSetting('smtp');
  const code = err?.code || err?.responseCode || 'ERROR';
  const raw = String(err?.response || err?.message || err || '').slice(0, 300);
  const where = `${s.host}:${s.port}`;
  if (code === 'ENOTCONFIGURED') return { code, message: err.message };
  if (code === 'EAUTH' || err?.responseCode === 535)
    return { code: 'EAUTH', message: `SMTP 인증 실패: 메일 계정 또는 비밀번호를 확인하세요. Daum 메일은 메일 환경설정에서 IMAP/SMTP 사용을 켜고, 2단계 인증 계정은 앱 비밀번호를 사용해야 합니다. (${raw})` };
  if (['ECONNECTION', 'ESOCKET', 'ETIMEDOUT', 'ECONNREFUSED', 'ENOTFOUND', 'EDNS', 'ECONNRESET', 'EHOSTUNREACH'].includes(code) || /ECONNREFUSED|ETIMEDOUT|ENOTFOUND/.test(raw))
    return { code, message: `SMTP 서버(${where})에 연결할 수 없습니다. 인터넷 연결, 방화벽, 포트(465 SSL / 587 STARTTLS) 설정을 확인하세요. (${raw})` };
  if (code === 'EENVELOPE' || (err?.responseCode >= 550 && err?.responseCode < 560))
    return { code: 'EENVELOPE', message: `수신자 또는 발신자 주소가 거부되었습니다. 이메일 주소를 확인하세요. (${raw})` };
  if (err?.responseCode === 552) return { code: 'ESIZE', message: `메일 크기가 서버 한도를 초과했습니다. 첨부파일을 줄이세요. (${raw})` };
  return { code: String(code), message: `발송 실패: ${raw}` };
}

function makeTransport() {
  const s = getSetting('smtp');
  if (!s.host) throw Object.assign(new Error('SMTP 서버가 설정되지 않았습니다. 환경설정 > 메일 발송(SMTP)에서 설정하세요.'), { code: 'ENOTCONFIGURED' });
  if (!fromAddress()) throw Object.assign(new Error('발신 메일 계정이 설정되지 않았습니다. 환경설정 > 메일 발송(SMTP)에서 계정을 입력하세요.'), { code: 'ENOTCONFIGURED' });
  return nodemailer.createTransport(transportOptions());
}

export async function verifySmtp() {
  const t = makeTransport();
  try {
    await t.verify();
    return { ok: true };
  } catch (e) {
    return { ok: false, ...explainError(e) };
  } finally {
    t.close();
  }
}

function loadIssued(quoteId, versionId) {
  const quote = one('SELECT * FROM quotes WHERE id = ?', quoteId);
  if (!quote) throw new HttpError(404, '견적을 찾을 수 없습니다.');
  const v = one('SELECT * FROM quote_versions WHERE id = ? AND quote_id = ?', versionId, quoteId);
  if (!v) throw new HttpError(404, '견적 버전을 찾을 수 없습니다.');
  if (v.status !== 'issued' || !v.pdf_file_id) throw new HttpError(409, '공식 발행된 버전만 발송할 수 있습니다. 먼저 [승인 및 발행]을 진행하세요.');
  return { quote, version: v, data: JSON.parse(v.data_json) };
}

function candidateAttachments(quote, version, data) {
  const out = [];
  const add = (fileId, name, kind, checked, required = false) => {
    if (!fileId || out.some((a) => a.fileId === fileId)) return;
    const f = fileRecord(fileId);
    if (f) out.push({ fileId, name: name || f.original_name, size: f.size, kind, checked, required });
  };
  const pdfName = (kind) => issuedPdfName(kind, { quoteNo: quote.quote_no, label: version.label, customerName: data.header?.customerName });
  add(version.pdf_file_id, pdfName('quote'), '공식 견적서 PDF', true, true);
  add(version.detail_pdf_file_id, pdfName('detail'), '기술지원 내역서', true);
  const selected = new Set(data.attachments || []);
  const docs = selected.size
    ? all(`SELECT d.*, f.original_name FROM documents d JOIN files f ON f.id = d.file_id WHERE d.active = 1 AND d.id IN (${[...selected].map(() => '?').join(',')})`, ...selected)
    : [];
  for (const d of docs) add(d.file_id, d.original_name, DOC_TYPES[d.doc_type]?.label || '첨부자료', true);
  // 관련 자료(선택 해제 상태로 제안)
  const itemIds = quote.business_type === 'PRODUCT' ? (data.groups || []).map((g) => g.itemId).filter(Boolean) : [];
  const related = all(
    `SELECT d.*, f.original_name FROM documents d JOIN files f ON f.id = d.file_id WHERE d.active = 1 AND (
       d.quote_id = ? ${itemIds.length ? `OR d.item_id IN (${itemIds.map(() => '?').join(',')})` : ''} OR (d.doc_type = 'company'))
     ORDER BY d.id DESC LIMIT 30`,
    quote.id, ...itemIds,
  );
  for (const d of related) add(d.file_id, d.original_name, DOC_TYPES[d.doc_type]?.label || '첨부자료', false);
  return out;
}

export function composeEmail(quoteId, versionId, user) {
  const { quote, version, data } = loadIssued(quoteId, versionId);
  const h = data.header || {};
  const company = data.companySnapshot || getSetting('company');
  const smtp = getSetting('smtp');
  const tpl = getSetting('email');
  const typeTpl = tpl[quote.business_type];
  const calc = computeQuote(data, data.vatRate ?? 10);
  const vars = {
    customer: h.customerName,
    contact: [h.contactName, h.contactTitle].filter(Boolean).join(' ') || '담당자',
    project: h.projectName || quote.title || '',
    quoteNo: quote.quote_no,
    version: version.label,
    equipment: data.equipment?.model || '',
    receiptNo: h.asReceiptNo || '',
    owner: [h.ownerName, user?.name && user.name !== h.ownerName ? user.name : ''].filter(Boolean).join(' '),
    tel: company.tel,
    fax: company.fax,
    address: company.address,
    web: company.web,
    email: company.email,
  };

  const summaryRows = [
    ['견적번호', `${quote.quote_no} (${version.label} · ${version.revision_type})`],
    ['견적일자', formatKoreanDate(h.quoteDate)],
  ];
  if (quote.business_type === 'PRODUCT') {
    if (h.projectName) summaryRows.push(['프로젝트', h.projectName]);
    summaryRows.push(['주요 품목', (calc.groups || []).map((g) => `${g.name} ${g.qty}${g.spec || ''} (₩ ${formatWon(g.subtotal)})`).join('<br>')]);
    if (h.delivery) summaryRows.push(['납기', esc(h.delivery)]);
  } else {
    summaryRows.push(['대상 장비', esc([data.equipment?.model, data.equipment?.serialNo ? `S/N ${data.equipment.serialNo}` : ''].filter(Boolean).join(' / '))]);
    summaryRows.push(['업무 구분', esc(data.serviceType)]);
    if (data.tech?.workScope) summaryRows.push(['작업 범위', esc(data.tech.workScope).replace(/\n/g, '<br>')]);
    if (data.tech?.visitDate) summaryRows.push(['방문 예정일', formatKoreanDate(data.tech.visitDate)]);
    summaryRows.push(['비용 구성', (calc.categories || []).map((c) => `${c.label} ₩ ${formatWon(c.subtotal)}`).join('<br>')]);
  }
  summaryRows.push(['공급가액', `₩ ${formatWon(calc.supply)} (VAT 별도)`], ['합계(VAT 포함)', `<b>₩ ${formatWon(calc.total)}</b>`]);
  if (h.paymentTerms) summaryRows.push(['결제조건', esc(h.paymentTerms)]);
  if (h.validity) summaryRows.push(['유효기간', esc(h.validity)]);

  const notes = allNotes(data);
  const links = [];
  if (quote.business_type === 'PRODUCT') {
    const ids = (data.groups || []).map((g) => g.itemId).filter(Boolean);
    for (const it of ids.length ? all(`SELECT name, web_url FROM price_items WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids) : []) {
      if (it.web_url && !links.some((l) => l.url === it.web_url)) links.push({ label: `${it.name} 제품 소개`, url: it.web_url });
    }
  }
  if (company.web && !links.some((l) => l.url.includes(company.web))) links.push({ label: `${company.name} 홈페이지`, url: /^https?:/.test(company.web) ? company.web : `https://${company.web}` });

  const th = 'style="text-align:left;background:#f3f6f4;border:1px solid #d5ddd8;padding:6px 10px;width:110px;font-weight:600;white-space:nowrap"';
  const td = 'style="border:1px solid #d5ddd8;padding:6px 10px"';
  const html = `<div style="font-family:'Malgun Gothic','맑은 고딕',Apple SD Gothic Neo,sans-serif;font-size:14px;line-height:1.6;color:#1b1f1d;max-width:720px">
${para(fill(typeTpl.greeting, vars))}
${data.emailPrefs?.intro ? para(data.emailPrefs.intro) : ''}
<p style="margin:16px 0 6px;font-weight:700;color:#1f6b3a">■ 견적 주요 내용</p>
<table style="border-collapse:collapse;width:100%;font-size:13px">${summaryRows.map(([k, v]) => `<tr><th ${th}>${esc(k)}</th><td ${td}>${v}</td></tr>`).join('')}</table>
${notes.length ? `<p style="margin:16px 0 6px;font-weight:700;color:#1f6b3a">■ 특이사항 및 협의사항</p><ol style="margin:0;padding-left:20px;font-size:13px">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ol>` : ''}
${links.length ? `<p style="margin:16px 0 6px;font-weight:700;color:#1f6b3a">■ 제품 소개</p><ul style="margin:0;padding-left:20px;font-size:13px">${links.map((l) => `<li><a href="${esc(l.url)}" style="color:#1f6b3a">${esc(l.label)}</a> — ${esc(l.url)}</li>`).join('')}</ul>` : ''}
<p style="margin:16px 0 12px">첨부: 공식 견적서(PDF)${quote.business_type === 'SERVICE' && version.detail_pdf_file_id ? ', 기술지원 내역서(PDF)' : ''} 및 관련 자료</p>
${para(fill(typeTpl.closing, vars))}
<div style="margin-top:18px;padding-top:10px;border-top:2px solid #1f6b3a;font-size:12.5px;color:#333">${esc(fill(tpl.signature, vars)).replace(/\n/g, '<br>')}</div>
</div>`;

  const ccList = [...new Set([...parseAddresses(data.emailPrefs?.cc), ...parseAddresses(smtp.defaultCc)])];
  const bccList = [...new Set([...parseAddresses(data.emailPrefs?.bcc), ...parseAddresses(smtp.defaultBcc)])];
  return {
    quoteId: quote.id,
    versionId: version.id,
    to: h.contactEmail ? [h.contactName ? `${h.contactName} <${h.contactEmail}>` : h.contactEmail].join(', ') : '',
    toName: [h.customerName, h.contactName].filter(Boolean).join(' '),
    cc: ccList.join(', '),
    bcc: bccList.join(', '),
    // 업체명이 비어도 '[(주)셀텍] - 건명' 처럼 남지 않게
    subject: fill(typeTpl.subject, vars).replace(/^(\[[^\]]*\])\s*-\s+/, '$1 '),
    html,
    attachments: candidateAttachments(quote, version, data),
    links,
    from: fromAddress(),
  };
}

function htmlToText(html) {
  return String(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<th[^>]*>/gi, '')
    .replace(/<\/th>/gi, ': ')
    .replace(/<li[^>]*>/gi, ' - ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function deliver(emailId) {
  const e = one('SELECT * FROM emails WHERE id = ?', emailId);
  const atts = JSON.parse(e.attachments_json);
  let transport;
  try {
    transport = makeTransport();
    const info = await transport.sendMail({
      from: fromAddress(),
      to: e.to_addrs,
      cc: e.cc_addrs || undefined,
      bcc: e.bcc_addrs || undefined,
      replyTo: getSetting('smtp').replyTo || undefined,
      subject: e.subject,
      html: e.body_html,
      text: e.body_text,
      attachments: atts.map((a) => ({ filename: a.name, content: readFile(fileRecord(a.fileId)), contentType: a.mime })),
    });
    const accepted = (info.accepted || []).length;
    if (!accepted) throw Object.assign(new Error(`수신 서버가 모든 수신자를 거부했습니다: ${(info.rejected || []).join(', ')}`), { code: 'EENVELOPE' });
    run("UPDATE emails SET status = 'sent', message_id = ?, smtp_response = ?, sent_at = datetime('now','localtime') WHERE id = ?", info.messageId || null, String(info.response || '').slice(0, 500), emailId);
    const q = one('SELECT * FROM quotes WHERE id = ?', e.quote_id);
    if (q && q.status === 'issued') run("UPDATE quotes SET status = 'sent', updated_at = datetime('now','localtime') WHERE id = ?", q.id);
    run('INSERT INTO quote_events(quote_id, version_id, event, detail, user_id) VALUES (?,?,?,?,?)', e.quote_id, e.version_id, '이메일 발송', `${e.to_addrs} · ${e.subject}${info.rejected?.length ? ` (거부: ${info.rejected.join(', ')})` : ''}`, e.created_by);
  } catch (err) {
    const { code, message } = explainError(err);
    run("UPDATE emails SET status = 'failed', error_code = ?, error_message = ? WHERE id = ?", code, message, emailId);
    run('INSERT INTO quote_events(quote_id, version_id, event, detail, user_id) VALUES (?,?,?,?,?)', e.quote_id, e.version_id, '이메일 발송 실패', message, e.created_by);
  } finally {
    transport?.close();
  }
  return getEmail(emailId);
}

export async function sendQuoteEmail(quoteId, versionId, payload, user) {
  const { quote, version } = loadIssued(quoteId, versionId);
  const to = parseAddresses(payload.to);
  const cc = parseAddresses(payload.cc);
  const bcc = parseAddresses(payload.bcc);
  if (!to.length) throw new HttpError(400, '수신자 이메일을 입력하세요.');
  const bad = [...to, ...cc, ...bcc].filter((a) => !EMAIL_RE.test(a));
  if (bad.length) throw new HttpError(400, `이메일 주소 형식이 올바르지 않습니다: ${bad.join(', ')}`);
  if (!String(payload.subject || '').trim()) throw new HttpError(400, '메일 제목을 입력하세요.');
  const fileIds = [...new Set((payload.attachmentFileIds || []).map(Number))];
  if (!fileIds.includes(version.pdf_file_id)) throw new HttpError(400, '공식 견적서 PDF는 반드시 첨부해야 합니다.');
  const allowed = new Set([version.pdf_file_id, version.detail_pdf_file_id, ...all('SELECT file_id FROM documents WHERE active = 1').map((d) => d.file_id)]);
  const atts = fileIds.map((id) => {
    if (!allowed.has(id)) throw new HttpError(400, '첨부할 수 없는 파일이 포함되어 있습니다.');
    const f = fileRecord(id);
    return { fileId: f.id, name: issuedFileName(f.id) || f.original_name, size: f.size, mime: f.mime, sha256: f.sha256 };
  });
  const html = String(payload.html || '');
  const { id } = run(
    `INSERT INTO emails(quote_id, version_id, business_type, customer_id, from_addr, to_addrs, cc_addrs, bcc_addrs, subject, body_html, body_text, attachments_json, status, retry_of, created_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'sending',?,?)`,
    quote.id, version.id, quote.business_type, quote.customer_id, fromAddress()?.address || null, to.join(', '), cc.join(', '), bcc.join(', '),
    String(payload.subject).trim(), html, htmlToText(html), JSON.stringify(atts), payload.retryOf || null, user.id,
  );
  return deliver(id);
}

export async function resendEmail(emailId, user) {
  const e = one('SELECT * FROM emails WHERE id = ?', emailId);
  if (!e) throw new HttpError(404, '발송 기록을 찾을 수 없습니다.');
  const atts = JSON.parse(e.attachments_json);
  return sendQuoteEmail(e.quote_id, e.version_id, {
    to: e.to_addrs, cc: e.cc_addrs, bcc: e.bcc_addrs, subject: e.subject, html: e.body_html, attachmentFileIds: atts.map((a) => a.fileId), retryOf: e.id,
  }, user);
}

export function getEmail(id) {
  const e = one(
    `SELECT e.*, q.quote_no, v.label AS version_label, c.name AS customer_name, u.name AS created_by_name FROM emails e
     LEFT JOIN quotes q ON q.id = e.quote_id LEFT JOIN quote_versions v ON v.id = e.version_id
     LEFT JOIN customers c ON c.id = e.customer_id LEFT JOIN users u ON u.id = e.created_by WHERE e.id = ?`,
    id,
  );
  if (!e) throw new HttpError(404, '발송 기록을 찾을 수 없습니다.');
  return { ...e, attachments: JSON.parse(e.attachments_json) };
}

export function listEmails({ type, status, q, limit = 300 } = {}) {
  const where = ['1=1'];
  const params = [];
  if (type) where.push('e.business_type = ?'), params.push(type);
  if (status) where.push('e.status = ?'), params.push(status);
  if (q) where.push('(e.to_addrs LIKE ? OR e.subject LIKE ? OR q.quote_no LIKE ? OR c.name LIKE ?)'), params.push(...Array(4).fill(`%${q}%`));
  return all(
    `SELECT e.id, e.quote_id, e.version_id, e.business_type, e.to_addrs, e.cc_addrs, e.subject, e.status, e.error_message, e.created_at, e.sent_at, e.retry_of, e.attachments_json,
       q.quote_no, v.label AS version_label, c.name AS customer_name, u.name AS created_by_name,
       (SELECT COUNT(*) FROM emails r WHERE r.retry_of = e.id) AS retry_count
     FROM emails e LEFT JOIN quotes q ON q.id = e.quote_id LEFT JOIN quote_versions v ON v.id = e.version_id
     LEFT JOIN customers c ON c.id = e.customer_id LEFT JOIN users u ON u.id = e.created_by
     WHERE ${where.join(' AND ')} ORDER BY e.id DESC LIMIT ?`,
    ...params,
    Number(limit),
  ).map((r) => ({ ...r, attachments: JSON.parse(r.attachments_json) }));
}

export async function sendTestEmail(to, user) {
  const t = makeTransport();
  try {
    const info = await t.sendMail({ from: fromAddress(), to, subject: '[SELTEC Quotation OS] SMTP 테스트 메일', text: `SMTP 발송 설정이 정상입니다.\n발송자: ${user.name}` });
    return { ok: true, response: info.response };
  } catch (e) {
    return { ok: false, ...explainError(e) };
  } finally {
    t.close();
  }
}
