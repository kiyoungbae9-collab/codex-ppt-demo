// 견적서 파일명·메일 제목에 업체명: 견적서_업체명_견적번호_버전.pdf, [(주)셀텍] 업체명 - 건명 견적서 송부
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seltec-names-'));
process.env.SELTEC_DATA_DIR = dir;
const { openDb, closeDb, run } = await import('../server/db.js');
const { issuedPdfName, issuedFileName } = await import('../server/filenames.js');
const { getSetting, setSetting, DEFAULTS } = await import('../server/settings.js');
openDb();
test.after(() => {
  closeDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('파일명: 견적서_업체명_번호_버전, 파일 이름에 못 쓰는 글자는 바꾸고 긴 업체명은 줄임', () => {
  const v = { quoteNo: 'SEL-Q-P-20261226-001', label: 'V1.0' };
  assert.equal(issuedPdfName('quote', { ...v, customerName: '(주)한빛산업' }), '견적서_(주)한빛산업_SEL-Q-P-20261226-001_V1.0.pdf');
  assert.equal(issuedPdfName('detail', { ...v, customerName: '㈜한빛 산업' }), '기술지원내역서_㈜한빛 산업_SEL-Q-P-20261226-001_V1.0.pdf');
  assert.equal(issuedPdfName('quote', { ...v, customerName: 'A/S: 한빛*산업?' }), '견적서_A_S_ 한빛_산업__SEL-Q-P-20261226-001_V1.0.pdf');
  assert.equal(issuedPdfName('quote', { ...v, customerName: '' }), '견적서_SEL-Q-P-20261226-001_V1.0.pdf');
  assert.equal(issuedPdfName('quote', { ...v, customerName: '가'.repeat(60) }), `견적서_${'가'.repeat(40)}_SEL-Q-P-20261226-001_V1.0.pdf`);
});

test('예전에 발행한 PDF(업체명 없는 이름으로 저장)도 내려받기·첨부 이름은 업체명 포함, 저장 기록은 그대로', () => {
  const q = run("INSERT INTO quotes(quote_no, business_type, status) VALUES ('SEL-Q-AS-20261201-001', 'SERVICE', 'issued')").id;
  const file = (name, p) => run("INSERT INTO files(original_name, stored_path, mime, size, sha256, category) VALUES (?, ?, 'application/pdf', 1, 'x', 'quote_pdf')", name, p).id;
  const pdf = file('견적서_SEL-Q-AS-20261201-001_V1.0.pdf', 'old/a.pdf');
  const detail = file('기술지원내역서_SEL-Q-AS-20261201-001_V1.0.pdf', 'old/b.pdf');
  const other = file('카탈로그.pdf', 'docs/c.pdf');
  const data = JSON.stringify({ header: { customerName: '티티에스' } });
  run("INSERT INTO quote_versions(quote_id, version_no, label, revision_type, status, data_json, pdf_file_id, detail_pdf_file_id) VALUES (?, 1, 'V1.0', '최초', 'issued', ?, ?, ?)", q, data, pdf, detail);
  assert.equal(issuedFileName(pdf), '견적서_티티에스_SEL-Q-AS-20261201-001_V1.0.pdf');
  assert.equal(issuedFileName(detail), '기술지원내역서_티티에스_SEL-Q-AS-20261201-001_V1.0.pdf');
  assert.equal(issuedFileName(other), null, '견적 PDF 가 아닌 자료는 원래 이름');
});

test('메일 제목: 새 기본은 업체명 포함, 예전 기본 제목이 저장돼 있으면 새 기본으로, 직접 바꾼 제목은 그대로', () => {
  assert.equal(getSetting('email').PRODUCT.subject, '[(주)셀텍] {customer} - {project} 견적서 송부 ({quoteNo} {version})');
  assert.equal(getSetting('email').SERVICE.subject, '[(주)셀텍] {customer} - {equipment} AS·기술지원 견적서 송부 ({quoteNo} {version})');
  const legacy = structuredClone(DEFAULTS.email);
  legacy.PRODUCT.subject = '[(주)셀텍] {project} 견적서 송부 ({quoteNo} {version})';
  legacy.SERVICE.subject = '[(주)셀텍] {equipment} AS·기술지원 견적서 송부 ({quoteNo} {version})';
  legacy.PRODUCT.closing = '맺음말을 고쳐 저장';
  setSetting('email', legacy);
  const e = getSetting('email');
  assert.match(e.PRODUCT.subject, /\{customer\} - \{project\}/);
  assert.match(e.SERVICE.subject, /\{customer\} - \{equipment\}/);
  assert.equal(e.PRODUCT.closing, '맺음말을 고쳐 저장', '다른 칸은 저장한 대로');
  setSetting('email', { ...legacy, PRODUCT: { ...legacy.PRODUCT, subject: '견적 드립니다 - {project}' } });
  assert.equal(getSetting('email').PRODUCT.subject, '견적 드립니다 - {project}');
});
