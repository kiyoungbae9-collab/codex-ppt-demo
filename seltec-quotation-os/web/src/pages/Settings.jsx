import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { Card, ErrorBox, Icon, Modal, Spinner, Tabs, useLoad, useToast } from '../components/ui.jsx';
import { ROLES } from '@shared/constants.js';

function useForm(initial) {
  const [f, setF] = useState(initial);
  const key = JSON.stringify(initial);
  useEffect(() => setF(JSON.parse(key)), [key]);
  const bind = (path, opts = {}) => {
    const keys = path.split('.');
    const value = keys.reduce((o, k) => (o ? o[k] : undefined), f);
    const onChange = (e) => {
      const v = opts.type === 'checkbox' ? e.target.checked : opts.type === 'number' ? Number(e.target.value) : e.target.value;
      setF((cur) => {
        const next = structuredClone(cur);
        let o = next;
        for (const k of keys.slice(0, -1)) o = o[k];
        o[keys[keys.length - 1]] = v;
        return next;
      });
    };
    return opts.type === 'checkbox' ? { checked: Boolean(value), onChange, type: 'checkbox' } : { value: value ?? '', onChange, className: 'inp', type: opts.type || 'text' };
  };
  return [f, setF, bind];
}

function SaveBar({ onSave, disabled, children }) {
  return (
    <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
      {children}
      <button className="btn primary" disabled={disabled} onClick={onSave} data-enter-save><Icon name="save" size={15} />저장</button>
    </div>
  );
}

function CompanyTab({ settings, isAdmin, onSaved }) {
  const toast = useToast();
  const [f, , bind] = useForm(settings.company);
  const ref = useRef(null);
  const [logoKey, setLogoKey] = useState(0);
  const save = async () => {
    try {
      await api.put('/api/settings/company', f);
      toast('저장했습니다. 이후 발행되는 견적서에 반영됩니다.', 'ok');
      onSaved();
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  const upload = async (file) => {
    if (!file) return;
    try {
      await api.upload('/api/settings/logo', {}, file);
      setLogoKey(Date.now());
      toast('로고를 변경했습니다.', 'ok');
      onSaved();
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      ref.current.value = '';
    }
  };
  return (
    <div className="grid2">
      <div className="form wide">
        <label>회사명</label><input {...bind('name')} />
        <label>슬로건</label><input {...bind('slogan')} />
        <label>주소</label><input {...bind('address')} />
        <label>전화</label><input {...bind('tel')} />
        <label>팩스</label><input {...bind('fax')} />
        <label>홈페이지</label><input {...bind('web')} />
        <label>대표 이메일</label><input {...bind('email')} />
        <label>대표자</label><input {...bind('ceo')} />
        <label>사업자번호</label><input {...bind('bizNo')} />
        <label>입금계좌</label><input {...bind('bankAccount')} placeholder="예: ○○은행 000-000000-00-000 예금주 ㈜셀텍" />
        <span />
        <div className="muted small">입금계좌를 입력하면 제품 견적서 합계 아래와 AS 견적서 공급자 칸에 표시됩니다. 비워 두면 표시하지 않습니다.</div>
      </div>
      <div>
        <h4 style={{ marginBottom: 8 }}>로고 (견적서·화면 공통)</h4>
        <div style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 18, background: '#fff', textAlign: 'center' }}>
          <img key={logoKey} src={`/api/settings/logo?t=${logoKey}`} alt="로고" style={{ maxHeight: 70, maxWidth: '100%' }} />
        </div>
        <div className="muted small" style={{ marginTop: 8 }}>{settings.company.logoFileId ? '업로드한 로고를 사용 중입니다.' : '셀텍 공식 로고(기본 제공)를 사용 중입니다. 다른 로고를 쓰려면 업로드하세요. 배경이 투명한 PNG를 권장합니다.'}</div>
        {isAdmin && (
          <div className="row" style={{ marginTop: 8 }}>
            <input ref={ref} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden onChange={(e) => upload(e.target.files?.[0])} />
            <button className="btn sm" onClick={() => ref.current.click()}><Icon name="clip" size={14} />로고 업로드</button>
            {settings.company.logoFileId && <button className="btn sm" onClick={async () => { await api.del('/api/settings/logo'); setLogoKey(Date.now()); onSaved(); }}>셀텍 공식 로고로 되돌리기</button>}
          </div>
        )}
        <p className="muted small" style={{ marginTop: 12 }}>이미 발행된 견적서는 발행 시점의 회사 정보·로고로 보관되며 바뀌지 않습니다.</p>
      </div>
      {isAdmin && <div style={{ gridColumn: '1 / -1' }}><SaveBar onSave={save} /></div>}
    </div>
  );
}

