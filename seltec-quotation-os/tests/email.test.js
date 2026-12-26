// 이메일 발송: 로컬 SMTP 서버(smtp-server)로 실제 SMTP 대화를 검증한다.
// (Daum SMTP 실서버는 이 테스트 환경에서 접속할 수 없으므로 동일 프로토콜의 로컬 서버로 대체)
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { SMTPServer } from 'smtp-server';
import { client, designProductData, startApp } from './helpers.js';

const SMTP_USER = 'seltec@example.com';
const SMTP_PASS = 'test-app-password';

let app;
let admin;
let smtp;
let smtpPort;
const inbox = [];
let issued; // { quoteId, versionId, pdfFileId }

function startSmtp() {
  smtp = new SMTPServer({
    secure: false,
    authOptional: false,
    allowInsecureAuth: true,
    disabledCommands: ['STARTTLS'],
    logger: false,
    onAuth(auth, _session, cb) {
      if (auth.username === SMTP_USER && auth.password === SMTP_PASS) return cb(null, { user: auth.username });
      return cb(Object.assign(new Error('Invalid username or password'), { responseCode: 535 }));
    },
    onRcptTo(address, _session, cb) {
      if (address.address.endsWith('@reject.example.com')) return cb(Object.assign(new Error('No such user'), { responseCode: 550 }));
      cb();
    },
    onData(stream, session, cb) {
      const chunks = [];
      stream.on('data', (c) => chunks.push(c));
      stream.on('end', () => {
        inbox.push({ from: session.envelope.mailFrom.address, to: session.envelope.rcptTo.map((r) => r.address), raw: Buffer.concat(chunks).toString('utf8') });
        cb(null, 'Queued');
      });
    },
  });
  return new Promise((resolve) => smtp.listen(0, '127.0.0.1', () => resolve(smtp.server.address().port)));
}

async function freePort() {
  const s = net.createServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address();
  await new Promise((r) => s.close(r));
  return port;
}

const smtpSettings = (over = {}) => ({
  host: '127.0.0.1', port: smtpPort, secure: false, ignoreTLS: true, user: SMTP_USER, fromName: '(주)셀텍', fromAddress: SMTP_USER, timeoutSec: 5, defaultCc: '', defaultBcc: '', ...over,
});

test.before(async () => {
  smtpPort = await startSmtp();
  app = await startApp();
  admin = client(app.base);
  await admin.login('admin', 'seltec1234!');
  await admin.post('/api/auth/password', { currentPassword: 'seltec1234!', newPassword: 'Seltec-test-2026!' });

  // 승인된 단가로 제품 견적 작성 → 발행
  for (const p of (await admin.get('/api/prices/pending?domain=PRODUCT')).data) await admin.post(`/api/prices/${p.id}/approve`, {});
  const items = (await admin.get('/api/items?domain=PRODUCT')).data;
  const data = designProductData(items);
  data.emailPrefs = { cc: 'cc@example.com', bcc: '', intro: '요청하신 견적서를 송부드립니다.' };
  const q = (await admin.post('/api/quotes', { businessType: 'PRODUCT', data })).data;
  const iss = await admin.post(`/api/quotes/${q.quote.id}/versions/${q.versions[0].id}/issue`, { confirmWarnings: true });
  assert.equal(iss.status, 200, JSON.stringify(iss.data));
  issued = { quoteId: q.quote.id, versionId: q.versions[0].id, pdfFileId: iss.data.versions[0].pdf_file_id, draft: q };
});

test.after(async () => {
  await app.close();
  await new Promise((r) => smtp.close(r));
});

test('미설정 상태: 계정 없으면 ENOTCONFIGURED 로 기록', async () => {
  await admin.put('/api/settings/smtp', smtpSettings({ user: '', fromAddress: '' }));
  const c = (await admin.get(`/api/quotes/${issued.quoteId}/versions/${issued.versionId}/email`)).data;
  const r = await admin.post(`/api/quotes/${issued.quoteId}/versions/${issued.versionId}/email`, { to: c.to, subject: c.subject, html: c.html, attachmentFileIds: [issued.pdfFileId] });
  assert.equal(r.data.status, 'failed');
  assert.equal(r.data.error_code, 'ENOTCONFIGURED');
});

