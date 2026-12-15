import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, setFileToken, setUnauthorizedHandler } from './api.js';
import { match, navigate, useRoute } from './router.js';
import { Icon, Modal, ToastProvider, useToast } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import QuoteEditor from './pages/QuoteEditor.jsx';
import QuoteList from './pages/QuoteList.jsx';
import Customers from './pages/Customers.jsx';
import Catalog from './pages/Catalog.jsx';
import Options from './pages/Options.jsx';
import UpdateBanner from './components/UpdateBanner.jsx';
import Prices from './pages/Prices.jsx';
import Documents from './pages/Documents.jsx';
import Negotiations from './pages/Negotiations.jsx';
import AsTickets from './pages/AsTickets.jsx';
import Equipment from './pages/Equipment.jsx';
import EmailLogs from './pages/EmailLogs.jsx';
import Reports from './pages/Reports.jsx';
import Settings from './pages/Settings.jsx';

export const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

const NAV = {
  PRODUCT: [
    { path: '/dashboard', label: '대시보드', icon: 'home' },
    { path: '/product/new', label: '신규 견적서 작성', icon: 'filePlus' },
    { path: '/product/quotes', label: '견적서 관리', icon: 'files' },
    { path: '/customers', label: '고객사 관리', icon: 'users' },
    { path: '/product/items', label: '제품 관리', icon: 'box' },
    { path: '/product/options', label: '옵션·부속품 관리', icon: 'layers' },
    { path: '/product/prices', label: '표준가격 관리', icon: 'tag' },
    { path: '/product/documents', label: '브로셔/기술자료', icon: 'book' },
    { path: '/product/negotiations', label: '협상 및 계약 관리', icon: 'handshake' },
    { path: '/emails', label: '발송 이력', icon: 'send' },
    { path: '/reports', label: '보고서/통계', icon: 'chart' },
    { path: '/settings', label: '환경설정', icon: 'settings' },
  ],
  SERVICE: [
    { path: '/dashboard', label: '대시보드', icon: 'home' },
    { path: '/service/new', label: 'AS 견적서 작성', icon: 'filePlus' },
    { path: '/service/tickets', label: 'AS 접수 관리', icon: 'clipboard' },
    { path: '/service/quotes', label: 'AS 견적 관리', icon: 'files' },
    { path: '/service/equipment', label: '장비·AS 이력', icon: 'cpu' },
    { path: '/customers', label: '고객사 관리', icon: 'users' },
    { path: '/service/prices', label: 'AS 표준가격 관리', icon: 'tag' },
    { path: '/service/documents', label: '현장·기술자료', icon: 'book' },
    { path: '/emails', label: '발송 이력', icon: 'send' },
    { path: '/reports', label: '보고서/통계', icon: 'chart' },
    { path: '/settings', label: '환경설정', icon: 'settings' },
  ],
};

const MODE_EQUIV = {
  '/product/new': '/service/new', '/service/new': '/product/new',
  '/product/quotes': '/service/quotes', '/service/quotes': '/product/quotes',
  '/product/prices': '/service/prices', '/service/prices': '/product/prices',
  '/product/documents': '/service/documents', '/service/documents': '/product/documents',
  '/product/items': '/service/equipment', '/service/equipment': '/product/items',
  '/product/options': '/service/prices',
  '/product/negotiations': '/service/tickets', '/service/tickets': '/product/negotiations',
};