function QuoteTab({ settings, isAdmin, onSaved }) {
  const toast = useToast();
  const [f, , bind] = useForm(settings.quote);
  const save = async () => {
    try {
      await api.put('/api/settings/quote', f);
      toast('저장했습니다.', 'ok');
      onSaved();
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  return (
    <div>
      <div className="grid2">
        <div className="form wide">
          <label>부가세율 (%)</label><input {...bind('vatRate', { type: 'number' })} />
          <label>견적서 최소 행 수</label><input {...bind('minRows', { type: 'number' })} />
        </div>
        <div />
        <Card title="제품 도입 기본 조건">
          <div className="form wide">
            <label>유효기간</label><input {...bind('product.validity')} />
            <label>납기</label><input {...bind('product.delivery')} />
            <label>결제조건</label><input {...bind('product.paymentTerms')} />
          </div>
        </Card>
        <Card title="AS 기술지원 기본 조건">
          <div className="form wide">
            <label>유효기간</label><input {...bind('service.validity')} />
            <label>작업 기간</label><input {...bind('service.delivery')} />
            <label>결제조건</label><input {...bind('service.paymentTerms')} />
          </div>
        </Card>
      </div>
      <p className="muted small">견적번호 형식: 제품 도입 SEL-Q-P-YYYYMMDD-001, AS 기술지원 SEL-Q-AS-YYYYMMDD-001 (일자별 자동 증가)</p>
      {isAdmin && <SaveBar onSave={save} />}
    </div>
  );
}

function SmtpTab({ settings, isAdmin, onSaved }) {
  const toast = useToast();
  const [f, , bind] = useForm({ ...settings.smtp, password: '' });
  const [result, setResult] = useState(null);
  const [testTo, setTestTo] = useState('');
  const [busy, setBusy] = useState('');
  const save = async (quiet) => {
    await api.put('/api/settings/smtp', f);
    if (!quiet) toast('저장했습니다.', 'ok');
    onSaved();
  };
  const run = async (kind) => {
    setBusy(kind);
    setResult(null);
    try {
      await save(true);
      const r = kind === 'verify' ? await api.post('/api/settings/smtp/verify') : await api.post('/api/settings/smtp/test', { to: testTo });
      setResult(r);
    } catch (e) {
      setResult({ ok: false, message: e.message });
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="grid2">
      <div className="form wide">
        <label>SMTP 서버</label><input {...bind('host')} />
        <label>포트</label>
        <div className="pair"><input {...bind('port', { type: 'number' })} /><label className="row" style={{ fontWeight: 400 }}><input {...bind('secure', { type: 'checkbox' })} /> SSL/TLS</label></div>
        <label>계정 (아이디)</label><input {...bind('user')} placeholder="예: seltec@daum.net" autoComplete="off" />
        <label>비밀번호</label>
        <div>
          <input {...bind('password')} type="password" autoComplete="new-password" placeholder={settings.smtp.hasPassword ? '저장됨 — 변경할 때만 입력' : 'Daum 메일 비밀번호 또는 앱 비밀번호'} />
          <div className="small muted" style={{ marginTop: 4 }}>{settings.smtp.hasPassword ? '✓ 비밀번호가 암호화되어 저장되어 있습니다.' : '비밀번호가 설정되지 않았습니다.'}</div>
        </div>
        <label>보내는 이름</label><input {...bind('fromName')} />
        <label>보내는 주소</label><input {...bind('fromAddress')} placeholder="비우면 계정 주소 사용" />
        <label>회신 주소</label><input {...bind('replyTo')} />
        <label>기본 참조 (CC)</label><input {...bind('defaultCc')} />
        <label>기본 숨은참조</label><input {...bind('defaultBcc')} placeholder="발송 사본 보관용 (예: 관리부 메일)" />
        <label>시간 제한 (초)</label><input {...bind('timeoutSec', { type: 'number' })} />
      </div>
      <div>
        <Card title="Daum 메일 설정 안내">
          <ol className="issue-list small">
            <li>Daum 메일 → 환경설정 → <b>IMAP/SMTP</b> 메뉴에서 <b>IMAP/SMTP 사용</b>을 켭니다.</li>
            <li>SMTP 서버 <b>smtp.daum.net</b>, 포트 <b>465</b>, SSL 사용.</li>
            <li>계정은 Daum 메일 전체 주소, 비밀번호는 메일 비밀번호를 입력합니다. 2단계 인증을 쓰는 경우 <b>앱 비밀번호</b>를 발급받아 입력합니다.</li>
            <li>비밀번호는 서버의 data/secret.key로 암호화되어 DB에 저장되며 화면에 다시 표시되지 않습니다.</li>
          </ol>
        </Card>
        {isAdmin && (
          <Card title="연결 확인">
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <button className="btn" disabled={Boolean(busy)} onClick={() => run('verify')}>{busy === 'verify' && <span className="spin" />}서버 로그인 확인</button>
              <input className="inp grow" data-enter="off" placeholder="테스트 메일 받을 주소" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
              <button className="btn" disabled={Boolean(busy) || !testTo} onClick={() => run('test')}>{busy === 'test' && <span className="spin" />}테스트 발송</button>
            </div>
            {result && (
              <div className={`alert ${result.ok ? 'ok' : 'err'}`} style={{ marginTop: 10 }}>
                <Icon name={result.ok ? 'check' : 'alert'} size={15} /> {result.ok ? `성공 ${result.response || ''}` : `${result.code ? `(${result.code}) ` : ''}${result.message}`}
              </div>
            )}
          </Card>
        )}
      </div>
      {isAdmin && (
        <div style={{ gridColumn: '1 / -1' }}>
          <SaveBar onSave={() => save().catch((e) => toast(e.message, 'err'))}>
            {settings.smtp.hasPassword && <button className="btn" onClick={async () => { await api.put('/api/settings/smtp', { ...f, password: '', clearPassword: true }); onSaved(); toast('비밀번호를 삭제했습니다.', 'ok'); }}>비밀번호 삭제</button>}
          </SaveBar>
        </div>
      )}
    </div>
  );
}

function EmailTab({ settings, isAdmin, onSaved }) {
  const toast = useToast();
  const [f, , bind] = useForm(settings.email);
  const save = async () => {
    try {
      await api.put('/api/settings/email', f);
      toast('저장했습니다.', 'ok');
      onSaved();
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  const block = (type, title) => (
    <Card title={title}>
      <div className="form wide">
        <label>제목</label><input {...bind(`${type}.subject`)} />
        <label>인사말</label><textarea rows={5} {...bind(`${type}.greeting`)} />
        <label>맺음말</label><textarea rows={3} {...bind(`${type}.closing`)} />
      </div>
    </Card>
  );
  return (
    <div>
      <div className="grid2">
        {block('PRODUCT', '제품 도입 견적 메일')}
        {block('SERVICE', 'AS 기술지원 견적 메일')}
      </div>
      <Card title="서명">
        <textarea rows={4} {...bind('signature')} />
      </Card>
      <p className="muted small">사용 가능한 치환 문자: {'{customer} {contact} {project} {quoteNo} {version} {equipment} {receiptNo} {owner} {tel} {fax} {address} {web} {email}'}. 견적 주요 내용·특이사항·제품 링크·첨부 안내는 자동으로 들어갑니다.</p>
      {isAdmin && <SaveBar onSave={save} />}
    </div>
  );
}

function AiTab({ settings, isAdmin, onSaved }) {
  const toast = useToast();
  const [f, , bind] = useForm({ ...settings.ai, apiKey: '' });
  const save = async () => {
    try {
      await api.put('/api/settings/ai', f);
      toast('저장했습니다.', 'ok');
      onSaved();
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  return (
    <div className="grid2">
      <div className="form wide">
        <label>AI 지원 사용</label><label className="row" style={{ fontWeight: 400 }}><input {...bind('enabled', { type: 'checkbox' })} /> Claude API 분석 사용 (끄면 규칙 기반만 사용)</label>
        <label>모델</label><input {...bind('model')} />
        <label>분석 수준 (effort)</label>
        <select {...bind('effort')}>
          <option value="low">low (빠름)</option>
          <option value="medium">medium (기본)</option>
          <option value="high">high (정밀)</option>
        </select>
        <label>API 키</label>
        <div>
          <input {...bind('apiKey')} type="password" autoComplete="new-password" placeholder={settings.ai.hasKey ? '저장됨 — 변경할 때만 입력' : 'sk-ant-...'} />
          <div className="small muted" style={{ marginTop: 4 }}>{settings.ai.hasKey ? '✓ API 키가 암호화되어 저장되어 있습니다.' : 'API 키가 없으면 규칙 기반 분석만 제공됩니다.'}</div>
        </div>
      </div>
      <Card title="안내">
        <ul className="issue-list small">
          <li>API 키는 Claude Console(console.anthropic.com)에서 발급합니다. 서버에 ANTHROPIC_API_KEY 환경변수를 지정해도 됩니다.</li>
          <li>AI 분석 시 견적 데이터(고객사명, 품목, 증상 등)가 Anthropic API로 전송됩니다.</li>
          <li>AI 제안은 담당자가 확인하고 [적용]을 눌러야 견적에 반영됩니다. 모든 요청과 적용 여부는 기록됩니다.</li>
        </ul>
      </Card>
      {isAdmin && (
        <div style={{ gridColumn: '1 / -1' }}>
          <SaveBar onSave={save}>
            {settings.ai.hasKey && <button className="btn" onClick={async () => { await api.put('/api/settings/ai', { ...f, apiKey: '', clearKey: true }); onSaved(); toast('API 키를 삭제했습니다.', 'ok'); }}>API 키 삭제</button>}
          </SaveBar>
        </div>
      )}
    </div>
  );
}

function UserForm({ row, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState(row ? { ...row, password: '' } : { role: 'staff', active: true });
  const on = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    try {
      const r = row ? await api.put(`/api/users/${row.id}`, f) : await api.post('/api/users', f);
      toast('저장했습니다.', 'ok');
      onSaved(r);
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  return (
    <Modal title={row ? '사용자 수정' : '사용자 추가'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>취소</button><button className="btn primary" onClick={save}>저장</button></>}>
      <div className="form wide">
        <label className="req">아이디</label><input className="inp" value={f.username || ''} onChange={on('username')} disabled={Boolean(row)} />
        <label className="req">이름</label><input className="inp" value={f.name || ''} onChange={on('name')} />
        <label>부서</label><input className="inp" value={f.dept || ''} onChange={on('dept')} placeholder="견적서 담당자 표기 (예: 관리부)" />
        <label>이메일</label><input className="inp" value={f.email || ''} onChange={on('email')} />
        <label>전화</label><input className="inp" value={f.phone || ''} onChange={on('phone')} />
        <label className="req">권한</label>
        <select className="inp" value={f.role} onChange={on('role')}>{Object.entries(ROLES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <label className={row ? '' : 'req'}>{row ? '비밀번호 초기화' : '초기 비밀번호'}</label>
        <input className="inp" type="password" autoComplete="new-password" value={f.password || ''} onChange={on('password')} placeholder={row ? '입력 시 초기화 (다음 로그인 때 변경 요구)' : '8자 이상'} />
        {row && <><label>사용</label><label className="row"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> 로그인 허용</label></>}
      </div>
      <p className="muted small">담당자: 견적 작성·검토 요청·이메일 발송 / 승인권자: 표준가격 승인, 견적 발행, 수주·실주 처리 / 관리자: 전체 + 환경설정</p>
    </Modal>
  );
}

function UsersTab({ isAdmin }) {
  const users = useLoad(() => api.get('/api/users'), []);
  const [edit, setEdit] = useState(null);
  return (
    <div>
      {isAdmin && <div className="row" style={{ marginBottom: 10 }}><button className="btn primary sm" onClick={() => setEdit({})}><Icon name="plus" size={14} />사용자 추가</button></div>}
      <table className="tbl">
        <thead><tr><th>아이디</th><th>이름</th><th>부서</th><th>이메일</th><th>권한</th><th>상태</th><th style={{ width: 50 }} /></tr></thead>
        <tbody>
          {(users.data || []).map((u) => (
            <tr key={u.id} className={u.active ? '' : 'muted'}>
              <td>{u.username}</td><td>{u.name}</td><td>{u.dept}</td><td className="small">{u.email}</td><td>{ROLES[u.role]}</td>
              <td className="small">{u.active ? '사용' : '중지'}{u.mustChangePassword ? ' · 비밀번호 변경 필요' : ''}</td>
              <td>{isAdmin && <button className="btn ghost sm" onClick={() => setEdit(u)}><Icon name="edit" size={14} /></button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {edit && <UserForm row={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={(list) => { users.setData(list); setEdit(null); }} />}
    </div>
  );
}

export default function Settings() {
  const { user, refreshSettings } = useApp();
  const isAdmin = user.role === 'admin';
  const [tab, setTab] = useState('company');
  const { data: settings, error, reload } = useLoad(() => api.get('/api/settings'), []);
  const onSaved = () => {
    reload();
    refreshSettings();
  };
  if (error) return <ErrorBox error={error} />;
  if (!settings) return <Spinner />;
  const props = { settings, isAdmin, onSaved };
  return (
    <div>
      <div className="page-head">
        <h1>환경설정</h1>
        {!isAdmin && <span className="tag amber">조회 전용 — 변경은 관리자 권한이 필요합니다</span>}
      </div>
      <Card>
        <Tabs value={tab} onChange={setTab} tabs={[
          { key: 'company', label: '회사 정보·로고' },
          { key: 'quote', label: '견적 기본값' },
          { key: 'smtp', label: '메일 발송 (SMTP)' },
          { key: 'email', label: '이메일 문구' },
          { key: 'ai', label: 'AI 지원' },
          { key: 'users', label: '사용자·권한' },
        ]} />
        <div style={{ marginTop: 16 }}>
          {tab === 'company' && <CompanyTab {...props} />}
          {tab === 'quote' && <QuoteTab {...props} />}
          {tab === 'smtp' && <SmtpTab {...props} />}
          {tab === 'email' && <EmailTab {...props} />}
          {tab === 'ai' && <AiTab {...props} />}
          {tab === 'users' && <UsersTab isAdmin={isAdmin} />}
        </div>
      </Card>
    </div>
  );
}
