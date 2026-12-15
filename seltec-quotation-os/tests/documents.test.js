// 자료(브로셔·기술사양서) 수정·삭제: 안 쓴 자료는 파일까지 삭제, 발행된 견적·메일 기록에 쓰인 자료는 목록에서만 뺌
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { client, designProductData, startApp } from './helpers.js';

let app, staff, manager, items, smp, db;

before(async () => {
  app = await startApp();
  staff = client(app.base);
  manager = client(app.base);
  await staff.login('engineer', 'demo1234!');
  await manager.login('manager', 'demo1234!');
  items = (await manager.get('/api/items?domain=PRODUCT')).data;
  smp = items.find((i) => i.code === 'SMP-PLUS');
  db = await import('../server/db.js');
});
after(() => app.close());

async function upload(who, name, body, fields = {}) {
  const fd = new FormData();
  fd.append('docType', fields.docType || 'brochure');
  fd.append('domain', 'PRODUCT');
  fd.append('itemId', String(fields.itemId ?? smp.id));
  fd.append('file', new Blob([Buffer.from(body)], { type: 'application/pdf' }), name);
  const r = await who.raw('POST', '/api/documents', fd);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
}

async function replace(who, docId, name, body, docType) {
  const fd = new FormData();
  if (docType) fd.append('docType', docType);
  fd.append('file', new Blob([Buffer.from(body)], { type: 'application/pdf' }), name);
  return who.raw('POST', `/api/documents/${docId}/replace`, fd);
}

const diskPath = (fileId) => path.join(app.dir, 'files', db.one('SELECT stored_path FROM files WHERE id = ?', fileId).stored_path);
const listed = async (docId) => (await manager.get(`/api/documents?itemId=${smp.id}`)).data.some((d) => d.id === docId);

/** 자료를 첨부해 공식 발행한 견적 */
async function issuedWith(docId) {
  const data = { ...designProductData(items), attachments: [docId] };
  const q = await manager.post('/api/quotes', { businessType: 'PRODUCT', data });
  assert.equal(q.status, 200, JSON.stringify(q.data));
  const iss = await manager.post(`/api/quotes/${q.data.quote.id}/versions/${q.data.versions[0].id}/issue`, { confirmWarnings: true });
  assert.equal(iss.status, 200, JSON.stringify(iss.data));
  return iss.data;
}

test('권한: 담당자는 올리기만, 수정·파일 바꾸기·삭제는 승인권자·관리자만', async () => {
  const d = await upload(staff, '담당자 업로드.pdf', '%PDF-1.4 staff');
  assert.equal((await staff.put(`/api/documents/${d.id}`, { doc_type: 'spec' })).status, 403);
  assert.equal((await replace(staff, d.id, 'x.pdf', '%PDF x')).status, 403);
  assert.equal((await staff.del(`/api/documents/${d.id}`)).status, 403);
  assert.ok(await listed(d.id), '그대로 남음');
});

test('삭제: 어디에도 쓰이지 않은 자료는 자료·파일 기록과 실제 파일까지 삭제', async () => {
  const d = await upload(manager, '잘못 올린 브로셔.pdf', '%PDF-1.4 wrong');
  const file = diskPath(d.file_id);
  assert.ok(fs.existsSync(file));
  const r = await manager.del(`/api/documents/${d.id}`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.mode, 'deleted');
  assert.equal(fs.existsSync(file), false, '디스크에서도 삭제');
  assert.equal(db.one('SELECT COUNT(*) AS n FROM files WHERE id = ?', d.file_id).n, 0, '파일 기록 삭제');
  assert.equal(db.one('SELECT COUNT(*) AS n FROM documents WHERE id = ?', d.id).n, 0, '자료 기록 삭제');
  assert.equal((await manager.get(`/api/files/${d.file_id}`)).status, 404);
  assert.equal(await listed(d.id), false);
  assert.equal((await manager.del(`/api/documents/${d.id}`)).status, 404, '두 번 지우면 404');
});

test('삭제: 발행된 견적에 첨부된 자료는 목록에서만 빼고 원본 파일은 보존, 메일 첨부 후보에서도 빠짐', async () => {
  const d = await upload(manager, '발행에 쓴 브로셔.pdf', '%PDF-1.4 issued');
  const b = await issuedWith(d.id);
  const before = (await manager.get(`/api/quotes/${b.quote.id}/versions/${b.versions[0].id}/email`)).data;
  assert.ok(before.attachments.some((a) => a.fileId === d.file_id), '삭제 전에는 메일 첨부 후보');
  const r = await manager.del(`/api/documents/${d.id}`);
  assert.equal(r.data.mode, 'hidden');
  assert.match(r.data.usedBy, new RegExp(b.quote.quote_no));
  assert.equal(await listed(d.id), false, '목록에서 빠짐');
  assert.equal((await manager.get(`/api/files/${d.file_id}`)).data.toString(), '%PDF-1.4 issued', '원본 파일 보존');
  const after = (await manager.get(`/api/quotes/${b.quote.id}/versions/${b.versions[0].id}/email`)).data;
  assert.equal(after.attachments.some((a) => a.fileId === d.file_id), false, '메일 첨부 후보에서 빠짐');
});

