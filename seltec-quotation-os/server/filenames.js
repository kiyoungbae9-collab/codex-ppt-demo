// 발행 PDF 이름: 견적서_업체명_견적번호_버전.pdf — 받는 쪽에서 어느 업체 견적인지 바로 보이게
import { one } from './db.js';
import { safeName } from './storage.js';

const PREFIX = { quote: '견적서', detail: '기술지원내역서' };

export function issuedPdfName(kind, { quoteNo, label, customerName }) {
  const customer = safeName(String(customerName ?? '').slice(0, 40), '');
  return `${[PREFIX[kind], customer, quoteNo, label].filter(Boolean).join('_')}.pdf`;
}

/**
 * 발행 견적서·기술지원 내역서 PDF 이면 업체명이 들어간 이름, 아니면 null.
 * 예전에 발행한 PDF 도 저장 파일·발행 기록은 그대로 두고, 내려받기·메일 첨부 때 붙는 이름만 이렇게 맞춘다.
 */
export function issuedFileName(fileId) {
  const v = one(
    `SELECT v.label, v.data_json, v.pdf_file_id, q.quote_no FROM quote_versions v JOIN quotes q ON q.id = v.quote_id
     WHERE v.status = 'issued' AND (v.pdf_file_id = ? OR v.detail_pdf_file_id = ?)`,
    fileId,
    fileId,
  );
  if (!v) return null;
  const customerName = JSON.parse(v.data_json)?.header?.customerName;
  return issuedPdfName(v.pdf_file_id === fileId ? 'quote' : 'detail', { quoteNo: v.quote_no, label: v.label, customerName });
}
