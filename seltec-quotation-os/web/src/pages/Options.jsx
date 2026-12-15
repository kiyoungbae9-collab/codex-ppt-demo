import { useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { Card, ErrorBox, Icon, Modal, Spinner, useLoad, won } from '../components/ui.jsx';
import { PriceTag, priceOf } from '../components/ItemPicker.jsx';
import { ItemForm, PriceDetail } from './Prices.jsx';
import { PRODUCT_PRICE_CATEGORIES } from '@shared/constants.js';

// 이 화면에서 다루는 분류 (제품 본체는 '제품 관리')
export const OPTION_CATEGORIES = ['option', 'part', 'install', 'freight'];
const SPEC_REQUIRED = ['option', 'part'];

const specRows = (item) => {
  try {
    const a = JSON.parse(item.spec_details || '[]');
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
};

function Products({ item }) {
  if (!item.product_ids?.length) return <span className="tag green">모든 제품 공통</span>;
  return (
    <span className="row" style={{ flexWrap: 'wrap', gap: 4 }}>
      {item.product_names.split(', ').map((n) => <span key={n} className="tag gray">{n}</span>)}
    </span>
  );
}

function Price({ item }) {
  const p = priceOf(item);
  return p.priceSource === 'missing' ? <span className="tag red">미등록</span> : <>{won(p.unitPrice)}원 <PriceTag source={p.priceSource} /></>;
}

/** 품목 상세 (규격·적용 제품·상세 사양·기본 특이사항) */
function OptionDetail({ item, canManage, onEdit, onPrice, onClose }) {
  const specs = specRows(item);
  return (
    <Modal
      title={item.name}
      size="lg"
      onClose={onClose}
      footer={<>
        <button className="btn" onClick={onPrice}><Icon name="tag" size={14} />{canManage ? '가격 등록·이력' : '가격 이력'}</button>
        {canManage && <button className="btn primary" onClick={onEdit}><Icon name="edit" size={14} />수정</button>}
      </>}
    >
      <div className="grid2" data-testid="option-detail">
        <dl className="dl">
          <dt>분류</dt><dd>{PRODUCT_PRICE_CATEGORIES[item.category]}{item.group_name ? ` · ${item.group_name}` : ''}{!item.active && <span className="tag gray" style={{ marginLeft: 6 }}>미사용</span>}</dd>
          <dt>품목코드</dt><dd>{item.code}</dd>
          <dt>규격</dt><dd>{item.specification || (SPEC_REQUIRED.includes(item.category) ? <span className="tag red">미입력</span> : '-')}</dd>
          <dt>단위</dt><dd>{item.spec || '-'}</dd>
          <dt>표준견적가</dt><dd><Price item={item} /></dd>
          <dt>적용 제품</dt><dd><Products item={item} /></dd>
          <dt>설명</dt><dd>{item.description || '-'}</dd>
          <dt>웹 링크</dt><dd>{item.web_url ? <a href={item.web_url} target="_blank" rel="noreferrer">{item.web_url}</a> : '-'}</dd>
        </dl>
        <div>
          <h4 style={{ marginBottom: 6 }}>상세 사양</h4>
          {specs.length ? (
            <table className="spec-tbl" style={{ marginBottom: 12 }}>
              <tbody>{specs.map((r, i) => <tr key={i}><th>{r.label}</th><td>{r.value}</td></tr>)}</tbody>
            </table>
          ) : <div className="muted small" style={{ marginBottom: 12 }}>없음</div>}
          <h4 style={{ marginBottom: 6 }}>기본 특이사항 (견적에 자동 반영)</h4>
          {(item.default_notes || '').split('\n').filter(Boolean).map((n, i) => <div className="auto-note" key={i} style={{ marginBottom: 4 }}>{i + 1}. {n}</div>)}
          {!item.default_notes && <div className="muted small">없음</div>}
        </div>
      </div>
    </Modal>
  );
}

/** 옵션·부속품 관리 — 기본 제품을 업체 상황에 맞게 쓰기 위한 옵션·부속품·설치시운전·운송비 */
export default function Options({ query = {} }) {
  const { user } = useApp();
  const canManage = ['manager', 'admin'].includes(user.role);
  const items = useLoad(() => api.get('/api/items?domain=PRODUCT&includeInactive=1'), []);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [group, setGroup] = useState('');
  const [prod, setProd] = useState(query.product ? String(query.product) : '');
  const [showInactive, setShowInactive] = useState(false);
  const [view, setView] = useState(null);
  const [edit, setEdit] = useState(null);
  const [price, setPrice] = useState(null);
  if (items.error) return <ErrorBox error={items.error} />;
  if (!items.data) return <Spinner />;

  const all = items.data;
  const products = all.filter((i) => i.category === 'product');
  const opts = all
    .filter((i) => OPTION_CATEGORIES.includes(i.category))
    .sort((a, b) => OPTION_CATEGORIES.indexOf(a.category) - OPTION_CATEGORIES.indexOf(b.category) || (a.group_name || '').localeCompare(b.group_name || '', 'ko') || a.sort - b.sort || a.name.localeCompare(b.name, 'ko'));
  const groups = [...new Set(opts.map((i) => i.group_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  const list = opts.filter(
    (i) =>
      (showInactive || i.active) &&
      (!cat || i.category === cat) &&
      (!group || (group === '-' ? !i.group_name : i.group_name === group)) &&
      (!prod || (prod === 'common' ? !i.product_ids.length : i.product_ids.includes(Number(prod)))) &&
      (!q || `${i.name} ${i.code} ${i.specification || ''} ${i.group_name || ''} ${i.description || ''} ${i.product_names}`.toLowerCase().includes(q.toLowerCase())),
  );
  const viewing = view && all.find((i) => i.id === view);
  const actions = (i) => (
    <div className="row" onClick={(e) => e.stopPropagation()}>
      <button className="btn ghost sm" onClick={() => setPrice(i.id)} title="가격"><Icon name="tag" size={14} /></button>
      {canManage && <button className="btn ghost sm" onClick={() => setEdit(i)} title="수정"><Icon name="edit" size={14} /></button>}
    </div>
  );

  return (
    <div>
      <div className="page-head">
        <h1>옵션·부속품 관리</h1>
        <span className="muted small">기본 제품을 업체 상황에 맞게 쓰기 위한 옵션·부속품·설치시운전·운송비를 등록하고, 쓸 수 있는 제품에 연결합니다. 견적에서 그 제품을 넣으면 연결된 품목이 먼저 보입니다.</span>
        <div className="right">{canManage && <button className="btn primary" onClick={() => setEdit({ category: 'option', product_ids: prod && prod !== 'common' ? [Number(prod)] : [] })} data-testid="option-new"><Icon name="plus" size={16} />품목 등록</button>}</div>
      </div>
      <Card>
        <div className="filters">
          <input className="inp" style={{ width: 220 }} placeholder="품목명·코드·규격 검색" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="inp" value={cat} onChange={(e) => setCat(e.target.value)} data-testid="filter-category">
            <option value="">전체 분류</option>
            {OPTION_CATEGORIES.map((k) => <option key={k} value={k}>{PRODUCT_PRICE_CATEGORIES[k]}</option>)}
          </select>
          <select className="inp" value={group} onChange={(e) => setGroup(e.target.value)} data-testid="filter-group">
            <option value="">전체 세부 분류</option>
            {groups.map((g) => <option key={g} value={g}>{g}</option>)}
            <option value="-">(세부 분류 없음)</option>
          </select>
          <select className="inp" value={prod} onChange={(e) => setProd(e.target.value)} data-testid="filter-product">
            <option value="">전체 제품</option>
            <option value="common">모든 제품 공통</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name} 연결</option>)}
          </select>
          <label className="chk small"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> 미사용 포함</label>
          <span className="muted small" style={{ marginLeft: 'auto' }}>{list.length}개 품목 · 가격 미등록 {list.filter((i) => priceOf(i).priceSource === 'missing').length}개</span>
        </div>

        {/* 핸드폰: 한 건씩 카드 */}
        <div className="m-list">
          {list.map((i) => (
            <div key={i.id} className="m-card" onClick={() => setView(i.id)}>
              <div className="row">
                <b className="grow" style={{ overflowWrap: 'anywhere' }}>{i.name}</b>
                <span className="small muted">{PRODUCT_PRICE_CATEGORIES[i.category]}{i.group_name ? ` · ${i.group_name}` : ''}</span>
              </div>
              <div className="small muted" style={{ marginTop: 2 }}>{[i.specification, i.spec].filter(Boolean).join(' / ')}</div>
              <div className="row" style={{ marginTop: 6, flexWrap: 'wrap' }}>
                <Products item={i} />
                <b className="mono" style={{ marginLeft: 'auto' }}><Price item={i} /></b>
              </div>
            </div>
          ))}
          {!list.length && <div className="empty">조건에 맞는 품목이 없습니다.</div>}
        </div>

        <div className="tbl-wrap d-only">
          <table className="tbl" data-testid="option-table">
            <thead>
              <tr><th style={{ width: 120 }}>분류</th><th>품목 / 규격</th><th style={{ width: 70 }}>단위</th><th>적용 제품</th><th className="num" style={{ width: 170 }}>표준견적가</th><th style={{ width: 80 }} /></tr>
            </thead>
            <tbody>
              {list.map((i) => (
                <tr key={i.id} className={`click ${i.active ? '' : 'muted'}`} onClick={() => setView(i.id)}>
                  <td className="small">{PRODUCT_PRICE_CATEGORIES[i.category]}{i.group_name && <div className="muted">{i.group_name}</div>}</td>
                  <td>
                    <b>{i.name}</b> <span className="muted small">{i.code}</span>
                    {!i.active && <span className="tag gray" style={{ marginLeft: 6 }}>미사용</span>}
                    <div className="muted small">{i.specification || (SPEC_REQUIRED.includes(i.category) ? <span className="tag red">규격 미입력</span> : '')}</div>
                  </td>
                  <td className="small">{i.spec}</td>
                  <td className="small"><Products item={i} /></td>
                  <td className="num"><Price item={i} /></td>
                  <td>{actions(i)}</td>
                </tr>
              ))}
              {!list.length && <tr><td colSpan={6} className="c muted" style={{ padding: 24 }}>조건에 맞는 품목이 없습니다.{canManage && ' [품목 등록]으로 추가하세요.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>

      {viewing && (
        <OptionDetail
          item={viewing}
          canManage={canManage}
          onClose={() => setView(null)}
          onEdit={() => { setEdit(viewing); setView(null); }}
          onPrice={() => { setPrice(viewing.id); setView(null); }}
        />
      )}
      {edit && (
        <ItemForm
          domain="PRODUCT"
          row={edit.id ? edit : null}
          initial={edit.id ? undefined : edit}
          items={all}
          categories={OPTION_CATEGORIES}
          onClose={() => setEdit(null)}
          onSaved={(r) => { setEdit(null); items.reload(); setView(r.id); }}
        />
      )}
      {price && <PriceDetail itemId={price} onClose={() => setPrice(null)} onChanged={items.reload} />}
    </div>
  );
}