test('삭제: 메일 발송 기록에 들어간 자료도 목록에서만 뺌', async () => {
  const d = await upload(manager, '메일에 보낸 자료.pdf', '%PDF-1.4 mailed');
  db.run(
    "INSERT INTO emails(to_addrs, subject, body_html, attachments_json, status) VALUES ('a@example.com', 't', 'b', ?, 'failed')",
    JSON.stringify([{ fileId: d.file_id, name: '메일에 보낸 자료.pdf' }]),
  );
  const r = await manager.del(`/api/documents/${d.id}`);
  assert.equal(r.data.mode, 'hidden');
  assert.match(r.data.usedBy, /메일 발송 기록 1건/);
  assert.ok(fs.existsSync(diskPath(d.file_id)), '원본 파일 보존');
});

test('DB 트리거: 쓰인 자료·발행 PDF·목록에 있는 파일은 직접 지워도 막힘', async () => {
  const used = await upload(manager, '트리거 시험.pdf', '%PDF-1.4 trig');
  const b = await issuedWith(used.id);
  assert.throws(() => db.run('DELETE FROM documents WHERE id = ?', used.id), /DOCUMENT_IN_USE/);
  assert.throws(() => db.run('DELETE FROM files WHERE id = ?', b.versions[0].pdf_file_id), /FILE_RECORD_IMMUTABLE/, '견적서 PDF');
  assert.throws(() => db.run('DELETE FROM files WHERE id = ?', used.file_id), /FILE_RECORD_IMMUTABLE/, '자료 목록에 있는 파일');
  assert.throws(() => db.run("UPDATE files SET original_name = 'x' WHERE id = ?", used.file_id), /FILE_RECORD_IMMUTABLE/, '파일 기록 변경');
});

test('파일 바꾸기: 안 쓴 자료는 새 파일로 바뀌고(제품 연결 유지·종류 변경) 이전 파일은 삭제', async () => {
  const d = await upload(manager, 'i4.0.pdf', '%PDF-1.4 old');
  const oldFile = diskPath(d.file_id);
  const r = await replace(manager, d.id, 'SMP-PLUS 기술사양서.pdf', '%PDF-1.4 new', 'spec');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.original_name, 'SMP-PLUS 기술사양서.pdf');
  assert.equal(r.data.doc_type, 'spec');
  assert.equal(r.data.item_id, smp.id, '같은 제품에 연결');
  assert.equal(r.data.replaced.mode, 'deleted');
  assert.equal(fs.existsSync(oldFile), false, '이전 파일 삭제');
  assert.equal(await listed(d.id), false);
  assert.ok(await listed(r.data.id));
  assert.equal((await manager.get(`/api/files/${r.data.file_id}`)).data.toString(), '%PDF-1.4 new');
  assert.equal((await replace(manager, r.data.id, 'x.pdf', '%PDF x', 'site_photo')).status, 400, '제품 자료에 맞지 않는 종류');
  assert.equal((await manager.raw('POST', `/api/documents/${r.data.id}/replace`, new FormData())).status, 400, '파일 없이');
});

test('파일 바꾸기: 발행된 견적에 쓰인 자료는 이전 파일을 보존(목록에서만 뺌)하고 새 자료가 목록에', async () => {
  const d = await upload(manager, '발행 후 교체.pdf', '%PDF-1.4 v1');
  await issuedWith(d.id);
  const r = await replace(manager, d.id, '발행 후 교체 v2.pdf', '%PDF-1.4 v2');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.replaced.mode, 'hidden');
  assert.equal((await manager.get(`/api/files/${d.file_id}`)).data.toString(), '%PDF-1.4 v1', '이전 파일 보존');
  assert.equal(await listed(d.id), false);
  assert.ok(await listed(r.data.id));
});

test('자료 종류 바꾸기: 제품 자료 종류만 허용, 없는 자료는 404', async () => {
  const d = await upload(manager, '종류 변경.pdf', '%PDF-1.4 type');
  const r = await manager.put(`/api/documents/${d.id}`, { doc_type: 'spec' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.doc_type, 'spec');
  assert.equal(r.data.file_id, d.file_id, '파일은 그대로');
  assert.equal((await manager.put(`/api/documents/${d.id}`, { doc_type: 'site_photo' })).status, 400);
  assert.equal((await manager.put(`/api/documents/${d.id}`, { doc_type: 'nope' })).status, 400);
  assert.equal((await manager.put('/api/documents/999999', { doc_type: 'spec' })).status, 404);
});

test('이전 버전 DB: 예전 "파일 삭제 금지" 트리거가 새 규칙으로 바뀜', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sqos-docs-'));
  try {
    const dbPath = path.join(dir, 'old.db');
    const dbModule = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../server/db.js');
    const script = `
      const { openDb, closeDb, getDb, all } = await import(${JSON.stringify(dbModule)});
      openDb(${JSON.stringify(dbPath)});
      getDb().exec("CREATE TRIGGER trg_files_no_delete BEFORE DELETE ON files BEGIN SELECT RAISE(ABORT, 'FILE_RECORD_IMMUTABLE'); END;");
      closeDb();
      openDb(${JSON.stringify(dbPath)});
      console.log(JSON.stringify(all("SELECT name FROM sqlite_master WHERE type = 'trigger' AND (tbl_name = 'files' OR tbl_name = 'documents') ORDER BY name").map((t) => t.name)));
    `;
    const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', script], { encoding: 'utf8', env: { ...process.env, SELTEC_DATA_DIR: dir } });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout.trim().split('\n').pop()), ['trg_documents_delete_guard', 'trg_files_delete_guard', 'trg_files_no_update']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
