import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, DB_PATH, FILES_DIR, ROOT, movedNotice } from './config.js';

let db;

export function openDb(file = DB_PATH) {
  const moved = movedNotice();
  if (moved) throw Object.assign(new Error(moved), { code: 'SELTEC_MOVED' });
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(FILES_DIR, { recursive: true });
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(fs.readFileSync(path.join(ROOT, 'server', 'schema.sql'), 'utf8'));
  migrate();
  return db;
}

// 이전 버전 DB 에 새 칸을 더한다 (CREATE TABLE IF NOT EXISTS 는 있는 표를 바꾸지 않으므로)
const ADDED_COLUMNS = {
  price_items: [['specification', 'TEXT'], ['spec_details', 'TEXT'], ['lead_time', 'TEXT'], ['warranty_months', 'INTEGER'], ['group_name', 'TEXT']],
};

function migrate() {
  for (const [table, cols] of Object.entries(ADDED_COLUMNS)) {
    const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    for (const [name, type] of cols) if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  }
  // 이전 버전의 '상위 제품 1개'(parent_id) → 여러 제품 연결표(item_products)로 옮긴다
  db.exec(`BEGIN;
    INSERT OR IGNORE INTO item_products(item_id, product_id) SELECT id, parent_id FROM price_items WHERE parent_id IS NOT NULL;
    UPDATE price_items SET parent_id = NULL WHERE parent_id IS NOT NULL;
    COMMIT;`);
  // 예전 '파일은 절대 삭제 금지' 트리거 → 안 쓴 자료실 파일만 지울 수 있는 trg_files_delete_guard(schema.sql)로 바뀜
  db.exec('DROP TRIGGER IF EXISTS trg_files_no_delete');
}

export function getDb() {
  if (!db) throw new Error('DB not opened');
  return db;
}

export function closeDb() {
  if (db) db.close();
  db = undefined;
}

const plain = (row) => (row ? { ...row } : row);

export function one(sql, ...params) {
  return plain(getDb().prepare(sql).get(...params));
}

export function all(sql, ...params) {
  return getDb().prepare(sql).all(...params).map(plain);
}

export function run(sql, ...params) {
  const r = getDb().prepare(sql).run(...params);
  return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
}

let txDepth = 0;
export function tx(fn) {
  const d = getDb();
  if (txDepth > 0) return fn();
  d.exec('BEGIN IMMEDIATE');
  txDepth++;
  try {
    const out = fn();
    d.exec('COMMIT');
    return out;
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  } finally {
    txDepth--;
  }
}

/** 순번 발급: key 별로 1,2,3... (트랜잭션 안에서 호출) */
export function nextSequence(key) {
  run('INSERT INTO sequences(key, value) VALUES (?, 1) ON CONFLICT(key) DO UPDATE SET value = value + 1', key);
  return one('SELECT value FROM sequences WHERE key = ?', key).value;
}

export function peekSequence(key) {
  const r = one('SELECT value FROM sequences WHERE key = ?', key);
  return (r?.value || 0) + 1;
}
