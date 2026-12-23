import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { navigate } from '../router.js';
import { Card, Empty, ErrorBox, fmtDate, Icon, Modal, Spinner, StatusBadge, Tabs, useLoad, useToast, won } from '../components/ui.jsx';

const REGIONS = ['서울', '경기', '인천', '충청', '강원', '경상', '전라', '제주'];

const CHILD = {
  contacts: {
    label: '담당자',
    cols: [['name', '이름'], ['dept', '부서'], ['title', '직책'], ['email', '이메일'], ['phone', '전화'], ['mobile', '휴대폰']],
    fields: [['name', '이름', 'text', true], ['dept', '부서'], ['title', '직책'], ['email', '이메일', 'email'], ['phone', '전화'], ['mobile', '휴대폰'], ['is_primary', '주 담당자', 'check'], ['memo', '메모', 'textarea']],
  },
  sites: {
    label: '사업장',
    cols: [['name', '사업장명'], ['region', '지역'], ['address', '주소'], ['phone', '전화']],
    fields: [['name', '사업장명', 'text', true], ['region', '지역 (출장비 기준)', 'region'], ['address', '주소'], ['phone', '전화'], ['memo', '메모', 'textarea']],
  },
  projects: {
    label: '프로젝트',
    cols: [['name', '프로젝트명'], ['business_type', '구분'], ['status', '상태'], ['created_at', '등록일']],
    fields: [['name', '프로젝트명', 'text', true], ['business_type', '구분', 'btype'], ['status', '상태'], ['memo', '메모', 'textarea']],
  },
  equipment: {
    label: '장비',
    cols: [['model', '모델명'], ['serial_no', '제조번호'], ['site_name', '사업장'], ['install_date', '설치일'], ['warranty_end', '보증 만료'], ['status', '상태']],
    fields: [['item_id', '제품', 'product'], ['model', '모델명', 'text', true], ['serial_no', '제조번호'], ['site_id', '설치 사업장', 'site'], ['install_date', '설치일', 'date'], ['warranty_months', '보증기간(개월)', 'number'], ['warranty_end', '보증 만료일 (비우면 자동 계산)', 'date'], ['status', '상태'], ['memo', '메모', 'textarea']],
  },
};