test('메일 자동 작성: 수신자·제목·본문·첨부 후보', async () => {
  await admin.put('/api/settings/smtp', { ...smtpSettings(), password: SMTP_PASS });
  const s = (await admin.get('/api/settings')).data.smtp;
  assert.equal(s.hasPassword, true);
  assert.equal(s.pass, undefined, '비밀번호는 응답에 포함하지 않음');
  const c = (await admin.get(`/api/quotes/${issued.quoteId}/versions/${issued.versionId}/email`)).data;
  assert.equal(c.to, '홍길동 <buyer@example.com>');
  assert.equal(c.cc, 'cc@example.com');
  assert.match(c.subject, /SEL-Q-P-\d{8}-001/);
  assert.match(c.subject, /티티에스|셀텍/);
  assert.ok(c.html.includes('요청하신 견적서를 송부드립니다.'), '추가 안내 문구');
  assert.ok(c.html.includes('31,553,500'), '합계 금액');
  const pdf = c.attachments.find((a) => a.fileId === issued.pdfFileId);
  assert.ok(pdf && pdf.required, '공식 견적서 PDF 필수 첨부');
  // 업체명: 메일 제목과 첨부 파일명
  assert.match(c.subject, /^\[\(주\)셀텍\] 티티에스 - 가공라인 절삭유 자동희석 설비 도입 견적서 송부 \(SEL-Q-P-\d{8}-001 V1\.0\)$/);
  assert.match(pdf.name, /^견적서_티티에스_SEL-Q-P-\d{8}-001_V1\.0\.pdf$/);
  const dl = await admin.get(`/api/files/${issued.pdfFileId}?download=1`);
  assert.equal(decodeURIComponent(dl.headers.get('content-disposition').split("''")[1]), pdf.name, '내려받기 파일명');
});

test('SMTP 연결 확인(verify)', async () => {
  const r = await admin.post('/api/settings/smtp/verify', {});
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
});

