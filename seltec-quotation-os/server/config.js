import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..');

// 데이터 폴더(DB, 저장 문서, 암호화 키)는 SELTEC_DATA_DIR 로 바꿀 수 있다.
export const DATA_DIR = path.resolve(process.env.SELTEC_DATA_DIR || path.join(ROOT, 'data'));
export const FILES_DIR = path.join(DATA_DIR, 'files');
export const DB_PATH = path.join(DATA_DIR, 'quotation.db');
export const KEY_PATH = path.join(DATA_DIR, 'secret.key');
export const WEB_DIST = path.join(ROOT, 'web', 'dist');
export const PORT = Number(process.env.PORT || 8080);
export const HOST = process.env.HOST || '0.0.0.0';
export const SESSION_HOURS = Number(process.env.SESSION_HOURS || 12);
// 로그인 화면에서 '로그인 상태 유지'를 고르면: 로그아웃하거나 비밀번호를 바꿀 때까지(최대 이 날짜 수) 유지
export const REMEMBER_DAYS = Number(process.env.REMEMBER_DAYS || 365);
