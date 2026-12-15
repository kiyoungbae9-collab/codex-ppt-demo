import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { WEB_DIST } from './config.js';
import { HttpError, requireAuth, sessionMiddleware } from './auth.js';
import adminRoutes from './routes/admin.js';
import masterRoutes from './routes/master.js';
import quoteRoutes from './routes/quotes.js';
import dashboardRoutes from './routes/dashboard.js';
import { markAccepted, runAi } from './ai/index.js';
import { fontsDir } from './pdf.js';
import { markTwinDirty } from './twin.js';
import { webBuild } from './webbuild.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));
  app.use(sessionMiddleware);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  // 상태 변경 요청은 JSON 또는 multipart 만 허용 (간단한 CSRF 방어: SameSite 쿠키 + Content-Type 확인)
  app.use('/api', (req, res, next) => {
    if (['POST', 'PUT', 'DELETE'].includes(req.method)) {
      const ct = String(req.headers['content-type'] || '');
      if (req.headers['content-length'] !== '0' && ct && !ct.startsWith('application/json') && !ct.startsWith('multipart/form-data')) {
        return next(new HttpError(415, '지원하지 않는 요청 형식입니다.'));
      }
    }
    next();
  });

  // 저장 요청이 성공하면 디지털 트윈(MD)을 몇 초 뒤 갱신한다 (로그인·AI 호출은 제외)
  app.use('/api', (req, res, next) => {
    if (req.method !== 'GET' && !/^\/(auth|ai)\//.test(req.path)) {
      res.on('finish', () => {
        if (res.statusCode < 400) markTwinDirty();
      });
    }
    next();
  });

  // build: 화면 빌드 표시. 열려 있는 화면이 주기적으로 확인해 다르면 '새 버전' 알림을 띄운다
  app.get('/api/health', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, version: '1.1.0', build: webBuild() });
  });
  app.use('/api', adminRoutes);
  app.use('/api', requireAuth, masterRoutes);
  app.use('/api', requireAuth, quoteRoutes);
  app.use('/api', requireAuth, dashboardRoutes);
  app.post('/api/ai/:feature', requireAuth, async (req, res) => res.json(await runAi(req.params.feature, req.body || {}, req.user)));
  app.post('/api/ai/logs/:id/accept', requireAuth, (req, res) => res.json(markAccepted(Number(req.params.id), req.body?.accepted !== false)));
  app.use('/api', (req, res, next) => next(new HttpError(404, 'API를 찾을 수 없습니다.')));

  app.use('/fonts', express.static(fontsDir(), { maxAge: '30d', immutable: true }));
  if (fs.existsSync(WEB_DIST)) {
    app.use(express.static(WEB_DIST, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api\/).*/, (req, res) => res.sendFile(path.join(WEB_DIST, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    let status = err.status || err.statusCode || 500;
    let message = err.message || '서버 오류';
    let code = err.code;
    if (/ISSUED_VERSION_IMMUTABLE/.test(message)) {
      status = 409;
      code = 'ISSUED_VERSION_IMMUTABLE';
      message = '공식 발행된 견적 버전은 변경할 수 없습니다.';
    } else if (/FILE_RECORD_IMMUTABLE|EMAIL_LOG_IMMUTABLE|DOCUMENT_IN_USE/.test(message)) {
      status = 409;
      message = '보관된 문서·발송 기록은 변경할 수 없습니다.';
    } else if (err.type === 'entity.too.large' || code === 'LIMIT_FILE_SIZE') {
      status = 413;
      message = '파일 또는 요청 크기가 너무 큽니다.';
    }
    if (status >= 500) console.error(err);
    res.status(status).json({ error: message, code, details: err.details });
  });
  return app;
}
