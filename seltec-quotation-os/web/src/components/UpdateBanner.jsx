import { useEffect, useState } from 'react';
import { Icon } from './ui.jsx';
import { buildIdFromHtml } from '@shared/build.js';

// 이 화면이 열릴 때 불러온 빌드 (나중에 붙는 태그가 섞이지 않게 시작할 때 한 번만 읽음)
const CURRENT = buildIdFromHtml(
  [...document.querySelectorAll('script[src], link[rel="stylesheet"][href]')].map((e) => e.outerHTML).join(''),
);
const EVERY_MS = 3 * 60_000; // 화면을 보고 있는 동안 확인 간격
const MIN_GAP_MS = 20_000; // 창 전환이 잦아도 이보다 자주 묻지 않음
const SNOOZE_MS = 60 * 60_000; // [나중에] 를 누르면 1시간 뒤 다시 알림

/** 서버가 새 버전으로 바뀌면 열려 있는 화면 위쪽에 알림을 띄운다 */
export default function UpdateBanner() {
  const [latest, setLatest] = useState(null);
  const [snooze, setSnooze] = useState(null); // { build, until }
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!CURRENT) return undefined; // 개발 모드(빌드 전)에는 확인하지 않음
    let last = 0;
    const check = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < MIN_GAP_MS) return;
      last = Date.now();
      try {
        const r = await fetch('/api/health', { cache: 'no-store' });
        if (!r.ok) return;
        const { build } = await r.json();
        if (build && build !== CURRENT) setLatest(build);
        setTick(Date.now());
      } catch {
        // 서버가 잠시 꺼져 있거나 접속이 끊김: 다음에 다시 확인
      }
    };
    const timer = setInterval(check, EVERY_MS);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    check();
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('online', check);
    };
  }, []);

  if (!latest || (snooze && snooze.build === latest && Date.now() < snooze.until)) return null;
  return (
    <div className="update-bar" role="status" data-testid="update-banner">
      <Icon name="refresh" size={18} className="ico" />
      <span className="txt"><b>새 버전이 있습니다.</b> 작성 중인 견적이 있으면 먼저 저장한 뒤 새로 고침하세요.</span>
      <span className="row">
        <button className="btn sm primary" onClick={() => window.location.reload()} data-testid="update-reload">새로 고침</button>
        <button className="btn sm" onClick={() => setSnooze({ build: latest, until: Date.now() + SNOOZE_MS })} data-testid="update-later">나중에</button>
      </span>
    </div>
  );
}
