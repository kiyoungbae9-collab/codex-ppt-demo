import { useRef, useState } from 'react';
import { api, fileUrl, qs } from '../api.js';
import { navigate } from '../router.js';
import { Card, ErrorBox, fileSize, fmtDate, Icon, Spinner, Tabs, useLoad, useToast } from '../components/ui.jsx';
import { DOC_TYPES } from '@shared/constants.js';
import { useApp } from '../App.jsx';
import { DocEditModal } from '../components/DocActions.jsx';

const TYPES = {
  PRODUCT: ['brochure', 'spec', 'company', 'other'],
  SERVICE: ['site_photo', 'inspection_report', 'part_doc', 'work_scope', 'company', 'other'],
};

export default function Documents({ domain }) {
  const toast = useToast();
  const { user } = useApp();
  const canManage = ['manager', 'admin'].includes(user.role);
  const ref = useRef(null);
  const [tab, setTab] = useState('lib');
  const [f, setF] = useState({ docType: '', q: '' });
  const [up, setUp] = useState({ docType: TYPES[domain][0], itemId: '' });
  const [edit, setEdit] = useState(null);
  const docs = useLoad(() => api.get(`/api/documents${qs({ domain, docType: f.docType, q: f.q, library: tab === 'lib' ? 1 : '' })}`), [domain, f.docType, f.q, tab]);
  const items = useLoad(() => api.get(`/api/items?domain=${domain}`), [domain]);
  const rows = (docs.data || []).filter((d) => (tab === 'lib' ? !d.quote_id : d.quote_id));
  const upload = async (file) => {
    if (!file) return;
    try {
      await api.upload('/api/documents', { docType: up.docType, domain: DOC_TYPES[up.docType].domain === 'COMMON' ? 'COMMON' : domain, itemId: up.itemId || undefined }, file);
      toast('업로드했습니다.', 'ok');
      docs.reload();
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      ref.current.value = '';
    }
  };
  return (
    <div>
      <div className="page-head">
        <h1>{domain === 'SERVICE' ? '현장·기술자료' : '브로셔/기술자료'}</h1>
        <span className="muted small">견적 이메일에 첨부할 자료를 보관합니다. 파일은 data/files 폴더에 원본 그대로 저장되며 덮어쓰지 않습니다. 잘못 올린 자료는 승인권자·관리자가 [수정]에서 파일을 바꾸거나 삭제합니다.</span>
      </div>
      <Card>
        <Tabs value={tab} onChange={setTab} tabs={[{ key: 'lib', label: '자료실' }, { key: 'quote', label: domain === 'SERVICE' ? '견적별 현장자료' : '견적별 전용 자료' }]} />
        <div className="filters" style={{ marginTop: 12 }}>
          <input className="inp" style={{ width: 220 }} placeholder="자료명 검색" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
          <select className="inp" value={f.docType} onChange={(e) => setF({ ...f, docType: e.target.value })}>
            <option value="">전체 종류</option>
            {TYPES[domain].map((t) => <option key={t} value={t}>{DOC_TYPES[t].label}</option>)}
          </select>
          {tab === 'lib' && (
            <div className="row" style={{ marginLeft: 'auto' }}>
              <select className="inp" value={up.docType} onChange={(e) => setUp({ ...up, docType: e.target.value })}>
                {TYPES[domain].map((t) => <option key={t} value={t}>{DOC_TYPES[t].label}</option>)}
              </select>
              <select className="inp" value={up.itemId} onChange={(e) => setUp({ ...up, itemId: e.target.value })}>
                <option value="">관련 품목 없음</option>
                {(items.data || []).filter((i) => domain === 'SERVICE' || i.category === 'product').map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
              <input ref={ref} type="file" hidden onChange={(e) => upload(e.target.files?.[0])} />
              <button className="btn primary" onClick={() => ref.current.click()} data-testid="doc-upload"><Icon name="clip" size={15} />파일 업로드</button>
            </div>
          )}
        </div>
        {docs.error && <ErrorBox error={docs.error} />}
        {docs.loading && !docs.data ? <Spinner /> : (
          <table className="tbl">
            <thead><tr><th>자료명</th><th>종류</th><th>{tab === 'lib' ? '관련 품목' : '견적번호'}</th><th className="num">크기</th><th>등록</th><th style={{ width: 90 }} /></tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <td><Icon name="pdf" className="pdf-ico" size={16} /> <a href={fileUrl(d.file_id)} target="_blank" rel="noreferrer">{d.original_name}</a></td>
                  <td className="small">{DOC_TYPES[d.doc_type]?.label}</td>
                  <td className="small">{tab === 'lib' ? d.item_name || '' : <a className="click" onClick={() => navigate(`/quotes/${d.quote_id}`)}>{d.quote_no}</a>}</td>
                  <td className="num small">{fileSize(d.size)}</td>
                  <td className="small">{d.created_by_name} · {fmtDate(d.uploaded_at)}</td>
                  <td>
                    <div className="row">
                      <a className="btn ghost sm" href={fileUrl(d.file_id, true)} title="다운로드"><Icon name="download" size={14} /></a>
                      {canManage && <button className="btn ghost sm" title="수정·삭제" onClick={() => setEdit(d)} data-testid="doc-edit"><Icon name="edit" size={14} /></button>}
                    </div>
                  </td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={6} className="c muted" style={{ padding: 24 }}>자료가 없습니다.</td></tr>}
            </tbody>
          </table>
        )}
      </Card>
      {edit && <DocEditModal doc={edit} types={TYPES[domain]} onClose={() => setEdit(null)} onDone={docs.reload} />}
    </div>
  );
}
