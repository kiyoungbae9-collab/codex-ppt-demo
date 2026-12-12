import { useState } from 'react';
import { api, fileUrl, qs } from '../api.js';
import { navigate } from '../router.js';
import { Card, ErrorBox, fileSize, fmtDateTime, Icon, Modal, Spinner, useLoad, useToast } from '../components/ui.jsx';

const ST = { sent: ['green', '발송 완료'], failed: ['red', '발송 실패'], sending: ['gray', '발송 중'] };

function EmailDetail({ id, onClose, onResent }) {
  const toast = useToast();
  const { data: e, error } = useLoad(() => api.get(`/api/emails/${id}`), [id]);
  const [busy, setBusy] = useState(false);
  const resend = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/api/emails/${id}/resend`);
      toast(r.status === 'sent' ? '재발송했습니다.' : `재발송 실패: ${r.error_message}`, r.status === 'sent' ? 'ok' : 'err');
      onResent();
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="발송 상세" size="lg" onClose={onClose} footer={
      <>
        {e && <button className="btn" style={{ marginRight: 'auto' }} onClick={() => navigate(`/quotes/${e.quote_id}`)}>견적 열기</button>}
        {e?.status === 'failed' && <button className="btn primary" disabled={busy} onClick={resend}>{busy && <span className="spin" />}<Icon name="refresh" size={15} />재발송</button>}
        <button className="btn" onClick={onClose}>닫기</button>
      </>
    }>
      {error && <ErrorBox error={error} />}
      {!e ? <Spinner /> : (
        <>
          {e.status === 'failed' && <div className="alert err" style={{ marginBottom: 12 }}><Icon name="alert" size={16} /> <div><b>실패 원인</b> ({e.error_code}) — {e.error_message}</div></div>}
          <dl className="dl" style={{ marginBottom: 12 }}>
            <dt>견적</dt><dd>{e.quote_no} {e.version_label} · {e.customer_name}</dd>
            <dt>상태</dt><dd><span className={`badge ${ST[e.status][0]}`}>{ST[e.status][1]}</span> {e.sent_at && fmtDateTime(e.sent_at)}</dd>
            <dt>보낸 사람</dt><dd>{e.from_addr} ({e.created_by_name})</dd>
            <dt>받는 사람</dt><dd>{e.to_addrs}</dd>
            {e.cc_addrs && <><dt>참조</dt><dd>{e.cc_addrs}</dd></>}
            {e.bcc_addrs && <><dt>숨은참조</dt><dd>{e.bcc_addrs}</dd></>}
            <dt>제목</dt><dd>{e.subject}</dd>
            <dt>작성 일시</dt><dd>{fmtDateTime(e.created_at)}</dd>
            {e.message_id && <><dt>Message-ID</dt><dd className="small">{e.message_id}</dd></>}
            {e.smtp_response && <><dt>서버 응답</dt><dd className="small">{e.smtp_response}</dd></>}
            {e.retry_of && <><dt>재발송</dt><dd>#{e.retry_of} 건의 재발송</dd></>}
            <dt>첨부</dt>
            <dd>
              {e.attachments.map((a) => (
                <div key={a.fileId}><a href={fileUrl(a.fileId)} target="_blank" rel="noreferrer">{a.name}</a> <span className="muted small">{fileSize(a.size)}</span></div>
              ))}
            </dd>
          </dl>
          <h4 style={{ marginBottom: 6 }}>본문</h4>
          <iframe title="본문" sandbox="" srcDoc={e.body_html} style={{ width: '100%', height: 420, border: '1px solid var(--line)', borderRadius: 8, background: '#fff' }} />
        </>
      )}
    </Modal>
  );
}

export default function EmailLogs() {
  const [f, setF] = useState({ q: '', status: '', type: '' });
  const [detail, setDetail] = useState(null);
  const list = useLoad(() => api.get(`/api/emails${qs(f)}`), [f.q, f.status, f.type]);
  const rows = list.data || [];
  return (
    <div>
      <div className="page-head">
        <h1>발송 이력</h1>
        <span className="muted small">모든 견적 이메일의 수신자·일시·본문·첨부·결과·버전이 기록되며 수정·삭제할 수 없습니다.</span>
      </div>
      <Card>
        <div className="filters">
          <input className="inp" style={{ width: 240 }} placeholder="수신자, 제목, 견적번호, 고객사" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
          <select className="inp" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
            <option value="">전체 업무</option>
            <option value="PRODUCT">제품 도입</option>
            <option value="SERVICE">AS 기술지원</option>
          </select>
          <select className="inp" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
            <option value="">전체 결과</option>
            <option value="sent">발송 완료</option>
            <option value="failed">발송 실패</option>
          </select>
          <span className="muted small" style={{ marginLeft: 'auto' }}>{rows.length}건 · 실패 {rows.filter((r) => r.status === 'failed').length}건</span>
        </div>
        {list.error && <ErrorBox error={list.error} />}
        {list.loading && !list.data ? <Spinner /> : (
          <table className="tbl" data-testid="email-table">
            <thead><tr><th style={{ width: 140 }}>일시</th><th>견적</th><th>고객사</th><th>받는 사람</th><th>제목</th><th style={{ width: 60 }}>첨부</th><th style={{ width: 96 }}>결과</th><th style={{ width: 80 }}>발송자</th></tr></thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id} className="click" onClick={() => setDetail(e.id)}>
                  <td className="small">{fmtDateTime(e.sent_at || e.created_at)}</td>
                  <td className="small"><b>{e.quote_no}</b> {e.version_label}<div className="muted">{e.business_type === 'SERVICE' ? 'AS' : '제품'}</div></td>
                  <td className="small">{e.customer_name}</td>
                  <td className="small">{e.to_addrs}</td>
                  <td className="small">{e.subject}</td>
                  <td className="small c">{e.attachments.length}</td>
                  <td>
                    <span className={`badge ${ST[e.status][0]}`}>{ST[e.status][1]}</span>
                    {e.retry_count > 0 && <div className="small muted">재발송 {e.retry_count}</div>}
                    {e.status === 'failed' && <div className="small" style={{ color: 'var(--red)' }} title={e.error_message}>{String(e.error_message || '').slice(0, 24)}…</div>}
                  </td>
                  <td className="small">{e.created_by_name}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={8} className="c muted" style={{ padding: 24 }}>발송 이력이 없습니다.</td></tr>}
            </tbody>
          </table>
        )}
      </Card>
      {detail && <EmailDetail id={detail} onClose={() => setDetail(null)} onResent={() => { setDetail(null); list.reload(); }} />}
    </div>
  );
}