function resolve(path, query) {
  const routes = [
    ['/dashboard', () => <Dashboard />],
    ['/product/new', () => <QuoteEditor key={`new-P-${query.t || ''}`} businessType="PRODUCT" query={query} />],
    ['/service/new', () => <QuoteEditor key={`new-S-${query.t || ''}`} businessType="SERVICE" query={query} />],
    ['/quotes/:id', (p) => <QuoteEditor key={`q-${p.id}`} quoteId={Number(p.id)} query={query} />],
    ['/product/quotes', () => <QuoteList key="P" type="PRODUCT" />],
    ['/service/quotes', () => <QuoteList key="S" type="SERVICE" />],
    ['/customers', () => <Customers query={query} />],
    ['/product/items', () => <Catalog />],
    ['/product/options', () => <Options query={query} />],
    ['/product/prices', () => <Prices key="P" domain="PRODUCT" />],
    ['/service/prices', () => <Prices key="S" domain="SERVICE" />],
    ['/product/documents', () => <Documents key="P" domain="PRODUCT" />],
    ['/service/documents', () => <Documents key="S" domain="SERVICE" />],
    ['/product/negotiations', () => <Negotiations />],
    ['/service/tickets', () => <AsTickets query={query} />],
    ['/service/equipment', () => <Equipment query={query} />],
    ['/emails', () => <EmailLogs />],
    ['/reports', () => <Reports />],
    ['/settings', () => <Settings />],
  ];
  for (const [pattern, render] of routes) {
    const p = match(pattern, path);
    if (p) return { render: () => render(p), pattern };
  }
  return { render: () => <Dashboard />, pattern: '/dashboard' };
}

// 핸드폰 하단 바로가기 (전체 메뉴는 왼쪽 서랍)
const BOTTOM_NAV = {
  PRODUCT: [
    { path: '/dashboard', label: '홈', icon: 'home' },
    { path: '/product/new', label: '새 견적', icon: 'filePlus' },
    { path: '/product/quotes', label: '견적 관리', icon: 'files' },
    { path: '/customers', label: '고객사', icon: 'users' },
  ],
  SERVICE: [
    { path: '/dashboard', label: '홈', icon: 'home' },
    { path: '/service/new', label: 'AS 견적', icon: 'filePlus' },
    { path: '/service/quotes', label: '견적 관리', icon: 'files' },
    { path: '/service/tickets', label: 'AS 접수', icon: 'clipboard' },
  ],
};
const EDITOR_ROUTES = ['/product/new', '/service/new', '/quotes/:id'];

function pageTitle(path, mode) {
  const all = [...NAV.PRODUCT, ...NAV.SERVICE];
  const hit = all.find((n) => n.path === path);
  if (hit) return hit.label === '대시보드' ? `${mode === 'SERVICE' ? 'AS 기술지원' : '제품 도입'} 대시보드` : hit.label;
  if (path.startsWith('/quotes/')) return '견적서 작성';
  return '';
}

