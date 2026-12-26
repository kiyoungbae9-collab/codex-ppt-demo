// 디지털 트윈(MD)을 지금 바로 만들고, 트윈 폴더가 git 저장소이면 커밋·push 한다.
// 사용: npm run twin   (서버가 켜져 있어도 됩니다. 평소에는 서버가 자동으로 합니다.)
process.env.TZ = process.env.TZ || 'Asia/Seoul';
const { movedNotice } = await import('../server/config.js');
if (movedNotice()) {
  console.log(movedNotice());
  process.exit(1);
}
const { openDb } = await import('../server/db.js');
const { TWIN_DIR } = await import('../server/config.js');
const { writeTwin, commitTwin, pushTwin } = await import('../server/twin.js');

openDb();
const r = writeTwin(TWIN_DIR);
console.log(`MD ${r.total}개 중 ${r.written}개 저장, ${r.removed}개 정리: ${TWIN_DIR}`);
if (await commitTwin(TWIN_DIR)) console.log('git 커밋 완료');
try {
  if (await pushTwin(TWIN_DIR)) console.log('GitHub 올리기 완료');
} catch (e) {
  console.error('GitHub 올리기 실패:', e.detail || e.message);
  process.exitCode = 1;
}
