import { useState } from 'react';
import { api } from '../api.js';
import { navigate } from '../router.js';
import { Card, Empty, ErrorBox, Icon, Spinner, StatusBadge, useLoad, won } from '../components/ui.jsx';
import { todayIso } from '@shared/calc.js';

function EquipmentDetail({ id }) {
  const { data: e, error } = useLoad(() => api.get(`/api/equipment/${id}`), [id]);
  if (error) return <ErrorBox error={error} />;
  if (!e) return <Spinner />;
  const inWarranty = e.warranty_end && e.warranty_end >= todayIso();
  const counts = {};
  for (const h of e.history) for (const w of String(h.symptom || '').split(/[\s,()/]+/).filter((x) => x.length >= 2)) counts[w] = (counts[w] || 0) + 1;
  const repeated = Object.entries(counts).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]);
  return (
    <div className="stack">
      <Card title={`${e.model} ${e.serial_no ? `(${e.serial_no})` : ''}`} right={
        <>
          <button className="btn sm" onClick={() => navigate(`/customers?id=${e.customer_id}`)}><Icon name="users" size={14} />고객사</button>
          <button className="btn sm green-o" onClick={() => navigate(`/service/new?customer=${e.customer_id}&equipment=${e.id}`)}><Icon name="filePlus" size={14} />AS 견적 작성</button>
        </>
      }>
        <dl className="dl">
          <dt>고객사</dt><dd>{e.customer_name}</dd>
          <dt>설치 사업장</dt><dd>{e.site_name || '-'} {e.site_address ? `· ${e.site_address}` : ''}</dd>
          <dt>설치일</dt><dd>{e.install_date || '-'}</dd>
          <dt>보증</dt><dd>{e.warranty_end ? <>{e.warranty_end}까지 <span className={`badge ${inWarranty ? 'green' : 'gray'}`}>{inWarranty ? '보증기간 내' : '만료'}</span></> : '-'}</dd>
          <dt>상태</dt><dd>{e.status || '-'}</dd>
          <dt>메모</dt><dd>{e.memo || '-'}</dd>
        </dl>
        {repeated.length > 0 && (
          <div className="alert warn" style={{ marginTop: 12 }}>
            <Icon name="alert" size={15} /> 반복 증상 키워드: {repeated.slice(0, 6).map(([w, n]) => `${w}(${n})`).join(', ')}
          </div>
        )}
      </Card>
      <Card title={`AS 이력 (${e.history.length})`}>
        <table className="tbl">
          <thead><tr><th>접수번호</th><th>접수일</th><th>구분</th><th>증상</th><th>결과</th><th>상태</th><th>견적</th><th className="num">금액</th></tr></thead>
          <tbody>
            {e.history.map((h) => (
              <tr key={h.id}>
                <td className="click" onClick={() => navigate(`/service/tickets?id=${h.id}`)}><b>{h.receipt_no}</b></td>
                <td className="small">{h.received_at}</td>
                <td className="small">{h.service_type}</td>
                <td className="small">{h.symptom}</td>
                <td className="small">{h.result}</td>
                <td className="small">{h.status}</td>
                <td className="small">{h.quote_no ? <span className="row" style={{ gap: 4 }}>{h.quote_no} <StatusBadge status={h.quote_status} /></span> : '-'}</td>
                <td className="num">{h.quote_amount != null ? won(h.quote_amount) : ''}</td>
              </tr>
            ))}
            {!e.history.length && <tr><td colSpan={8} className="c muted" style={{ padding: 18 }}>AS 이력이 없습니다.</td></tr>}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

export default function Equipment({ query = {} }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(query.id ? Number(query.id) : null);
  const list = useLoad(() => api.get(`/api/equipment${q ? `?q=${encodeURIComponent(q)}` : ''}`), [q]);
  const rows = list.data || [];
  const current = sel ?? rows[0]?.id;
  return (
    <div>
      <div className="page-head">
        <h1>장비·AS 이력</h1>
        <span className="muted small">장비는 고객사 관리 &gt; 장비 탭에서 등록합니다.</span>
      </div>
      <div className="split">
        <Card bodyClass="p0">
          <div style={{ padding: 10 }}><input className="inp" data-enter="off" placeholder="모델명, 제조번호, 고객사" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          {list.error && <ErrorBox error={list.error} />}
          {list.loading && !list.data && <Spinner />}
          {rows.map((e) => (
            <div key={e.id} className={`list-item ${current === e.id ? 'on' : ''}`} onClick={() => setSel(e.id)}>
              <div className="row" style={{ justifyContent: 'space-between' }}><b>{e.model}</b><span className="small muted">{e.serial_no}</span></div>
              <div className="small muted">{e.customer_name} · {e.site_name || '-'} · AS {e.ticket_count}건{e.last_as_date ? ` (최근 ${e.last_as_date})` : ''}</div>
            </div>
          ))}
          {list.data && !rows.length && <Empty>등록된 장비가 없습니다.</Empty>}
        </Card>
        {current ? <EquipmentDetail key={current} id={current} /> : <Card><Empty>장비를 선택하세요.</Empty></Card>}
      </div>
    </div>
  );
}
