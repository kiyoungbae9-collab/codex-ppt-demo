// 지금 서버에 올라가 있는 화면 빌드 표시 (index.html 이 바뀔 때만 다시 읽음)
import fs from 'node:fs';
import path from 'node:path';
import { WEB_DIST } from './config.js';
import { buildIdFromHtml } from '../shared/build.js';

const cache = new Map();

export function webBuild(file = path.join(WEB_DIST, 'index.html')) {
  try {
    const mtime = fs.statSync(file).mtimeMs;
    const hit = cache.get(file);
    if (hit && hit.mtime === mtime) return hit.id;
    const id = buildIdFromHtml(fs.readFileSync(file, 'utf8'));
    cache.set(file, { mtime, id });
    return id;
  } catch {
    return ''; // 아직 빌드하지 않음(개발 모드)
  }
}
