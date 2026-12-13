import { Router } from 'express';
import { all, one } from '../db.js';
import { HttpError, requireRole } from '../auth.js';
import { randomToken } from '../security.js';
import {
  addComment, changeStatus, createQuote, createVersion, getQuote, issueVersion, listQuotes, normalizeData, previewQuoteNo,
  renderPdfs, requestReview, saveDraft, validateForIssue,
} from '../quotes.js';
import { composeEmail, getEmail, listEmails, resendEmail, sendQuoteEmail } from '../mailer.js';
import { getSetting } from '../settings.js';
import { equipmentHistory } from './master.js';

const r = Router();
const id = (v) => Number(v);

r.get('/quotes', (req, res) => res.json(listQuotes(req.query)));
r.get('/quotes/next-number', (req, res) => res.json({ quoteNo: previewQuoteNo(req.query.type || 'PRODUCT') }));

/** 새 견적 기본값 (환경설정 기본 조건 + 로그인 사용자) */
r.get('/quotes/defaults', (req, res) => {
  const type = req.query.type === 'SERVICE' ? 'SERVICE' : 'PRODUCT';
  const q = getSetting('quote');
  const d = type === 'SERVICE' ? q.service : q.product;
  res.json({ ...d, ownerName: req.user.dept || req.user.name, ownerEmail: req.user.email || '', ownerPhone: req.user.phone || '', vatRate: q.vatRate });
});

r.post('/quotes', (req, res) => res.json(createQuote(req.body.businessType, req.body.data, req.user.id)));
r.get('/quotes/:id', (req, res) => res.json(getQuote(id(req.params.id))));
r.put('/quotes/:id/versions/:vid', (req, res) => res.json(saveDraft(id(req.params.id), id(req.params.vid), req.body.data, req.user.id, req.body.changeNote, req.body.baseUpdatedAt)));
r.post('/quotes/:id/versions', (req, res) => res.json(createVersion(id(req.params.id), req.body.revisionType, req.body.changeNote, req.user.id)));
r.post('/quotes/:id/versions/:vid/review', (req, res) => res.json(requestReview(id(req.params.id), id(req.params.vid), req.user.id, req.body?.note)));
r.post('/quotes/:id/versions/:vid/issue', requireRole('manager'), async (req, res) => {
  res.json(await issueVersion(id(req.params.id), id(req.params.vid), req.body || {}, req.user));
});
r.post('/quotes/:id/status', (req, res) => {
  if (['won', 'lost', 'cancelled'].includes(req.body.status) && !['manager', 'admin'].includes(req.user.role)) {
    throw new HttpError(403, '수주 확정·실주·취소 처리는 승인권자 이상만 할 수 있습니다.');
  }
  res.json(changeStatus(id(req.params.id), req.body, req.user.id));
});
r.post('/quotes/:id/comments', (req, res) => res.json(addComment(id(req.params.id), req.body, req.user.id)));

/** 발행 전 검토 (오류/확인 항목) */
r.post('/quotes/validate', (req, res) => {
  const type = req.body.businessType === 'SERVICE' ? 'SERVICE' : 'PRODUCT';
  res.json(validateForIssue(normalizeData(req.body.data, type)));
});

// 핸드폰에서는 미리보기 PDF 를 바로 띄우지 못하는 경우가 있어(팝업 차단) 잠시 서버 메모리에 두고 주소로 연다. 10분 뒤 사라짐.
const previews = new Map();
function keepPreview(buf, userId) {
  const now = Date.now();
  for (const [k, v] of previews) if (v.exp < now) previews.delete(k);
  while (previews.size >= 50) previews.delete(previews.keys().next().value);
  const key = randomToken(16);
  previews.set(key, { buf, userId, exp: now + 10 * 60 * 1000 });
  return key;
}

r.get('/quotes/preview-pdf/:key', (req, res) => {
  const p = previews.get(String(req.params.key));
  if (!p || p.exp < Date.now() || p.userId !== req.user.id) throw new HttpError(404, '미리보기가 만료되었습니다. 견적 화면에서 [미리보기]를 다시 누르세요.');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent('견적서_미리보기.pdf')}`);
  res.setHeader('Cache-Control', 'no-store');
  res.end(p.buf);
});

/** 미발행 PDF 미리보기 (저장하지 않음, '미리보기' 워터마크). ?link=1 이면 PDF 대신 잠시 열 수 있는 주소를 돌려준다 */
r.post('/quotes/preview-pdf', async (req, res) => {
  const type = req.body.businessType === 'SERVICE' ? 'SERVICE' : 'PRODUCT';
  const data = normalizeData(req.body.data, type);
  const { quotePdf, detailPdf } = await renderPdfs({
    data, quoteNo: req.body.quoteNo, versionLabel: req.body.versionLabel, company: getSetting('company'), watermark: '미리보기 · 미발행',
  });
  const pdf = req.query.doc === 'detail' && detailPdf ? detailPdf : quotePdf;
  if (req.query.link) return res.json({ url: `/api/quotes/preview-pdf/${keepPreview(pdf, req.user.id)}` });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent('견적서_미리보기.pdf')}`);
  res.end(pdf);
});

/** AS 견적 작성 시 대상 장비의 이전 AS 이력 */
r.get('/equipment/:id/history', (req, res) => res.json(equipmentHistory(id(req.params.id))));

/** 유사 견적 / 동일 고객 견적 */
r.get('/quotes/:id/related', (req, res) => {
  const q = one('SELECT * FROM quotes WHERE id = ?', id(req.params.id));
  if (!q) throw new HttpError(404, '견적을 찾을 수 없습니다.');
  res.json(all('SELECT id, quote_no, status, title, created_at FROM quotes WHERE customer_id = ? AND id <> ? ORDER BY id DESC LIMIT 20', q.customer_id, q.id));
});

// ── 이메일 ─────────────────────────────────────────────
r.get('/quotes/:id/versions/:vid/email', (req, res) => res.json(composeEmail(id(req.params.id), id(req.params.vid), req.user)));
r.post('/quotes/:id/versions/:vid/email', async (req, res) => res.json(await sendQuoteEmail(id(req.params.id), id(req.params.vid), req.body, req.user)));
r.get('/emails', (req, res) => res.json(listEmails(req.query)));
r.get('/emails/:id', (req, res) => res.json(getEmail(id(req.params.id))));
r.post('/emails/:id/resend', async (req, res) => res.json(await resendEmail(id(req.params.id), req.user)));

export default r;
