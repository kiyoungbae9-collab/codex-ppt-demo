// 회사 로고: 환경설정에서 업로드한 로고가 있으면 그것을, 없으면 셀텍 공식 로고(기본 제공)를 쓴다.
// 화면(상단바·로그인·미리보기)과 발행 문서(견적서·기술지원 내역서 PDF)가 모두 이 함수를 거친다.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.js';
import { fileRecord, readFile } from './storage.js';

export const DEFAULT_LOGO_PATH = path.join(ROOT, 'server', 'assets', 'seltec-logo.png');
let defaultBuffer;

export function defaultLogo() {
  defaultBuffer ??= fs.readFileSync(DEFAULT_LOGO_PATH);
  return { mime: 'image/png', buffer: defaultBuffer, custom: false };
}

/** @returns {{ mime: string, buffer: Buffer, custom: boolean }} */
export function companyLogo(company) {
  const f = company?.logoFileId ? fileRecord(company.logoFileId) : null;
  if (f) {
    try {
      return { mime: f.mime, buffer: readFile(f), custom: true };
    } catch {
      // 업로드 파일이 사라졌으면 기본 로고로 대체 (발행 문서에 로고가 빠지지 않게)
    }
  }
  return defaultLogo();
}

export function companyLogoDataUri(company) {
  const { mime, buffer } = companyLogo(company);
  return `data:${mime};base64,${buffer.toString('base64')}`;
}