function ChildForm({ kind, row, customer, onClose, onSaved }) {
  const toast = useToast();
  const def = CHILD[kind];
  const [f, setF] = useState(() => ({ ...(row || {}), ...(kind === 'equipment' && !row ? { warranty_months: 12, status: '가동' } : {}), ...(kind === 'projects' && !row ? { business_type: 'PRODUCT', status: '진행' } : {}) }));
  const products = useLoad(() => (kind === 'equipment' ? api.get('/api/items?domain=PRODUCT&category=product') : Promise.resolve([])), [kind]);
  // 제품을 고르면 모델명(비어 있을 때)과 그 제품의 무상 보증기간을 채운다
  const pickProduct = (id) => {
    const it = (products.data || []).find((p) => p.id === id);
    setF({ ...f, item_id: id || null, ...(it && !f.model ? { model: it.name } : {}), ...(it?.warranty_months != null ? { warranty_months: it.warranty_months, warranty_end: '' } : {}) });
  };
  const save = async () => {
    try {
      const body = { ...f };
      if (kind === 'contacts') body.is_primary = body.is_primary ? 1 : 0;
      const r = row ? await api.put(`/api/${kind}/${row.id}`, body) : await api.post(`/api/customers/${customer.id}/${kind}`, body);
      toast('저장했습니다.', 'ok');
      onSaved(r);
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  const input = ([k, label, type = 'text', req]) => {
    const v = f[k] ?? '';
    const on = (val) => setF({ ...f, [k]: val });
    let el;
    if (type === 'textarea') el = <textarea className="inp" rows={2} value={v} onChange={(e) => on(e.target.value)} />;
    else if (type === 'check') el = <label className="row"><input type="checkbox" checked={Boolean(f[k])} onChange={(e) => on(e.target.checked)} /> 예</label>;
    else if (type === 'region') el = <select className="inp" value={v} onChange={(e) => on(e.target.value)}><option value="">선택</option>{REGIONS.map((r) => <option key={r}>{r}</option>)}</select>;
    else if (type === 'btype') el = <select className="inp" value={v} onChange={(e) => on(e.target.value)}><option value="PRODUCT">제품 도입</option><option value="SERVICE">AS 기술지원</option></select>;
    else if (type === 'product') el = <select className="inp" value={v} onChange={(e) => pickProduct(e.target.value ? Number(e.target.value) : null)}><option value="">선택 안 함</option>{(products.data || []).map((p) => <option key={p.id} value={p.id}>{p.name}{p.warranty_months != null ? ` (보증 ${p.warranty_months}개월)` : ''}</option>)}</select>;
    else if (type === 'site') el = <select className="inp" value={v} onChange={(e) => on(e.target.value ? Number(e.target.value) : '')}><option value="">선택</option>{customer.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>;
    else el = <input className="inp" type={type} value={v} onChange={(e) => on(e.target.value)} />;
    return [<label key={`l${k}`} className={req ? 'req' : ''}>{label}</label>, <div key={`i${k}`}>{el}</div>];
  };
  return (
    <Modal title={`${def.label} ${row ? '수정' : '추가'}`} onClose={onClose} footer={<>{row && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={async () => { await api.put(`/api/${kind}/${row.id}`, { active: 0 }).then(onSaved); }}>삭제(숨김)</button>}<button className="btn" onClick={onClose}>취소</button><button className="btn primary" onClick={save}>저장</button></>}>
      <div className="form wide">{def.fields.map(input)}</div>
    </Modal>
  );
}

function CustomerForm({ row, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState(row || {});
  const fields = [['name', '고객사명', true], ['biz_no', '사업자번호'], ['ceo', '대표자'], ['industry', '업종'], ['address', '주소'], ['phone', '전화'], ['fax', '팩스'], ['email', '대표 이메일'], ['memo', '메모']];
  const save = async () => {
    try {
      const r = row ? await api.put(`/api/customers/${row.id}`, f) : await api.post('/api/customers', f);
      toast('저장했습니다.', 'ok');
      onSaved(r);
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  return (
    <Modal title={row ? '고객사 정보 수정' : '고객사 등록'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>취소</button><button className="btn primary" onClick={save} data-testid="customer-save">저장</button></>}>
      <div className="form wide">
        {fields.map(([k, l, req]) => [
          <label key={`l${k}`} className={req ? 'req' : ''}>{l}</label>,
          k === 'memo' ? <textarea key={k} className="inp" rows={3} value={f[k] || ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} /> : <input key={k} className="inp" value={f[k] || ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} data-testid={`cf-${k}`} />,
        ])}
      </div>
    </Modal>
  );
}

function Detail({ id, onChanged }) {
  const [tab, setTab] = useState('info');
  const [edit, setEdit] = useState(null);
  const [editInfo, setEditInfo] = useState(false);
  const { data: c, error, setData, reload } = useLoad(() => api.get(`/api/customers/${id}`), [id]);
  if (error) return <ErrorBox error={error} />;
  if (!c) return <Spinner />;
  const counts = { contacts: c.contacts.length, sites: c.sites.length, projects: c.projects.length, equipment: c.equipment.length };
  return (
    <Card
      title={<h3>{c.name}</h3>}
      right={
        <>
          <button className="btn sm" onClick={() => setEditInfo(true)}><Icon name="edit" size={14} />정보 수정</button>
          <button className="btn sm green-o" onClick={() => navigate(`/product/new?customer=${c.id}`)}><Icon name="box" size={14} />제품 견적</button>
          <button className="btn sm green-o" onClick={() => navigate(`/service/new?customer=${c.id}`)}><Icon name="wrench" size={14} />AS 견적</button>
        </>
      }
    >
      <Tabs value={tab} onChange={setTab} tabs={[
        { key: 'info', label: '기본정보' },
        ...Object.entries(CHILD).map(([k, d]) => ({ key: k, label: `${d.label} (${counts[k]})` })),
        { key: 'tickets', label: `AS 이력 (${c.tickets.length})` },
        { key: 'quotes', label: `견적 (${c.quotes.length})` },
      ]} />
      <div style={{ marginTop: 14 }}>
        {tab === 'info' && (
          <dl className="dl">
            <dt>사업자번호</dt><dd>{c.biz_no || '-'}</dd>
            <dt>대표자</dt><dd>{c.ceo || '-'}</dd>
            <dt>업종</dt><dd>{c.industry || '-'}</dd>
            <dt>주소</dt><dd>{c.address || '-'}</dd>
            <dt>전화 / 팩스</dt><dd>{c.phone || '-'} / {c.fax || '-'}</dd>
            <dt>대표 이메일</dt><dd>{c.email || '-'}</dd>
            <dt>메모</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{c.memo || '-'}</dd>
          </dl>
        )}
        {CHILD[tab] && (
          <>
            <div className="row" style={{ marginBottom: 8 }}>
              <button className="btn sm primary" onClick={() => setEdit({ kind: tab, row: null })}><Icon name="plus" size={14} />{CHILD[tab].label} 추가</button>
            </div>
            <table className="tbl">
              <thead><tr>{CHILD[tab].cols.map(([k, l]) => <th key={k}>{l}</th>)}<th style={{ width: 50 }} /></tr></thead>
              <tbody>
                {c[tab].map((r) => (
                  <tr key={r.id}>
                    {CHILD[tab].cols.map(([k]) => (
                      <td key={k} className="small">
                        {k === 'business_type' ? (r[k] === 'SERVICE' ? 'AS 기술지원' : '제품 도입') : k === 'created_at' ? fmtDate(r[k]) : r[k] || ''}
                        {k === 'name' && r.is_primary ? <span className="tag green" style={{ marginLeft: 6 }}>주</span> : null}
                      </td>
                    ))}
                    <td><button className="btn ghost sm" onClick={() => setEdit({ kind: tab, row: r })}><Icon name="edit" size={14} /></button></td>
                  </tr>
                ))}
                {!c[tab].length && <tr><td colSpan={9} className="c muted" style={{ padding: 18 }}>등록된 {CHILD[tab].label}이(가) 없습니다.</td></tr>}
              </tbody>
            </table>
          </>
        )}
        {tab === 'tickets' && (
          <table className="tbl">
            <thead><tr><th>접수번호</th><th>접수일</th><th>장비</th><th>구분</th><th>증상</th><th>상태</th></tr></thead>
            <tbody>
              {c.tickets.map((t) => (
                <tr key={t.id} className="click" onClick={() => navigate(`/service/tickets?id=${t.id}`)}>
                  <td>{t.receipt_no}</td><td className="small">{t.received_at}</td><td className="small">{t.model} {t.serial_no}</td><td className="small">{t.service_type}</td><td className="small">{t.symptom}</td><td>{t.status}</td>
                </tr>
              ))}
              {!c.tickets.length && <tr><td colSpan={6} className="c muted" style={{ padding: 18 }}>AS 이력이 없습니다.</td></tr>}
            </tbody>
          </table>
        )}
        {tab === 'quotes' && (
          <table className="tbl">
            <thead><tr><th>견적번호</th><th>구분</th><th>제목</th><th>버전</th><th>상태</th><th className="num">공급가액</th><th>작성일</th></tr></thead>
            <tbody>
              {c.quotes.map((q) => (
                <tr key={q.id} className="click" onClick={() => navigate(`/quotes/${q.id}`)}>
                  <td>{q.quote_no}</td><td className="small">{q.business_type === 'SERVICE' ? 'AS' : '제품'}</td><td className="small">{q.title}</td><td>{q.latest_label}</td><td><StatusBadge status={q.status} /></td><td className="num">{won(q.supply_amount)}</td><td className="small">{fmtDate(q.created_at)}</td>
                </tr>
              ))}
              {!c.quotes.length && <tr><td colSpan={7} className="c muted" style={{ padding: 18 }}>견적이 없습니다.</td></tr>}
            </tbody>
          </table>
        )}
      </div>
      {edit && <ChildForm kind={edit.kind} row={edit.row} customer={c} onClose={() => setEdit(null)} onSaved={(r) => { setData(r); setEdit(null); onChanged(); }} />}
      {editInfo && <CustomerForm row={c} onClose={() => setEditInfo(false)} onSaved={() => { setEditInfo(false); reload(); onChanged(); }} />}
    </Card>
  );
}

export default function Customers({ query = {} }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(query.id ? Number(query.id) : null);
  const [add, setAdd] = useState(false);
  const { data, loading, error, reload } = useLoad(() => api.get(`/api/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`), [q]);
  useEffect(() => {
    if (query.id) setSel(Number(query.id));
  }, [query.id]);
  useEffect(() => {
    if (!sel && data?.length) setSel(data[0].id);
  }, [data, sel]);
  return (
    <div>
      <div className="page-head">
        <h1>고객사 관리</h1>
        <span className="muted small">제품 도입과 AS 기술지원이 같은 고객사 DB를 사용합니다.</span>
        <div className="right"><button className="btn primary" onClick={() => setAdd(true)} data-testid="customer-add"><Icon name="plus" size={16} />고객사 등록</button></div>
      </div>
      <div className="split">
        <Card bodyClass="p0">
          <div style={{ padding: 10 }}><input className="inp" data-enter="off" placeholder="고객사 검색" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          {error && <ErrorBox error={error} />}
          {loading && !data && <Spinner />}
          {data?.map((c) => (
            <div key={c.id} className={`list-item ${sel === c.id ? 'on' : ''}`} onClick={() => setSel(c.id)}>
              <div className="row" style={{ justifyContent: 'space-between' }}><b>{c.name}</b><span className="small muted">{c.primary_contact || ''}</span></div>
              <div className="small muted">제품 견적 {c.product_quotes} · AS 견적 {c.service_quotes} · 장비 {c.equipment_count} · AS {c.ticket_count}</div>
            </div>
          ))}
          {data && !data.length && <Empty>등록된 고객사가 없습니다.</Empty>}
        </Card>
        {sel ? <Detail key={sel} id={sel} onChanged={reload} /> : <Card><Empty>고객사를 선택하세요.</Empty></Card>}
      </div>
      {add && <CustomerForm onClose={() => setAdd(false)} onSaved={(r) => { setAdd(false); reload(); setSel(r.id); }} />}
    </div>
  );
}
