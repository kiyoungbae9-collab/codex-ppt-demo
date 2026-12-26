process.env.TZ = process.env.TZ || 'Asia/Seoul';

// 운영을 다른 컴퓨터로 옮겼으면(data/MOVED.txt) 옛 자료로 켜지지 않는다
const { movedNotice } = await import('./config.js');
const moved = movedNotice();
if (moved) {
  console.error(moved);
  process.exit(1);
}

const { openDb, one } = await import('./db.js');
const { seedBase, seedDemo, INITIAL_ADMIN } = await import('./seed.js');
const { createApp } = await import('./app.js');
const { HOST, PORT, DATA_DIR, TWIN_ENABLED, TWIN_DIR, TWIN_PUSH_MINUTES } = await import('./config.js');
const { startTwin, stopTwin } = await import('./twin.js');
const { closePdfBrowser } = await import('./pdf.js');

openDb();
seedBase();
if (process.env.SEED_DEMO === '1') seedDemo();

if (TWIN_ENABLED) startTwin({ dir: TWIN_DIR, pushMinutes: TWIN_PUSH_MINUTES });

const app = createApp();
const server = app.listen(PORT, HOST, () => {
  console.log(`SELTEC Quotation OS V1.1 실행 중: http://localhost:${PORT}`);
  console.log(`데이터 폴더: ${DATA_DIR}`);
  if (TWIN_ENABLED) console.log(`디지털 트윈(MD) 폴더: ${TWIN_DIR}`);
  const admin = one('SELECT must_change_password FROM users WHERE username = ?', INITIAL_ADMIN.username);
  if (admin?.must_change_password) console.log(`최초 관리자 계정: ${INITIAL_ADMIN.username} / ${INITIAL_ADMIN.password} (첫 로그인 후 반드시 변경)`);
});

async function shutdown() {
  server.close();
  stopTwin();
  await closePdfBrowser();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
