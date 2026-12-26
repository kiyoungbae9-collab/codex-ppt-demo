import fs from 'node:fs';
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
// 디지털 트윈: DB 내용을 MD 파일로 자동 복제하는 폴더 (SELTEC_TWIN=0 이면 끈다).
// 이 폴더를 git 저장소로 만들고 origin 을 연결하면 자동 커밋·push 된다 (README 참고).
export const TWIN_ENABLED = process.env.SELTEC_TWIN !== '0';
export const TWIN_DIR = path.resolve(process.env.SELTEC_TWIN_DIR || path.join(DATA_DIR, 'twin'));
export const TWIN_PUSH_MINUTES = Number(process.env.SELTEC_TWIN_PUSH_MINUTES || 2);

// 운영을 다른 컴퓨터로 옮긴 뒤 남은 옛 사본: data/MOVED.txt 가 있으면 서버와 관리 도구가 DB 를 열지 않는다.
// 옛 자료로 서버가 켜져 같은 터널·트윈 저장소에 붙는 일을 막는다. 되돌릴 때만 이 파일을 지운다(README「옛 사본 잠그기」).
export const MOVED_PATH = path.join(DATA_DIR, 'MOVED.txt');
export function movedNotice() {
  if (!fs.existsSync(MOVED_PATH)) return null;
  const text = fs.readFileSync(MOVED_PATH, 'utf8').trim() || '이 컴퓨터의 견적 앱은 다른 서버로 옮겨졌습니다.';
  return `${text}\n\n(${MOVED_PATH} 파일이 있어 이 컴퓨터에서는 시작하지 않습니다)`;
}
