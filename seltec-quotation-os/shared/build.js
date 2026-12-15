// 화면(web/dist) 빌드 표시: index.html 이 불러오는 /assets/ 스크립트·스타일 파일 이름.
// 빌드할 때마다 파일 이름이 바뀌므로, 서버의 index.html 과 열려 있는 화면을 비교해 새 버전을 알아챈다.
export function buildIdFromHtml(html) {
  const out = new Set();
  for (const m of String(html || '').matchAll(/<(script|link)\b[^>]*>/gi)) {
    const tag = m[0];
    if (m[1].toLowerCase() === 'link' && !/\brel=["']?stylesheet/i.test(tag)) continue;
    const u = /\b(?:src|href)=["'](\/assets\/[^"']+)["']/i.exec(tag);
    if (u) out.add(u[1]);
  }
  return [...out].sort().join(',');
}
