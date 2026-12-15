// 브라우저 종단 간(E2E) 테스트: 실제 화면을 조작해 견적 업무 전체 흐름을 확인한다.
//   npm run build && npm run e2e
// 임시 데이터 폴더 + 로컬 SMTP 서버(테스트용)로 실행하므로 운영 데이터에 영향을 주지 않는다.
// 스크린샷: E2E_OUT 폴더(기본 e2e-output/)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { SMTPServer } from 'smtp-server';
import { startApp } from '../tests/helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.env.E2E_OUT || path.join(ROOT, 'e2e-output'));
fs.mkdirSync(OUT, { recursive: true });
if (!fs.existsSync(path.join(ROOT, 'web', 'dist', 'index.html'))) {
  console.error('web/dist 가 없습니다. 먼저 npm run build 를 실행하세요.');
  process.exit(1);
}

const SMTP_USER = 'seltec@example.com';
const SMTP_PASS = 'e2e-app-password';
const NEW_PW = 'Seltec-e2e-2026!';
const results = [];
const inbox = [];

async function step(name, fn) {
  const t = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t });
    console.log(`  ✔ ${name} (${Date.now() - t}ms)`);
  } catch (e) {
    results.push({ name, ok: false, error: e.message.split('\n')[0] });
    console.log(`  ✖ ${name}\n    ${e.message.split('\n').slice(0, 4).join('\n    ')}`);
    throw e;
  }
}
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

