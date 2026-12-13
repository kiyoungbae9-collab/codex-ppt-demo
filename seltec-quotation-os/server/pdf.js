// HTML → PDF (Chromium). 공식 견적서 미리보기와 같은 HTML 템플릿을 그대로 인쇄한다.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';
import { fontFaceCss } from '../shared/templateCommon.js';

const require = createRequire(import.meta.url);
let browserPromise;
let fontCssCache;

export function fontsDir() {
  return path.dirname(require.resolve('pretendard/dist/web/static/woff2/Pretendard-Regular.woff2'));
}

/** PDF 용 폰트는 data URI 로 포함해 서버 폰트 설치 여부와 관계없이 한글이 동일하게 출력되도록 한다. */
export function embeddedFontCss() {
  if (fontCssCache) return fontCssCache;
  const dir = fontsDir();
  const map = {};
  for (const [w, name] of Object.entries({ 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold' })) {
    map[w] = `data:font/woff2;base64,${fs.readFileSync(path.join(dir, `Pretendard-${name}.woff2`)).toString('base64')}`;
  }
  fontCssCache = fontFaceCss(map);
  return fontCssCache;
}

async function launch() {
  const attempts = [];
  if (process.env.PDF_BROWSER_PATH) attempts.push({ executablePath: process.env.PDF_BROWSER_PATH });
  attempts.push({}); // npx playwright install chromium 으로 설치한 브라우저
  attempts.push({ channel: 'msedge' }); // Windows 사내 PC: 기본 설치된 Microsoft Edge
  attempts.push({ channel: 'chrome' });
  let lastErr;
  for (const opt of attempts) {
    try {
      return await chromium.launch({ headless: true, args: ['--no-sandbox', '--font-render-hinting=none'], ...opt });
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`PDF 생성용 브라우저를 찾을 수 없습니다. README 의 'PDF 브라우저 설정'을 확인하세요. (${lastErr?.message?.split('\n')[0]})`);
}

async function browser() {
  if (!browserPromise) {
    browserPromise = launch().catch((e) => {
      browserPromise = undefined;
      throw e;
    });
  }
  const b = await browserPromise;
  if (!b.isConnected()) {
    browserPromise = undefined;
    return browser();
  }
  return b;
}

const DEFAULT_MARGIN = { top: '11mm', right: '11mm', bottom: '13mm', left: '11mm' };

/** margin 은 문서 템플릿의 @page 여백과 같게 넘긴다 (바닥글도 같은 좌우 여백에 맞춘다) */
export async function htmlToPdf(html, { footer = '', margin = DEFAULT_MARGIN } = {}) {
  const b = await browser();
  const page = await b.newPage();
  try {
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const safeFooter = String(footer).replace(/[<>&]/g, '');
    return await page.pdf({
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate: `<div style="font-size:7px;width:100%;padding:0 ${margin.right} 0 ${margin.left};color:#777;display:flex;justify-content:space-between;font-family:Arial,sans-serif"><span>${safeFooter}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
      margin,
    });
  } finally {
    await page.close();
  }
}

export async function closePdfBrowser() {
  if (browserPromise) {
    const b = await browserPromise.catch(() => null);
    browserPromise = undefined;
    if (b) await b.close();
  }
}
