import fs from 'node:fs';
import path from 'node:path';
import { FILES_DIR } from './config.js';
import { one, run } from './db.js';
import { sha256 } from './security.js';

/** Windows 에서도 안전한 폴더/파일 이름 */
export function safeName(s, fallback = '_') {
  const v = String(s ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 80);
  return v || fallback;
}

/**
 * 파일을 저장하고 files 레코드를 만든다. 같은 경로가 이미 있으면 덮어쓰지 않고 실패한다(flag 'wx').
 * relDir 예: quotes/티티에스/PRODUCT/일금 이전팔백.../SEL-Q-P-20261211-001/V1.0
 */
export function storeFile({ relDir, fileName, buffer, mime, category, userId }) {
  const dir = path.join(FILES_DIR, ...relDir.split('/').map((p) => safeName(p)));
  fs.mkdirSync(dir, { recursive: true });
  let name = safeName(fileName, 'file');
  let full = path.join(dir, name);
  if (fs.existsSync(full)) {
    const ext = path.extname(name);
    const base = name.slice(0, name.length - ext.length);
    let i = 2;
    while (fs.existsSync(path.join(dir, `${base} (${i})${ext}`))) i++;
    name = `${base} (${i})${ext}`;
    full = path.join(dir, name);
  }
  fs.writeFileSync(full, buffer, { flag: 'wx' });
  const rel = path.relative(FILES_DIR, full).split(path.sep).join('/');
  const { id } = run(
    'INSERT INTO files(original_name, stored_path, mime, size, sha256, category, created_by) VALUES (?,?,?,?,?,?,?)',
    fileName,
    rel,
    mime || 'application/octet-stream',
    buffer.length,
    sha256(buffer),
    category || null,
    userId || null,
  );
  return one('SELECT * FROM files WHERE id = ?', id);
}

export function fileRecord(id) {
  return one('SELECT * FROM files WHERE id = ?', id);
}

export function absolutePath(fileRow) {
  const full = path.resolve(FILES_DIR, fileRow.stored_path);
  if (!full.startsWith(path.resolve(FILES_DIR))) throw new Error('잘못된 파일 경로');
  return full;
}

export function readFile(fileRow) {
  return fs.readFileSync(absolutePath(fileRow));
}

/** 업로드 파일명(busboy 가 latin1 로 해석한 UTF-8)을 복원 */
export function decodeUploadName(name) {
  const s = String(name || '');
  if (/[^\u0000-ÿ]/.test(s)) return s;
  const decoded = Buffer.from(s, 'latin1').toString('utf8');
  return decoded.includes('�') ? s : decoded;
}
