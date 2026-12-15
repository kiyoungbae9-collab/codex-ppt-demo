// 자료(브로셔·기술사양서·현장자료 등) 수정·삭제
// - 공식 발행된 견적의 첨부자료이거나 메일 발송 기록에 들어간 자료: 기록 보존을 위해 파일은 남기고 목록에서만 뺀다(active = 0).
// - 어디에도 쓰이지 않은 자료: 자료·파일 기록과 실제 파일까지 지운다.
// DB 트리거(trg_documents_delete_guard, trg_files_delete_guard)가 같은 규칙을 한 번 더 지킨다.
import fs from 'node:fs';
import { all, one, run, tx } from './db.js';
import { HttpError } from './auth.js';
import { absolutePath, decodeUploadName, fileRecord, storeFile } from './storage.js';
import { DOC_TYPES } from '../shared/constants.js';

// 자료 화면별로 고를 수 있는 종류
const TYPES_BY_DOMAIN = {
  PRODUCT: ['brochure', 'spec', 'company', 'other'],
  SERVICE: ['site_photo', 'inspection_report', 'part_doc', 'work_scope', 'company', 'other'],
  COMMON: Object.keys(DOC_TYPES),
};

function insert(table, obj) {
  const keys = Object.keys(obj);
  return run(`INSERT INTO ${table}(${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map((k) => obj[k])).id;
}

export function docRelDir(docType, quoteId) {
  if (!quoteId) return `library/${DOC_TYPES[docType].label}`;
  const q = one('SELECT q.quote_no, q.business_type, c.name AS customer FROM quotes q LEFT JOIN customers c ON c.id = q.customer_id WHERE q.id = ?', Number(quoteId));
  if (!q) throw new HttpError(404, '견적을 찾을 수 없습니다.');
  return ['quotes', q.customer || '_고객사미지정', q.business_type === 'SERVICE' ? 'AS기술지원' : '제품도입', '_첨부자료', q.quote_no].join('/');
}

function activeDoc(id) {
  const doc = one('SELECT * FROM documents WHERE id = ? AND active = 1', Number(id));
  if (!doc) throw new HttpError(404, '자료를 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.');
  return doc;
}

/** 이 자료를 쓴 공식 발행 견적번호와 메일 발송 기록 수 */
export function docUsage(doc) {
  const issued = all(
    `SELECT DISTINCT q.quote_no FROM quote_versions v JOIN quotes q ON q.id = v.quote_id, json_each(v.data_json, '$.attachments') a
     WHERE v.status = 'issued' AND a.value = ? ORDER BY q.quote_no`,
    doc.id,
  ).map((r) => r.quote_no);
  const emails = one(
    "SELECT COUNT(DISTINCT e.id) AS n FROM emails e, json_each(e.attachments_json) a WHERE json_extract(a.value, '$.fileId') = ?",
    doc.file_id,
  ).n;
  return { issued, emails, used: issued.length > 0 || emails > 0 };
}

const usageText = (u) =>
  [u.issued.length ? `발행된 견적 ${u.issued.join(', ')}` : '', u.emails ? `메일 발송 기록 ${u.emails}건` : ''].filter(Boolean).join(' · ');

/** DB 부분만 처리(트랜잭션 안에서). 지운 파일 경로는 커밋 후 지우도록 돌려준다. */
function removeInTx(doc) {
  const usage = docUsage(doc);
  if (usage.used) {
    run('UPDATE documents SET active = 0 WHERE id = ?', doc.id);
    return { mode: 'hidden', usedBy: usageText(usage), unlink: null };
  }
  const f = fileRecord(doc.file_id);
  run('DELETE FROM documents WHERE id = ?', doc.id);
  let unlink = null;
  if (f && !one('SELECT 1 AS x FROM documents WHERE file_id = ?', f.id)) {
    run('DELETE FROM files WHERE id = ?', f.id);
    unlink = absolutePath(f);
  }
  return { mode: 'deleted', usedBy: '', unlink };
}

function unlinkQuietly(p) {
  if (!p) return;
  try {
    fs.rmSync(p, { force: true });
  } catch (e) {
    console.warn('[documents] 파일을 지우지 못했습니다:', p, e.message);
  }
}

export function removeDocument(id) {
  const doc = activeDoc(id);
  const r = tx(() => removeInTx(doc));
  unlinkQuietly(r.unlink);
  return { ok: true, mode: r.mode, usedBy: r.usedBy };
}

function checkType(docType, domain) {
  if (!DOC_TYPES[docType] || !TYPES_BY_DOMAIN[domain]?.includes(docType)) throw new HttpError(400, '자료 종류를 다시 선택하세요.');
  return docType;
}

/** 자료 종류만 바꾼다(파일은 그대로). */
export function setDocType(id, docType) {
  const doc = activeDoc(id);
  run('UPDATE documents SET doc_type = ? WHERE id = ?', checkType(docType, doc.domain), doc.id);
  return docRow(doc.id);
}

/** 파일 바꾸기: 새 파일로 새 자료를 만들고(같은 제품·견적·설명), 이전 자료는 삭제 규칙대로 처리한다. */
export function replaceDocument(id, file, { docType } = {}, userId) {
  if (!file) throw new HttpError(400, '새 파일을 선택하세요.');
  const old = activeDoc(id);
  const type = docType ? checkType(docType, old.domain) : old.doc_type;
  const name = decodeUploadName(file.originalname);
  const r = tx(() => {
    const f = storeFile({ relDir: docRelDir(type, old.quote_id), fileName: name, buffer: file.buffer, mime: file.mimetype, category: type, userId });
    const newId = insert('documents', {
      title: name.replace(/\.[^.]+$/, ''),
      doc_type: type,
      domain: old.domain,
      item_id: old.item_id,
      quote_id: old.quote_id,
      file_id: f.id,
      description: old.description,
      created_by: userId,
    });
    return { newId, ...removeInTx(old) };
  });
  unlinkQuietly(r.unlink);
  return { ...docRow(r.newId), replaced: { mode: r.mode, usedBy: r.usedBy } };
}

export function docRow(id) {
  return one('SELECT d.*, f.original_name, f.size, f.mime FROM documents d JOIN files f ON f.id = d.file_id WHERE d.id = ?', id);
}
