import { useMemo, useState } from 'react';
import { Icon, Modal, won } from './ui.jsx';
import { PRODUCT_PRICE_CATEGORIES, SERVICE_PRICE_CATEGORIES } from '@shared/constants.js';

export function priceOf(item) {
  if (item.approved_price !== null && item.approved_price !== undefined) return { unitPrice: item.approved_price, priceSource: 'approved', priceVersionId: item.approved_price_id };
  if (item.pending_price !== null && item.pending_price !== undefined) return { unitPrice: item.pending_price, priceSource: 'pending', priceVersionId: item.pending_price_id };
  return { unitPrice: 0, priceSource: 'missing', priceVersionId: null };
}

export function PriceTag({ source }) {
  if (source === 'pending') return <span className="tag amber" title="승인되지 않은 표준가격">미승인</span>;
  if (source === 'missing') return <span className="tag red" title="표준가격 미등록">미등록</span>;
  return null;
}

/** 표준가격 품목 선택 */
export default function ItemPicker({ items, title, onPick, onClose, categories, extra }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const labels = { ...PRODUCT_PRICE_CATEGORIES, ...SERVICE_PRICE_CATEGORIES };
  const list = useMemo(
    () =>
      items.filter(
        (i) => (!categories || categories.includes(i.category)) && (!cat || i.category === cat) && (!q || `${i.name} ${i.code} ${i.description || ''} ${i.group_name || ''} ${i.product_names || ''}`.toLowerCase().includes(q.toLowerCase())),
      ),
    [items, q, cat, categories],
  );
  const cats = [...new Set(items.filter((i) => !categories || categories.includes(i.category)).map((i) => i.category))];
  return (
    <Modal title={title} onClose={onClose} size="lg">
      <div className="filters">
        <input className="inp" style={{ width: 260 }} placeholder="품목명·코드 검색" autoFocus value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="inp" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">전체 분류</option>
          {cats.map((c) => (
            <option key={c} value={c}>{labels[c] || c}</option>
          ))}
        </select>
        {extra}
      </div>
      <div className="tbl-wrap" style={{ maxHeight: '55vh' }}>
        <table className="tbl">
          <thead>
            <tr>
              <th>분류</th><th>코드</th><th>품목명</th><th>규격 / 단위</th><th>관련 제품/장비</th><th className="num">표준가격</th><th className="c">상태</th><th />
            </tr>
          </thead>
          <tbody>
            {list.map((i) => {
              const p = priceOf(i);
              return (
                <tr key={i.id} className="click" onClick={() => onPick(i)}>
                  <td>{labels[i.category] || i.category}{i.group_name && <div className="muted small">{i.group_name}</div>}</td>
                  <td className="muted small">{i.code}</td>
                  <td><b>{i.name}</b>{i.description ? <div className="muted small">{i.description}</div> : null}</td>
                  <td className="small">{[i.specification, i.spec].filter(Boolean).join(' / ')}</td>
                  <td className="small">{i.domain === 'PRODUCT' && i.category !== 'product' ? i.product_names || '공통' : i.equipment_model || i.region || ''}</td>
                  <td className="num">{p.priceSource === 'missing' ? '-' : won(p.unitPrice)}</td>
                  <td className="c">{p.priceSource === 'approved' ? <span className="tag green">승인</span> : <PriceTag source={p.priceSource} />}</td>
                  <td><button className="btn sm green-o"><Icon name="plus" size={14} />추가</button></td>
                </tr>
              );
            })}
            {!list.length && (
              <tr><td colSpan={8} className="muted c" style={{ padding: 24 }}>조건에 맞는 품목이 없습니다. 제품 관리·옵션·부속품 관리·표준가격 관리에서 등록하세요.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="hint" style={{ marginTop: 10 }}>승인된 표준가격이 자동 입력됩니다. 미승인/미등록 단가는 표시되며 발행 시 확인이 필요합니다.</div>
    </Modal>
  );
}
