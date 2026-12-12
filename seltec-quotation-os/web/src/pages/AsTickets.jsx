import { useEffect, useState } from 'react';
import { api, qs } from '../api.js';
import { navigate } from '../router.js';
import { Card, ErrorBox, Icon, Modal, Spinner, useLoad, useToast } from '../components/ui.jsx';
import { AS_TICKET_STATUS, SERVICE_TYPES } from '@shared/constants.js';
import { todayIso } from '@shared/calc.js';

const TONE = { 접수: 'blue', 견적: 'amber', 작업예정: 'teal', 작업중: 'teal', 완료: 'green', 취소: 'gray' };
const CHANNELS = ['전화', '이메일', '방문', '정기점검', '기타'];

export function TicketForm({ row, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState(() => row || { received_at: todayIso(), channel: '전화', service_type: '유상 AS', status: '접수' });
  const customers = useLoad(() => api.get('/api/customers'), []);
  const [cust, setCust] = useState(null);
  const users = useLoad(() => api.get('/api/users'), []);
  useEffect(() => {
    if (f.customer_id) api.get(`/api/customers/${f.customer_id}`).then(setCust).catch(() => setCust(null));
    else setCust(null);
  }, [f.customer_id]);
  const on = (k, num) => (e) => setF({ ...f, [k]: num ? (e.target.value ? Number(e.target.value) : null) : e.target.value });
  const save = async () => {
    try {
      const body = { ...f };
      for (const k of ['customer_name', 'contact_name', 'contact_email', 'site_name', 'model', 'serial_no', 'quote_id', 'quote_no', 'history', 'contact_title', 'contact_dept', 'site_address', 'install_date', 'warranty_end']) delete body[k];
      const r = row ? await api.put(`/api/as-tickets/${row.id}`, body) : await api.post('/api/as-tickets', body);
      toast(row ? '저장했습니다.' : `${r.receipt_no} 접수했습니다.`, 'ok');
      onSaved(r);
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  return (
    <Modal title={row ? `AS 접수 ${row.receipt_no}` : 'AS 접수 등록'} size="lg" onClose={onClose} footer={
      <>
        {row && <button className="btn green-o" style={{ marginRight: 'auto' }} onClick={() => navigate(row.quote_id ? `/quotes/${row.quote_id}` : `/service/new?ticket=${row.id}`)}><Icon name="filePlus" size={15} />{row.quote_id ? `견적 ${row.quote_no} 열기` : 'AS 견적 작성'}</button>}
        <button className="btn" onClick={onClose}>취소</button>
        <button className="btn primary" onClick={save} data-testid="ticket-save">저장</button>
      </>
    }>
      <div className="grid2">
        <div className="form wide">
          <label className="req">고객사</label>
          <select className="inp" value={f.customer_id || ''} onChange={(e) => setF({ ...f, customer_id: e.target.value ? Number(e.target.value) : null, contact_id: null, site_id: null, equipment_id: null })} data-testid="ticket-customer">
            <option value="">선택</option>
            {(customers.data || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <label>요청 담당자</label>
          <select className="inp" value={f.contact_id || ''} onChange={on('contact_id', true)}>
            <option value="">선택</option>
            {(cust?.contacts || []).map((c) => <option key={c.id} value={c.id}>{c.name} {c.title || ''}</option>)}
          </select>
          <label>설치 사업장</label>
          <select className="inp" value={f.site_id || ''} onChange={on('site_id', true)}>
            <option value="">선택</option>
            {(cust?.sites || []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.region || '-'})</option>)}
          </select>
          <label>대상 장비</label>
          <select className="inp" value={f.equipment_id || ''} onChange={on('equipment_id', true)}>
            <option value="">선택 (미등록 장비는 고객사 관리에서 등록)</option>
            {(cust?.equipment || []).map((e) => <option key={e.id} value={e.id}>{e.model} / {e.serial_no || '-'}</option>)}
          </select>
          <label>접수일 / 경로</label>
          <div className="pair"><input className="inp" type="date" value={f.received_at || ''} onChange={on('received_at')} /><select className="inp" value={f.channel || ''} onChange={on('channel')}>{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select></div>
          <label>업무 구분</label>
          <select className="inp" value={f.service_type || ''} onChange={on('service_type')}>{SERVICE_TYPES.map((s) => <option key={s}>{s}</option>)}</select>
        </div>
        <div className="form wide">
          <label>고장·이상 증상</label>
          <textarea className="inp" rows={3} value={f.symptom || ''} onChange={on('symptom')} data-testid="ticket-symptom" />
          <label>고객 요청사항</label>
          <textarea className="inp" rows={2} value={f.request || ''} onChange={on('request')} />
          <label>진행 상태</label>
          <select className="inp" value={f.status || '접수'} onChange={on('status')}>{AS_TICKET_STATUS.map((s) => <option key={s}>{s}</option>)}</select>
          <label>담당 엔지니어</label>
          <input className="inp" list="engineers" value={f.engineer || ''} onChange={on('engineer')} />
          <datalist id="engineers">{(users.data || []).map((u) => <option key={u.id} value={u.name} />)}</datalist>
          <label>방문 예정일</label>
          <input className="inp" type="date" value={f.visit_date || ''} onChange={on('visit_date')} />
          <label>작업 결과</label>
          <textarea className="inp" rows={2} value={f.result || ''} onChange={on('result')} placeholder="완료 시 작업 결과 (장비 이력에 남습니다)" />
        </div>
      </div>
    </Modal>
  );
}

export default function AsTickets({ query = {} }) {
  const [f, setF] = useState({ q: '', status: '', open: '1' });
  const [edit, setEdit] = useState(null);
  const list = useLoad(() => api.get(`/api/as-tickets${qs(f)}`), [f.q, f.status, f.open]);
  useEffect(() => {
    if (query.id) api.get(`/api/as-tickets/${query.id}`).then(setEdit).catch(() => {});
  }, [query.id]);
  const rows = list.data || [];
  return (
    <div>
      <div className="page-head">
        <h1>AS 접수 관리</h1>
        <div className="right"><button className="btn primary" onClick={() => setEdit({})} data-testid="ticket-add"><Icon name="plus" size={16} />AS 접수 등록</button></div>
      </div>
      <Card>
        <div className="filters">
          <input className="inp" style={{ width: 240 }} placeholder="접수번호, 고객사, 장비, 증상" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
          <select className="inp" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value, open: '' })}>
            <option value="">전체 상태</option>
            {AS_TICKET_STATUS.map((s) => <option key={s}>{s}</option>)}
          </select>
          <label className="row small"><input type="checkbox" checked={Boolean(f.open)} onChange={(e) => setF({ ...f, open: e.target.checked ? '1' : '' })} /> 미완료만</label>
          <span className="muted small" style={{ marginLeft: 'auto' }}>{rows.length}건</span>
        </div>
        {list.error && <ErrorBox error={list.error} />}
        {list.loading && !list.data ? <Spinner /> : (
          <table className="tbl" data-testid="ticket-table">
            <thead><tr><th>접수번호</th><th>접수일</th><th>고객사</th><th>장비</th><th>구분</th><th>증상</th><th>엔지니어</th><th>방문일</th><th>상태</th><th>견적</th></tr></thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} className="click" onClick={() => setEdit(t)}>
                  <td><b>{t.receipt_no}</b></td>
                  <td className="small">{t.received_at}</td>
                  <td>{t.customer_name}<div className="small muted">{t.site_name}</div></td>
                  <td className="small">{t.model}<div className="muted">{t.serial_no}</div></td>
                  <td className="small">{t.service_type}</td>
                  <td className="small" style={{ maxWidth: 260 }}>{t.symptom}</td>
                  <td className="small">{t.engineer}</td>
                  <td className="small">{t.visit_date}</td>
                  <td><span className={`badge ${TONE[t.status]}`}>{t.status}</span></td>
                  <td onClick={(e) => e.stopPropagation()}>
                    {t.quote_id ? <a className="small" onClick={() => navigate(`/quotes/${t.quote_id}`)} style={{ cursor: 'pointer' }}>{t.quote_no}</a> : (
                      <button className="btn sm green-o" onClick={() => navigate(`/service/new?ticket=${t.id}`)} data-testid={`ticket-quote-${t.id}`}>견적 작성</button>
                    )}
                  </td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={10} className="c muted" style={{ padding: 24 }}>접수 건이 없습니다.</td></tr>}
            </tbody>
          </table>
        )}
      </Card>
      {edit && <TicketForm row={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); list.reload(); }} />}
    </div>
  );
}