function SearchBox() {
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  const t = useRef();
  useEffect(() => {
    clearTimeout(t.current);
    if (!q.trim()) return setRes(null);
    t.current = setTimeout(() => api.get(`/api/search?q=${encodeURIComponent(q)}`).then(setRes).catch(() => {}), 200);
  }, [q]);
  const go = (p) => {
    setQ('');
    setRes(null);
    navigate(p);
  };
  const empty = res && !res.customers.length && !res.quotes.length && !res.projects.length && !res.tickets.length;
  return (
    <div className="top-search">
      <Icon name="search" size={16} className="ico" />
      <input placeholder="고객사, 프로젝트, 견적번호 검색..." value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => setTimeout(() => setRes(null), 200)} />
      {res && (
        <div className="search-pop">
          {empty && <div className="it muted">검색 결과가 없습니다.</div>}
          {res.quotes.length > 0 && <div className="grp">견적</div>}
          {res.quotes.map((x) => (
            <div key={`q${x.id}`} className="it" onMouseDown={() => go(`/quotes/${x.id}`)}>
              <span>{x.quote_no}</span>
              <span className="muted small">{x.customer_name} · {x.title}</span>
            </div>
          ))}
          {res.customers.length > 0 && <div className="grp">고객사</div>}
          {res.customers.map((x) => (
            <div key={`c${x.id}`} className="it" onMouseDown={() => go(`/customers?id=${x.id}`)}>
              <span>{x.name}</span>
              <span className="muted small">{x.address}</span>
            </div>
          ))}
          {res.projects.length > 0 && <div className="grp">프로젝트</div>}
          {res.projects.map((x) => (
            <div key={`p${x.id}`} className="it" onMouseDown={() => go(`/customers?id=${x.customer_id}`)}>
              <span>{x.name}</span>
              <span className="muted small">{x.customer_name}</span>
            </div>
          ))}
          {res.tickets.length > 0 && <div className="grp">AS 접수</div>}
          {res.tickets.map((x) => (
            <div key={`t${x.id}`} className="it" onMouseDown={() => go(`/service/tickets?id=${x.id}`)}>
              <span>{x.receipt_no}</span>
              <span className="muted small">{x.customer_name} · {x.status}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PasswordModal({ onClose, forced }) {
  const toast = useToast();
  const [f, setF] = useState({ current: '', next: '', next2: '' });
  const [err, setErr] = useState('');
  const submit = async () => {
    if (f.next !== f.next2) return setErr('새 비밀번호가 일치하지 않습니다.');
    try {
      await api.post('/api/auth/password', { current: f.current, next: f.next });
      toast('비밀번호를 변경했습니다. 다른 기기의 로그인은 끊겼습니다.', 'ok');
      onClose(true);
    } catch (e) {
      setErr(e.message);
    }
  };
  return (
    <Modal title="비밀번호 변경" onClose={() => !forced && onClose(false)} footer={<button className="btn primary" onClick={submit}>변경</button>}>
      {forced && <div className="alert warn" style={{ marginBottom: 12 }}>초기 비밀번호를 사용 중입니다. 보안을 위해 비밀번호를 변경하세요.</div>}
      <div className="form wide">
        <label>현재 비밀번호</label>
        <input className="inp" type="password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />
        <label>새 비밀번호</label>
        <input className="inp" type="password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} placeholder="8자 이상" />
        <label>새 비밀번호 확인</label>
        <input className="inp" type="password" value={f.next2} onChange={(e) => setF({ ...f, next2: e.target.value })} />
      </div>
      {err && <div className="alert err" style={{ marginTop: 12 }}>{err}</div>}
    </Modal>
  );
}

function HelpModal({ onClose }) {
  return (
    <Modal title="SELTEC Quotation OS 사용 안내" size="lg" onClose={onClose} footer={<button className="btn primary" onClick={onClose}>닫기</button>}>
      <div className="help">
        <p>상단의 <b>제품 도입 관리 / AS 기술지원 관리</b> 전환으로 업무 영역을 바꿉니다. 고객사 DB, 공식 견적서 양식, 이메일 발송, 파일 보관과 버전 관리는 두 영역이 함께 사용합니다.</p>
        <h4>견적 작성 흐름</h4>
        <ol>
          <li><b>기본정보</b> — 고객사·담당자·프로젝트(또는 AS 접수·대상 장비)를 선택하거나 새로 입력합니다. 새 이름은 저장할 때 자동 등록됩니다.</li>
          <li><b>제품 및 견적 / 기술지원 및 비용</b> — 표준가격에서 품목을 추가하면 승인된 단가가 자동 입력됩니다. [미승인]·[미등록] 표시는 공식 단가가 아닙니다.</li>
          <li><b>특이사항/첨부</b> — 제품 기본 특이사항과 브로셔·기술사양서가 자동 반영됩니다. AS는 대상 장비·작업 범위·기술지원 조건이 자동 문구로 들어갑니다.</li>
          <li><b>검토 및 발행</b> — 담당자는 검토 요청, 승인권자는 [승인 및 발행]으로 공식 PDF를 만듭니다. 발행본은 수정할 수 없으며, 변경은 [새 버전 만들기](사양 변경·가격 협상·최종 확정)로 합니다.</li>
          <li><b>이메일 발송</b> — 발행 후 [이메일 발송]에서 본문·첨부를 확인하고 보냅니다. 실패하면 원인이 표시되고 재발송할 수 있습니다.</li>
        </ol>
        <h4>단축키</h4>
        <ul><li><b>Ctrl + S</b> — 견적 임시저장</li></ul>
        <h4>권한</h4>
        <ul>
          <li>담당자: 견적 작성·검토 요청·이메일 발송</li>
          <li>승인권자: 표준가격 등록·승인, 견적 발행, 수주·실주 처리</li>
          <li>관리자: 전체 + 환경설정(회사 정보, 메일, AI, 사용자)</li>
        </ul>
        <h4>데이터 보관</h4>
        <p>모든 데이터는 서버의 <code>data</code> 폴더(DB: quotation.db, 파일: files/)에 저장됩니다. 이 폴더를 정기적으로 백업하세요.</p>
      </div>
    </Modal>
  );
}

function Shell({ user, setUser }) {
  const route = useRoute();
  const [mode, setModeState] = useState(() => localStorage.getItem('sqos_mode') || 'PRODUCT');
  const [menu, setMenu] = useState(false);
  const [pw, setPw] = useState(Boolean(user.mustChangePassword));
  const [pending, setPending] = useState(0);
  const [settings, setSettings] = useState(null);
  const [help, setHelp] = useState(false);
  const [drawer, setDrawer] = useState(false);

  const refreshSettings = useCallback(() => api.get('/api/settings').then(setSettings).catch(() => {}), []);
  useEffect(() => {
    refreshSettings();
  }, [refreshSettings]);
  useEffect(() => {
    api.get('/api/prices/pending').then((x) => setPending(x.length)).catch(() => {});
    setDrawer(false);
  }, [route.path]);

  // 경로에서 업무 영역 추론 (견적 상세는 화면이 직접 알려줌)
  useEffect(() => {
    if (route.path.startsWith('/product/')) setModeState('PRODUCT');
    if (route.path.startsWith('/service/')) setModeState('SERVICE');
  }, [route.path]);
  useEffect(() => localStorage.setItem('sqos_mode', mode), [mode]);

  const switchMode = (m) => {
    if (m === mode) return;
    setModeState(m);
    const eq = MODE_EQUIV[route.path];
    if (eq) navigate(eq);
    else if (route.path.startsWith('/quotes/')) navigate(m === 'SERVICE' ? '/service/quotes' : '/product/quotes');
  };

  const logout = async () => {
    await api.post('/api/auth/logout').catch(() => {});
    setFileToken('');
    setUser(null);
  };

  const { render, pattern } = resolve(route.path, route.query);
  const nav = NAV[mode];
  const modeSwitch = (cls = '') => (
    <div className={`mode-switch ${cls}`} role="tablist" aria-label="업무 영역">
      <button className={mode === 'PRODUCT' ? 'on' : ''} onClick={() => switchMode('PRODUCT')} role="tab" aria-selected={mode === 'PRODUCT'}>
        <Icon name="box" size={15} /> 제품 도입 관리
      </button>
      <button className={mode === 'SERVICE' ? 'on' : ''} onClick={() => switchMode('SERVICE')} role="tab" aria-selected={mode === 'SERVICE'}>
        <Icon name="wrench" size={15} /> AS 기술지원 관리
      </button>
    </div>
  );
  return (
    <AppCtx.Provider value={{ user, mode, setMode: setModeState, settings, refreshSettings }}>
      <div className={`app ${EDITOR_ROUTES.includes(pattern) ? 'is-editor' : ''}`}>
        <header className="topbar">
          <button className="icon-btn nav-toggle" aria-label="메뉴 열기" onClick={() => setDrawer(true)} data-testid="nav-toggle">
            <Icon name="menu" size={24} />
          </button>
          <div className="brandmark" onClick={() => navigate('/dashboard')}>
            <img src="/api/settings/logo" alt="SELTEC" />
            <span className="os">Quotation OS</span>
            <span className="sep" />
            <span className="page">{pageTitle(route.path, mode)}</span>
          </div>
          {modeSwitch('top-mode')}
          <SearchBox />
          <div className="top-icons">
            <button className="icon-btn" title={pending ? `승인 대기 표준가격 ${pending}건` : '알림'} onClick={() => navigate(mode === 'SERVICE' ? '/service/prices' : '/product/prices')}>
              <Icon name="bell" size={21} />
              {pending > 0 && <span className="dot" />}
            </button>
            <button className="icon-btn help-btn" title="도움말" onClick={() => setHelp(true)}>
              <Icon name="help" size={21} />
            </button>
            <div className="user-menu" onClick={() => setMenu((x) => !x)}>
              <div className="avatar">{user.name.slice(0, 1)}</div>
              <span>{user.name}</span>
              <Icon name="chevronDown" size={15} />
              {menu && (
                <div className="dropdown" onMouseLeave={() => setMenu(false)}>
                  <div className="row muted small">{user.username} · {({ admin: '관리자', manager: '승인권자', staff: '담당자' })[user.role]}</div>
                  <button onClick={() => setPw(true)}>비밀번호 변경</button>
                  <button onClick={logout}>로그아웃</button>
                </div>
              )}
            </div>
          </div>
        </header>
        {drawer && <div className="drawer-bg" onClick={() => setDrawer(false)} />}
        <nav className={`sidebar ${drawer ? 'open' : ''}`} aria-label="전체 메뉴">
          <div className="drawer-top">
            <div className="row">
              <span className="drawer-user"><span className="avatar">{user.name.slice(0, 1)}</span>{user.name} <span className="muted-l">{({ admin: '관리자', manager: '승인권자', staff: '담당자' })[user.role]}</span></span>
              <button className="icon-btn" aria-label="메뉴 닫기" onClick={() => setDrawer(false)} style={{ marginLeft: 'auto' }}><Icon name="x" size={22} /></button>
            </div>
            {modeSwitch('drawer-mode')}
            <SearchBox />
          </div>
          <div className="mode-label">{mode === 'SERVICE' ? 'AS 기술지원 관리' : '제품 도입 관리'}</div>
          <div className="nav">
            {nav.map((n) => (
              <a key={n.path} href={`#${n.path}`} className={route.path === n.path ? 'on' : ''}>
                <Icon name={n.icon} size={19} />
                {n.label}
                {n.path.endsWith('/prices') && pending > 0 && <span className="badge-n">{pending}</span>}
              </a>
            ))}
          </div>
          <div className="drawer-links m-only">
            <button onClick={() => { setDrawer(false); setHelp(true); }}><Icon name="help" size={18} />사용 안내</button>
            <button onClick={() => { setDrawer(false); setPw(true); }}><Icon name="settings" size={18} />비밀번호 변경</button>
            <button onClick={logout}><Icon name="logout" size={18} />로그아웃</button>
          </div>
          <div className="foot">
            <img src="/api/settings/logo" alt="" />
            <div>{settings?.company?.name || '(주)셀텍'}</div>
          </div>
        </nav>
        <main className="main">{render()}</main>
        <nav className="bottom-nav" aria-label="바로가기">
          {BOTTOM_NAV[mode].map((n) => (
            <a key={n.path} href={`#${n.path}`} className={route.path === n.path ? 'on' : ''}>
              <Icon name={n.icon} size={22} />
              <span>{n.label}</span>
            </a>
          ))}
          <button onClick={() => setDrawer(true)}>
            <Icon name="menu" size={22} />
            <span>전체 메뉴</span>
          </button>
        </nav>
      </div>
      {help && <HelpModal onClose={() => setHelp(false)} />}
      {pw && <PasswordModal forced={Boolean(user.mustChangePassword)} onClose={(changed) => { setPw(false); if (changed) setUser({ ...user, mustChangePassword: false }); }} />}
    </AppCtx.Provider>
  );
}

export default function App() {
  const [user, setUser] = useState(undefined);
  useEffect(() => {
    api.get('/api/auth/me').then((r) => { setFileToken(r.fileToken); setUser(r.user); }).catch(() => setUser(null));
    setUnauthorizedHandler(() => setUser(null));
  }, []);
  if (user === undefined) return null;
  return (
    <ToastProvider>
      <UpdateBanner />
      {user ? <Shell user={user} setUser={setUser} /> : <Login onLogin={setUser} />}
    </ToastProvider>
  );
}
