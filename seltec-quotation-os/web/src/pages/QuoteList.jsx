import { useState } from 'react';
import { api, fileUrl, qs } from '../api.js';
import { navigate } from '../router.js';
import { ErrorBox, fmtDate, Icon, Spinner, StatusBadge, useLoad, won } from '../components/ui.jsx';
import { QUOTE_STATUS } from '@shared/constants.js';

export function QuoteTable({ rows, type, empty = '견적이 없습니다.' }) {
  return (
    <>
    {/* 핸드폰: 한 건씩 카드 */}
    <div className="m-list" data-testid="quote-cards">
      {rows.map((q) => (
        <div key={q.id} className="m-card" onClick={() => navigate(`/quotes/${q.id}`)}>
          <div className="row">
            <b className="grow" style={{ overflowWrap: 'anywhere' }}>{q.customer_name || '(고객사 미지정)'}</b>
            <StatusBadge status={q.status} />
          </div>
          <div className="small muted" style={{ marginTop: 2 }}>
            {type === 'SERVICE' ? `${q.title || ''}${q.service_type ? ` · ${q.service_type}` : ''}` : q.project_name || q.title}
          </div>
          <div className="row" style={{ marginTop: 6 }}>
            <span className="small mono">{q.quote_no} · {q.latest_label}{q.latest_status === 'issued' ? '' : ' 작성중'}</span>
            <b className="mono" style={{ marginLeft: 'auto' }}>{won(q.status === 'won' && q.won_amount != null ? q.won_amount : q.supply_amount)}원</b>
          </div>
          <div className="row small muted" style={{ marginTop: 2 }}>
            <span>{fmtDate(q.created_at)} · {q.owner_name || '-'}</span>
            {q.issued_pdf_file_id && (
              <a style={{ marginLeft: 'auto' }} href={fileUrl(q.issued_pdf_file_id)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                <Icon name="pdf" size={16} className="pdf-ico" /> {q.issued_label} PDF
              </a>
            )}
          </div>
        </div>
      ))}
      {!rows.length && <div className="empty">{empty}</div>}
    </div>
    <div className="tbl-wrap d-only">
      <table className="tbl" data-testid="quote-table">
        <thead>
          <tr>
            <th style={{ width: 190 }}>견적번호</th>
            <th>고객사</th>
            <th>{type === 'SERVICE' ? '대상 장비 / 구분' : '프로젝트'}</th>
            <th style={{ width: 90 }}>버전</th>
            <th style={{ width: 90 }}>상태</th>
            <th className="num" style={{ width: 130 }}>공급가액</th>
            <th style={{ width: 96 }}>작성일</th>
            <th style={{ width: 80 }}>담당</th>
            <th style={{ width: 60 }}>PDF</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((q) => (
            <tr key={q.id} className="click" onClick={() => navigate(`/quotes/${q.id}`)}>
              <td><b>{q.quote_no}</b>{q.receipt_no && <div className="small muted">{q.receipt_no}</div>}</td>
              <td>{q.customer_name}</td>
              <td className="small">{type === 'SERVICE' ? `${q.title || ''}${q.service_type ? ` · ${q.service_type}` : ''}` : q.project_name || q.title}</td>
              <td className="small">
                {q.latest_label} <span className="muted">{q.latest_status === 'issued' ? '발행' : '작성중'}</span>
                {q.version_count > 1 && <div className="muted">{q.latest_revision}</div>}
              </td>
              <td><StatusBadge status={q.status} /></td>
              <td className="num">{won(q.status === 'won' && q.won_amount != null ? q.won_amount : q.supply_amount)}</td>
              <td className="small">{fmtDate(q.created_at)}</td>
              <td className="small">{q.owner_name}</td>
              <td onClick={(e) => e.stopPropagation()}>
                {q.issued_pdf_file_id ? <a href={fileUrl(q.issued_pdf_file_id)} target="_blank" rel="noreferrer" title={`${q.issued_label} 발행본`}><Icon name="pdf" className="pdf-ico" /></a> : <span className="muted">-</span>}
              </td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={9} className="c muted" style={{ padding: 30 }}>{empty}</td></tr>}
        </tbody>
      </table>
    </div>
    </>
  );
}

export default function QuoteList({ type }) {
  const [f, setF] = useState({ q: '', status: '', from: '', to: '' });
  const { data, loading, error } = useLoad(() => api.get(`/api/quotes${qs({ type, ...f })}`), [type, f.q, f.status, f.from, f.to]);
  const rows = data || [];
  const sum = rows.reduce((s, q) => s + (q.supply_amount || 0), 0);
  return (
    <div>
      <div className="page-head">
        <h1>{type === 'SERVICE' ? 'AS 견적 관리' : '견적서 관리'}</h1>
        <div className="right">
          <button className="btn primary" onClick={() => navigate(type === 'SERVICE' ? '/service/new' : '/product/new')}><Icon name="plus" size={16} />{type === 'SERVICE' ? 'AS 견적서 작성' : '신규 견적서 작성'}</button>
        </div>
      </div>
      <div className="card">
        <div className="card-b">
          <div className="filters">
            <input className="inp" style={{ width: 260 }} placeholder="견적번호, 고객사, 프로젝트, 접수번호" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
            <select className="inp" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
              <option value="">전체 상태</option>
              {Object.entries(QUOTE_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <input className="inp" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
            <span className="muted">~</span>
            <input className="inp" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
            <span className="muted small" style={{ marginLeft: 'auto' }}>{rows.length}건 · 공급가 합계 {won(sum)}원</span>
          </div>
          {error && <ErrorBox error={error} />}
          {loading && !data ? <Spinner /> : <QuoteTable rows={rows} type={type} />}
        </div>
      </div>
    </div>
  );
}