test('발송 성공: 실제 SMTP 전송, PDF 첨부 포함, 발송 기록·상태 반영', async () => {
  const c = (await admin.get(`/api/quotes/${issued.quoteId}/versions/${issued.versionId}/email`)).data;
  const before = inbox.length;
  const r = await admin.post(`/api/quotes/${issued.quoteId}/versions/${issued.versionId}/email`, { to: c.to, cc: c.cc, subject: c.subject, html: c.html, attachmentFileIds: [issued.pdfFileId] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.status, 'sent', r.data.error_message);
  assert.ok(r.data.message_id);
  assert.equal(inbox.length, before + 1);
  const m = inbox.at(-1);
  assert.equal(m.from, SMTP_USER);
  assert.deepEqual(m.to.sort(), ['buyer@example.com', 'cc@example.com']);
  assert.match(m.raw, /Content-Type: application\/pdf/i);
  assert.match(m.raw, /Content-Disposition: attachment;\s+filename/i);
  const sent = (await admin.get(`/api/emails/${r.data.id}`)).data;
  assert.match(sent.attachments[0].name, /^견적서_티티에스_/, '발송 기록의 첨부 이름');
  assert.match(sent.subject, /티티에스 - /);
  assert.match(m.raw, /Content-Type: text\/plain/i, '텍스트 대체 본문 포함');
  const q = (await admin.get(`/api/quotes/${issued.quoteId}`)).data;
  assert.equal(q.quote.status, 'sent');
  assert.ok(q.events.some((e) => e.event === '이메일 발송'));
});

test('입력 검증: 수신자 없음/형식 오류/공식 PDF 누락/허용되지 않은 첨부', async () => {
  const url = `/api/quotes/${issued.quoteId}/versions/${issued.versionId}/email`;
  assert.equal((await admin.post(url, { to: '', subject: 's', attachmentFileIds: [issued.pdfFileId] })).status, 400);
  assert.equal((await admin.post(url, { to: 'not-an-email', subject: 's', attachmentFileIds: [issued.pdfFileId] })).status, 400);
  assert.equal((await admin.post(url, { to: 'a@example.com', subject: 's', attachmentFileIds: [] })).status, 400);
  assert.equal((await admin.post(url, { to: 'a@example.com', subject: 's', attachmentFileIds: [issued.pdfFileId, 999999] })).status, 400);
});

test('미발행 버전은 발송 불가(409)', async () => {
  const items = (await admin.get('/api/items?domain=PRODUCT')).data;
  const q = (await admin.post('/api/quotes', { businessType: 'PRODUCT', data: designProductData(items) })).data;
  const r = await admin.get(`/api/quotes/${q.quote.id}/versions/${q.versions[0].id}/email`);
  assert.equal(r.status, 409);
});

let failedId;

test('인증 실패: EAUTH 와 한국어 원인 기록', async () => {
  await admin.put('/api/settings/smtp', { ...smtpSettings(), password: 'wrong-password' });
  const r = await admin.post(`/api/quotes/${issued.quoteId}/versions/${issued.versionId}/email`, { to: 'buyer@example.com', subject: '견적서 송부', html: '<p>본문</p>', attachmentFileIds: [issued.pdfFileId] });
  assert.equal(r.data.status, 'failed');
  assert.equal(r.data.error_code, 'EAUTH');
  assert.match(r.data.error_message, /SMTP 인증 실패/);
  assert.match(r.data.error_message, /앱 비밀번호/);
  failedId = r.data.id;
  const v = await admin.post('/api/settings/smtp/verify', {});
  assert.equal(v.data.ok, false);
  assert.equal(v.data.code, 'EAUTH');
});

test('재발송: 설정 수정 후 재발송 성공, 원본 실패 기록은 그대로 보존', async () => {
  await admin.put('/api/settings/smtp', { ...smtpSettings(), password: SMTP_PASS });
  const r = await admin.post(`/api/emails/${failedId}/resend`, {});
  assert.equal(r.data.status, 'sent', r.data.error_message);
  assert.equal(r.data.retry_of, failedId);
  const orig = (await admin.get(`/api/emails/${failedId}`)).data;
  assert.equal(orig.status, 'failed');
  assert.equal(orig.error_code, 'EAUTH');
  const list = (await admin.get('/api/emails')).data;
  assert.equal(list.find((e) => e.id === failedId).retry_count, 1);
});

test('연결 실패: 서버에 연결할 수 없으면 원인 안내', async () => {
  await admin.put('/api/settings/smtp', { ...smtpSettings({ port: await freePort() }), password: SMTP_PASS });
  const r = await admin.post(`/api/quotes/${issued.quoteId}/versions/${issued.versionId}/email`, { to: 'buyer@example.com', subject: '견적서 송부', html: '<p>본문</p>', attachmentFileIds: [issued.pdfFileId] });
  assert.equal(r.data.status, 'failed');
  assert.match(r.data.error_message, /연결할 수 없습니다/);
  await admin.put('/api/settings/smtp', { ...smtpSettings(), password: SMTP_PASS });
});

test('수신 거부: 주소 거부는 EENVELOPE', async () => {
  const r = await admin.post(`/api/quotes/${issued.quoteId}/versions/${issued.versionId}/email`, { to: 'nobody@reject.example.com', subject: '견적서 송부', html: '<p>본문</p>', attachmentFileIds: [issued.pdfFileId] });
  assert.equal(r.data.status, 'failed');
  assert.equal(r.data.error_code, 'EENVELOPE');
});

test('발송 기록은 확정 후 수정·삭제 불가 (DB 트리거)', async () => {
  const { getDb } = await import('../server/db.js');
  const db = getDb();
  assert.throws(() => db.prepare("UPDATE emails SET status = 'sent' WHERE id = ?").run(failedId), /EMAIL_LOG_IMMUTABLE/);
  assert.throws(() => db.prepare('DELETE FROM emails WHERE id = ?').run(failedId), /EMAIL_LOG_IMMUTABLE/);
});

test('비밀번호는 암호화 저장, 삭제 가능', async () => {
  const { getDb } = await import('../server/db.js');
  const row = getDb().prepare("SELECT value FROM settings WHERE key = 'smtp_pass'").get();
  assert.ok(row && !row.value.includes(SMTP_PASS), '평문 저장 금지');
  await admin.put('/api/settings/smtp', { ...smtpSettings(), password: '', clearPassword: true });
  assert.equal((await admin.get('/api/settings')).data.smtp.hasPassword, false);
});
