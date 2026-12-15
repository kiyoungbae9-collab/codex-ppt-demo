import { useRef, useState } from 'react';
import { api, fileUrl } from '../api.js';
import { useApp } from '../App.jsx';
import { Card, Empty, ErrorBox, fileSize, Icon, Spinner, useLoad, useToast, won } from '../components/ui.jsx';
import { PriceTag, priceOf } from '../components/ItemPicker.jsx';
import { ItemForm, PriceDetail } from './Prices.jsx';
import { DocEditModal } from '../components/DocActions.jsx';
import { DOC_TYPES, PRODUCT_PRICE_CATEGORIES } from '@shared/constants.js';

const specRows = (item) => {
  try {
    const a = JSON.parse(item.spec_details || '[]');
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
};

function ItemDocs({ item, onChanged, canManage }) {
  const toast = useToast();
  const ref = useRef(null);
  const [type, setType] = useState('brochure');
  const [edit, setEdit] = useState(null);
  const docs = useLoad(() => api.get(`/api/documents?itemId=${item.id}`), [item.id]);
  const upload = async (file) => {
    if (!file) return;
    try {
      await api.upload('/api/documents', { docType: type, domain: 'PRODUCT', itemId: item.id }, file);
      toast('업로드했습니다. 이 제품을 견적에 넣으면 자동으로 첨부됩니다.', 'ok');
      docs.reload();
      onChanged?.();
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      ref.current.value = '';
    }
  };
  return (
    <div>
      <div className="attach-list">
        {(docs.data || []).map((d) => (
          <div className="a" key={d.id}>
            <Icon name="pdf" className="pdf-ico" />
            <a className="nm" href={fileUrl(d.file_id)} target="_blank" rel="noreferrer">{d.original_name}</a>
            <span className="muted small">{DOC_TYPES[d.doc_type]?.label} · {fileSize(d.size)}</span>
            {canManage && (
              <button className="btn ghost sm" title="수정·삭제" onClick={() => setEdit(d)} data-testid="doc-edit">
                <Icon name="edit" size={14} />수정
              </button>
            )}
          </div>
        ))}
        {docs.data && !docs.data.length && <div className="muted small" style={{ padding: 6 }}>연결된 브로셔·기술사양서가 없습니다.</div>}
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <select className="inp" style={{ width: 140 }} value={type} onChange={(e) => setType(e.target.value)}>
          <option value="brochure">제품 브로셔</option>
          <option value="spec">기술사양서</option>
          <option value="other">기타 자료</option>
        </select>
        <input ref={ref} type="file" hidden onChange={(e) => upload(e.target.files?.[0])} />
        <button className="btn sm" onClick={() => ref.current.click()}><Icon name="clip" size={14} />파일 업로드</button>
      </div>
      {edit && <DocEditModal doc={edit} types={['brochure', 'spec', 'other']} onClose={() => setEdit(null)} onDone={() => { docs.reload(); onChanged?.(); }} />}
    </div>
  );
}

/** 제품 관리 — 제품 본체의 규격·표준견적가·기본 특이사항, 자료 연결. 옵션·부속품은 '옵션·부속품 관리' */
export default function Catalog() {
  const { user } = useApp();
  const canManage = ['manager', 'admin'].includes(user.role);
  const items = useLoad(() => api.get('/api/items?domain=PRODUCT&includeInactive=1'), []);
  const [sel, setSel] = useState(null);
  const [edit, setEdit] = useState(null);
  const [price, setPrice] = useState(null);
  if (items.error) return <ErrorBox error={items.error} />;
  if (!items.data) return <Spinner />;
  const all = items.data;
  const products = all.filter((i) => i.category === 'product');
  const current = all.find((i) => i.id === (sel ?? products[0]?.id));
  const order = ['option', 'part', 'install', 'freight'];
  const children = current
    ? all.filter((i) => i.category !== 'product' && i.active && i.product_ids.includes(current.id)).sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || (a.group_name || '').localeCompare(b.group_name || '', 'ko') || a.sort - b.sort)
    : [];
  const commonCount = all.filter((i) => i.category !== 'product' && i.active && !i.product_ids.length).length;
  const row = (i) => {
    const p = priceOf(i);
    return (
      <tr key={i.id}>
        <td className="small">{PRODUCT_PRICE_CATEGORIES[i.category]}{i.group_name && <div className="muted">{i.group_name}</div>}</td>
        <td><b>{i.name}</b> <span className="muted small">{i.code}</span>{i.specification && <div className="muted small">{i.specification}</div>}</td>
        <td className="small">{i.spec}</td>
        <td className="num">{p.priceSource === 'missing' ? '-' : won(p.unitPrice)} <PriceTag source={p.priceSource} /></td>
      </tr>
    );
  };
  return (
    <div>
      <div className="page-head">
        <h1>제품 관리</h1>
        <span className="muted small">제품의 규격·표준견적가·기본 납기·기본 특이사항, 브로셔·기술사양서를 관리합니다. 옵션·부속품은 '옵션·부속품 관리'에서 등록합니다.</span>
        <div className="right">{canManage && <button className="btn primary" onClick={() => setEdit({ category: 'product' })}><Icon name="plus" size={16} />제품 등록</button>}</div>
      </div>
      <div className="split">
        <Card title="제품" bodyClass="p0">
          {products.map((p) => (
            <div key={p.id} className={`list-item ${current?.id === p.id ? 'on' : ''}`} onClick={() => setSel(p.id)}>
              <div className="row" style={{ justifyContent: 'space-between' }}><b>{p.name}</b><PriceTag source={priceOf(p).priceSource} /></div>
              <div className="small muted">{p.description}</div>
            </div>
          ))}
          {!products.length && <Empty>등록된 제품이 없습니다.</Empty>}
        </Card>
        {current ? (
          <div className="stack">
            <Card title={current.name} right={<div className="row"><button className="btn sm" onClick={() => setPrice(current.id)}><Icon name="tag" size={14} />가격 이력</button>{canManage && <button className="btn sm" onClick={() => setEdit(current)}><Icon name="edit" size={14} />수정</button>}</div>}>
              <div className="grid2">
                <dl className="dl">
                  <dt>품목코드</dt><dd>{current.code}</dd>
                  <dt>규격</dt><dd>{current.specification || <span className="tag red">미입력</span>}</dd>
                  <dt>단위</dt><dd>{current.spec || '-'}</dd>
                  <dt>설명</dt><dd>{current.description || '-'}</dd>
                  <dt>표준견적가</dt><dd>{current.approved_price != null ? `${won(current.approved_price)}원` : <span className="tag red">미등록</span>} {current.pending_price != null && <span className="tag amber">승인 대기 {won(current.pending_price)}원</span>}</dd>
                  <dt>기본 납기</dt><dd>{current.lead_time || '-'}</dd>
                  <dt>무상 보증</dt><dd>{current.warranty_months != null ? `${current.warranty_months}개월` : '-'}</dd>
                  <dt>웹 링크</dt><dd>{current.web_url ? <a href={current.web_url} target="_blank" rel="noreferrer">{current.web_url}</a> : '-'}</dd>
                </dl>
                <div>
                  <h4 style={{ marginBottom: 6 }}>상세 사양</h4>
                  {specRows(current).length ? (
                    <table className="spec-tbl" data-testid="spec-table" style={{ marginBottom: 12 }}>
                      <tbody>{specRows(current).map((r, i) => <tr key={i}><th>{r.label}</th><td>{r.value}</td></tr>)}</tbody>
                    </table>
                  ) : <div className="muted small" style={{ marginBottom: 12 }}>없음</div>}
                  <h4 style={{ marginBottom: 6 }}>기본 특이사항 (견적에 자동 반영)</h4>
                  {(current.default_notes || '').split('\n').filter(Boolean).map((n, i) => <div className="auto-note" key={i} style={{ marginBottom: 4 }}>{i + 1}. {n}</div>)}
                  {!current.default_notes && <div className="muted small">없음</div>}
                </div>
              </div>
            </Card>
            <Card title="연결된 옵션·부속품" right={<a className="btn sm" href={`#/product/options?product=${current.id}`} data-testid="go-options"><Icon name="layers" size={14} />옵션·부속품 관리</a>}>
              <table className="tbl" data-testid="linked-options">
                <thead><tr><th style={{ width: 110 }}>분류</th><th>품목 / 규격</th><th style={{ width: 70 }}>단위</th><th className="num" style={{ width: 160 }}>단가</th></tr></thead>
                <tbody>
                  {children.map(row)}
                  {!children.length && <tr><td colSpan={4} className="c muted" style={{ padding: 16 }}>이 제품에만 연결된 옵션·부속품이 없습니다.</td></tr>}
                </tbody>
              </table>
              <div className="muted small" style={{ marginTop: 8 }}>모든 제품 공통 품목 {commonCount}개(운송비 등)도 견적에서 함께 보입니다. 등록·연결은 '옵션·부속품 관리'에서 합니다.</div>
            </Card>
            <Card title="브로셔 · 기술사양서"><ItemDocs item={current} canManage={canManage} /></Card>
          </div>
        ) : <Card><Empty>제품을 선택하세요.</Empty></Card>}
      </div>
      {edit && <ItemForm domain="PRODUCT" row={edit.id ? edit : null} initial={edit.id ? undefined : edit} items={all} categories={['product']} onClose={() => setEdit(null)} onSaved={(r) => { setEdit(null); items.reload(); if (r.category === 'product') setSel(r.id); }} />}
      {price && <PriceDetail itemId={price} onClose={() => setPrice(null)} onChanged={items.reload} />}
    </div>
  );
}
