// 견적 문서 템플릿 공통 도우미
export const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const nl2br = (v) => esc(v).replace(/\n/g, '<br>');

// 회사 로고 <img>. logoSrc 는 서버(PDF)에서는 data URI, 화면 미리보기에서는 /api/settings/logo.
// 업로드 로고가 없으면 서버가 셀텍 공식 로고를 넘겨주므로 발행 문서에는 항상 로고가 들어간다.
export const logoImg = (o, cls = '') => (o.logoSrc ? `<img class="${cls}" src="${esc(o.logoSrc)}" alt="SELTEC">` : '');

/** 웹 폰트(Pretendard) @font-face. base 는 '/fonts/' 같은 URL 접두사, 또는 weight→dataURI 맵 */
export function fontFaceCss(src) {
  const weights = { 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold' };
  return Object.entries(weights)
    .map(([w, name]) => {
      const url = typeof src === 'string' ? `${src}Pretendard-${name}.woff2` : src?.[w];
      return url ? `@font-face{font-family:'Pretendard';font-weight:${w};font-style:normal;src:url('${url}') format('woff2');}` : '';
    })
    .join('');
}