const smtp = new SMTPServer({
  secure: false, allowInsecureAuth: true, disabledCommands: ['STARTTLS'], logger: false,
  onAuth: (a, _s, cb) => (a.username === SMTP_USER && a.password === SMTP_PASS ? cb(null, { user: a.username }) : cb(Object.assign(new Error('Invalid login'), { responseCode: 535 }))),
  onData(stream, session, cb) {
    const c = [];
    stream.on('data', (d) => c.push(d));
    stream.on('end', () => { inbox.push({ to: session.envelope.rcptTo.map((r) => r.address), raw: Buffer.concat(c).toString() }); cb(null, 'OK'); });
  },
});
const smtpPort = await new Promise((r) => smtp.listen(0, '127.0.0.1', () => r(smtp.server.address().port)));
const app = await startApp({ demo: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.E2E_BROWSER_PATH || undefined, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1680, height: 1000 }, deviceScaleFactor: Number(process.env.E2E_SCALE || 1), locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('console', (m) => m.type() === 'error' && pageErrors.push(m.text()));
page.on('dialog', (d) => d.accept());
const shot = (name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
const go = async (hash) => {
  await page.goto(`${app.base}/#${hash}`);
  await page.waitForLoadState('networkidle');
};
const api = {
  get: async (u) => (await context.request.get(app.base + u)).json(),
  put: async (u, b) => (await context.request.put(app.base + u, { data: b })).json(),
};
const smtpSettings = (password) => ({ host: '127.0.0.1', port: smtpPort, secure: false, ignoreTLS: true, user: SMTP_USER, fromName: '(주)셀텍', fromAddress: SMTP_USER, timeoutSec: 5, password });

let failed = false;
try {
  console.log(`E2E: ${app.base}`);

  await step('로그인 + 초기 비밀번호 강제 변경', async () => {
    await page.goto(app.base);
    await page.locator('input').first().fill('admin');
    await page.locator('input[type="password"]').fill('seltec1234!');
    await page.keyboard.press('Enter');
    await page.getByText('초기 비밀번호를 사용 중입니다').waitFor();
    const pw = page.locator('.modal input[type="password"]');
    await pw.nth(0).fill('seltec1234!');
    await pw.nth(1).fill(NEW_PW);
    await pw.nth(2).fill(NEW_PW);
    await page.locator('.modal button', { hasText: '변경' }).click();
    await page.getByText('초기 비밀번호를 사용 중입니다').waitFor({ state: 'detached' });
    expect((await api.get('/api/auth/me')).user.mustChangePassword === false, '비밀번호 변경 후에도 변경 요구가 남아 있음');
  });

  await step('표준가격: 승인 대기 단가를 화면에서 승인', async () => {
    await go('/product/prices');
    const table = page.getByTestId('pending-table');
    await table.waitFor();
    const n = await table.locator('tbody tr').count();
    expect(n >= 5, `승인 대기 ${n}건`);
    await shot('01_price_pending');
    for (let i = 0; i < n; i++) {
      await table.locator('tbody tr').first().getByRole('button', { name: '승인' }).click();
      await page.waitForTimeout(250);
    }
    await table.waitFor({ state: 'detached' });
    const items = await api.get('/api/items?domain=PRODUCT');
    expect(items.find((i) => i.code === 'SMP-PLUS').approved_price === 18500000, 'SMP-PLUS 승인 단가 미반영');
  });

  const SMTP_OK = smtpSettings(SMTP_PASS);
  await api.put('/api/settings/smtp', SMTP_OK);

  let productQuoteUrl;
  await step('제품 견적 작성: 시안 구성 입력 → 금액 28,685,000 / 31,553,500', async () => {
    await go('/product/new');
    await page.getByTestId('customer').fill('티티에스');
    await page.locator('.pop .o', { hasText: '티티에스' }).first().click();
    await page.getByPlaceholder('고객 담당자').fill('홍길동');
    await page.getByTestId('contact-email').fill('buyer@example.com');
    await page.getByTestId('project').fill('가공라인 절삭유 자동희석 설비 도입');

    const addProduct = async (q) => {
      await page.getByTestId('add-product').click();
      await page.getByPlaceholder('품목명·코드 검색').fill(q);
      await page.locator('.modal tr.click').first().click();
    };
    await addProduct('SMP-PLUS');
    await page.getByTestId('add-child').click();
    await page.getByPlaceholder('품목명·코드 검색').fill('자동정수위');
    await page.locator('.modal tr.click').first().click();
    await page.locator('[data-testid="items-table"] tr.child.sel td:nth-child(5) input').fill('7');
    await addProduct('CLEANFIT-FS');
    await page.waitForTimeout(300);
    const supply = await page.getByTestId('sum-supply').innerText();
    const total = await page.getByTestId('sum-total').innerText();
    await shot('02_product_editor');
    expect(supply.includes('28,685,000'), `공급가액 ${supply}`);
    expect(total.includes('31,553,500'), `합계 ${total}`);
    expect((await page.getByTestId('items-total').innerText()).includes('28,685,000'), '품목 합계 불일치');
  });

  await step('임시저장 → 견적번호 SEL-Q-P-YYYYMMDD-001 확정', async () => {
    await page.getByTestId('btn-save').click();
    await page.waitForURL(/#\/quotes\/\d+/);
    productQuoteUrl = page.url();
    await page.waitForTimeout(400);
    const no = await page.getByTestId('quote-no').inputValue();
    expect(/^SEL-Q-P-\d{8}-001$/.test(no), `견적번호 ${no}`);
  });

  let productPdfId;
  await step('검토 및 공식 발행 → PDF 생성, 발행본 읽기 전용', async () => {
    await page.getByTestId('btn-issue').click();
    await page.getByTestId('btn-issue-confirm').waitFor();
    if (await page.getByTestId('confirm-warnings').count()) await page.getByTestId('confirm-warnings').check();
    await shot('03_issue_review');
    await page.getByTestId('btn-issue-confirm').click();
    await page.getByRole('heading', { name: '공식 발행 완료' }).waitFor({ timeout: 30000 });
    await shot('04_issued');
    const id = Number(productQuoteUrl.match(/quotes\/(\d+)/)[1]);
    const q = await api.get(`/api/quotes/${id}`);
    productPdfId = q.versions[0].pdf_file_id;
    expect(q.versions[0].status === 'issued' && productPdfId, '발행 상태 아님');
    const pdf = await context.request.get(`${app.base}/api/files/${productPdfId}`);
    expect((await pdf.body()).subarray(0, 5).toString() === '%PDF-', 'PDF 아님');
  });

  await step('이메일 발송(SMTP) → 발송 완료, PDF 첨부', async () => {
    await page.locator('.modal').getByRole('button', { name: '이메일 발송' }).click();
    await page.getByTestId('email-to').waitFor();
    expect((await page.getByTestId('email-to').inputValue()).includes('buyer@example.com'), '수신자 자동 입력 안 됨');
    await shot('05_email_composer');
    await page.getByTestId('email-send').click();
    const res = page.getByTestId('email-result');
    await res.waitFor({ timeout: 20000 });
    const text = await res.innerText();
    expect(text.includes('발송 완료'), text);
    expect(inbox.length === 1 && /application\/pdf/i.test(inbox[0].raw), '수신 메일에 PDF 첨부 없음');
    await page.locator('.modal').getByRole('button', { name: '닫기', exact: true }).last().click();
    await page.getByTestId('readonly-banner').waitFor();
  });

  await step('새 버전(가격 협상) → V2.0 작성 중, V1.0 PDF 보존', async () => {
    await page.getByTestId('btn-newver').click();
    await page.locator('.modal .seg button', { hasText: '가격 협상' }).click();
    await page.locator('.modal input.inp').last().fill('고객 요청 단가 조정');
    await page.locator('.modal').getByRole('button', { name: '만들기' }).click();
    await page.getByTestId('btn-issue').waitFor();
    const id = Number(productQuoteUrl.match(/quotes\/(\d+)/)[1]);
    const q = await api.get(`/api/quotes/${id}`);
    expect(q.versions.length === 2 && q.versions[1].label === 'V2.0' && q.versions[1].status === 'draft', '새 버전 생성 실패');
    expect(q.versions[0].pdf_file_id === productPdfId && q.versions[0].status === 'issued', 'V1.0 발행본 변경됨');
    expect(q.quote.status === 'negotiating', `상태 ${q.quote.status}`);
    await shot('06_new_version');
  });

  let ticketId;
  await step('AS 접수 등록 (한빛정밀 SMP-PLUS)', async () => {
    await go('/service/tickets');
    await page.getByTestId('ticket-add').click();
    await page.getByTestId('ticket-customer').selectOption({ label: '한빛정밀' });
    const eqSelect = page.locator('.modal select').nth(3);
    await page.waitForFunction((el) => el.options.length > 1, await eqSelect.elementHandle());
    await eqSelect.selectOption({ index: 1 });
    await page.getByTestId('ticket-symptom').fill('자동정수위 밸브 재발 불량, 탱크 수위 과다');
    await page.getByTestId('ticket-save').click();
    await page.locator('.modal').waitFor({ state: 'detached' });
    const list = await api.get('/api/as-tickets');
    ticketId = list.find((t) => t.symptom?.startsWith('자동정수위 밸브 재발'))?.id;
    expect(ticketId, '접수 저장 실패');
  });

  let serviceQuoteId;
  await step('AS 견적 작성: 접수 연결·장비 자동 입력·비용 입력·기술지원 내역서', async () => {
    await go('/service/tickets');
    await page.getByTestId(`ticket-quote-${ticketId}`).click();
    await page.waitForURL(/service\/new/);
    await page.waitForLoadState('networkidle');
    expect((await page.getByTestId('eq-model').inputValue()) === 'SMP-PLUS', '장비 모델 자동 입력 안 됨');
    await page.getByTestId('tech-cause').fill('정수위 밸브 플로트 고착');
    await page.getByTestId('tech-workScope').fill('1. 자동정수위 밸브 교체\n2. 희석 농도 재설정 및 시운전');
    const rows = page.locator('[data-testid="costs-table"] tr.child');
    const fillRow = async (i, name, qty, price) => {
      const r = rows.nth(i);
      await r.locator('td:nth-child(2) input').fill(name);
      await r.locator('td:nth-child(4) input').fill(String(qty));
      await r.locator('td:nth-child(5) input').fill(String(price));
    };
    await page.getByTestId('add-cost-manual').selectOption('parts');
    await fillRow(0, '자동정수위 밸브(소형)', 1, 55000);
    await page.getByTestId('add-cost-manual').selectOption('labor');
    await fillRow(1, '엔지니어 기술지원비', 3, 70000);
    await page.getByTestId('add-cost-manual').selectOption('travel');
    await fillRow(2, '출장비 (경기)', 1, 100000);
    await page.getByTestId('costs-total').click();
    const tot = await page.getByTestId('costs-total').innerText();
    expect(tot.includes('365,000'), `AS 비용 합계 ${tot}`);
    await page.getByTestId('tech-detail').check();
    await shot('07_service_editor');
    await page.getByTestId('btn-save').click();
    await page.waitForURL(/#\/quotes\/\d+/);
    serviceQuoteId = Number(page.url().match(/quotes\/(\d+)/)[1]);
    const no = await page.getByTestId('quote-no').inputValue();
    expect(/^SEL-Q-AS-\d{8}-001$/.test(no), `AS 견적번호 ${no}`);
  });

  await step('AS 견적 발행 → 견적서 + 기술지원 내역서 PDF', async () => {
    await page.getByTestId('btn-issue').click();
    await page.getByTestId('btn-issue-confirm').waitFor();
    if (await page.getByTestId('confirm-warnings').count()) await page.getByTestId('confirm-warnings').check();
    await page.getByTestId('btn-issue-confirm').click();
    await page.getByRole('heading', { name: '공식 발행 완료' }).waitFor({ timeout: 30000 });
    const q = await api.get(`/api/quotes/${serviceQuoteId}`);
    expect(q.versions[0].pdf_file_id && q.versions[0].detail_pdf_file_id, '기술지원 내역서 PDF 없음');
  });

  await step('발송 실패(인증 오류) → 원인 표시 → 설정 수정 후 재발송 성공', async () => {
    await api.put('/api/settings/smtp', smtpSettings('wrong-password'));
    await page.locator('.modal').getByRole('button', { name: '이메일 발송' }).click();
    await page.getByTestId('email-to').waitFor();
    if (!(await page.getByTestId('email-to').inputValue())) await page.getByTestId('email-to').fill('담당자 <service@example.com>');
    await page.getByTestId('email-send').click();
    const res = page.getByTestId('email-result');
    await res.waitFor({ timeout: 20000 });
    let text = await res.innerText();
    expect(text.includes('발송 실패') && text.includes('EAUTH'), text);
    await shot('08_email_failed');
    await api.put('/api/settings/smtp', SMTP_OK);
    await page.locator('.modal').getByRole('button', { name: '재발송' }).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="email-result"]')?.innerText.includes('발송 완료'), null, { timeout: 20000 });
    text = await res.innerText();
    expect(text.includes('발송 완료'), text);
    const att = /application\/pdf[\s\S]*application\/pdf/i.test(inbox.at(-1).raw);
    expect(att, '견적서·기술지원 내역서 2개 PDF 첨부 아님');
    await page.locator('.modal').getByRole('button', { name: '닫기', exact: true }).last().click();
  });

  await step('발송 이력: 실패 1건·재발송 성공 기록', async () => {
    await go('/emails');
    await page.getByTestId('email-table').waitFor();
    const emails = await api.get('/api/emails');
    expect(emails.filter((e) => e.status === 'failed').length === 1 && emails.filter((e) => e.status === 'sent').length === 2, '발송 기록 불일치');
    expect(emails.some((e) => e.retry_of), '재발송 연결 기록 없음');
    await shot('09_email_logs');
  });

  await step('대시보드(제품·AS·통합) 표시', async () => {
    await go('/dashboard');
    await page.getByRole('tab', { name: '제품 도입', exact: true }).click();
    await page.getByTestId('kpi-new').waitFor();
    await shot('10_dashboard_product');
    await page.getByRole('tab', { name: 'AS 기술지원', exact: true }).click();
    await page.getByTestId('kpi-tickets').waitFor();
    await shot('11_dashboard_service');
    await page.getByRole('tab', { name: '통합 통계', exact: true }).click();
    await page.waitForTimeout(400);
    const d = await api.get('/api/dashboard');
    expect(d.product.newCount === 1 && d.product.newAmount === 28685000 && d.service.ticketCount >= 1, '대시보드 집계 이상');
  });

  await step('발행본 화면: 수정 불가 배너, 미리보기', async () => {
    const id = Number(productQuoteUrl.match(/quotes\/(\d+)/)[1]);
    const q = await api.get(`/api/quotes/${id}`);
    await go(`/quotes/${id}?v=${q.versions[0].id}`);
    await page.getByTestId('readonly-banner').waitFor();
    expect(!(await page.getByTestId('btn-save').count()), '발행본에 저장 버튼 노출');
    await shot('12_issued_readonly');
  });

  await step('새 버전 알림: 같은 버전이면 없음 → 서버가 바뀌면 알림 → [나중에] 숨김 → [새로 고침]', async () => {
    await go('/dashboard');
    await page.waitForTimeout(500);
    expect(!(await page.getByTestId('update-banner').count()), '같은 버전인데 알림이 뜸');
    // 서버가 새 빌드로 바뀐 상황: 확인 응답만 바꿔서 흉내 냄
    const fake = (route) => route.fulfill({ json: { ok: true, version: '1.1.0', build: '/assets/index-NEW.js' } });
    await page.route('**/api/health', fake);
    await page.reload();
    await page.getByTestId('update-banner').waitFor();
    await shot('13_update_banner');
    await page.getByTestId('update-later').click();
    expect(!(await page.getByTestId('update-banner').count()), '[나중에] 후에도 알림이 남음');
    await page.unroute('**/api/health', fake);
    await page.reload();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(300);
    expect(!(await page.getByTestId('update-banner').count()), '새로 고침 후(실제 버전 일치)에도 알림이 남음');
  });

  expect(pageErrors.length === 0, `브라우저 오류: ${pageErrors.join(' | ')}`);
} catch {
  failed = true;
} finally {
  if (pageErrors.length) console.log(`브라우저 콘솔 오류 ${pageErrors.length}건:\n  ${pageErrors.slice(0, 10).join('\n  ')}`);
  await browser.close();
  await app.close();
  await new Promise((r) => smtp.close(r));
  const passed = results.filter((r) => r.ok).length;
  console.log(`\nE2E 결과: ${passed}/${results.length} 단계 통과${failed ? ' (실패로 중단)' : ''} · 스크린샷: ${OUT}`);
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ at: new Date().toISOString(), passed, total: results.length, failed, results, pageErrors }, null, 2));
  process.exit(failed ? 1 : 0);
}
