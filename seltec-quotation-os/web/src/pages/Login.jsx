import { useState } from 'react';
import { api, setFileToken } from '../api.js';

export default function Login({ onLogin }) {
  const [f, setF] = useState({ username: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const r = await api.post('/api/auth/login', f);
      setFileToken(r.fileToken);
      onLogin(r.user);
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="login">
      <form className="box" onSubmit={submit}>
        <div className="row" style={{ gap: 12, marginBottom: 6 }}>
          <img src="/api/settings/logo" alt="SELTEC" />
        </div>
        <h2 style={{ fontSize: 22, margin: '10px 0 2px' }}>Quotation OS</h2>
        <div className="muted" style={{ marginBottom: 20 }}>제품 도입 · AS 기술지원 통합 견적 시스템</div>
        <div className="stack" style={{ gap: 10 }}>
          <input className="inp" placeholder="아이디" autoFocus value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} name="username" />
          <input className="inp" placeholder="비밀번호" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} name="password" />
          {err && <div className="alert err">{err}</div>}
          <button className="btn primary lg" disabled={busy} type="submit">로그인</button>
        </div>
      </form>
    </div>
  );
}
