import { useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { Card, ErrorBox, fmtDate, fmtDateTime, Icon, Modal, MoneyInput, Spinner, useLoad, useToast, won } from '../components/ui.jsx';
import { PRICE_STATUS, PRODUCT_PRICE_CATEGORIES, SERVICE_PRICE_CATEGORIES } from '@shared/constants.js';
import { todayIso } from '@shared/calc.js';

export const REGIONS = ['서울', '경기', '인천', '충청', '강원', '경상', '전라', '제주'];
const PSTATUS_TONE = { pending: 'amber', approved: 'green', rejected: 'red', superseded: 'gray' };

// 제품 도입 품목에서 규격이 꼭 필요한 분류 (설치시운전·운송비는 선택)
const SPEC_REQUIRED = ['product', 'option', 'part'];
const parseSpecs = (v) => {
  try {
    const a = JSON.parse(v || '[]');
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
};

/** 상세 사양 표 편집: 항목 | 값 */
function SpecRows({ rows, onChange }) {
  const set = (i, k, val) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: val } : r)));
  return (
    <div className="spec-rows" data-testid="spec-rows">
      {rows.map((r, i) => (
        <div className="spec-row" key={i}>
          <input className="inp" value={r.label} onChange={(e) => set(i, 'label', e.target.value)} placeholder="항목 (예: 전원)" />
          <input className="inp" value={r.value} onChange={(e) => set(i, 'value', e.target.value)} placeholder="값 (예: AC 220V 단상)" />
          <button type="button" className="btn ghost sm" onClick={() => onChange(rows.filter((_, j) => j !== i))} title="이 줄 삭제"><Icon name="x" size={14} /></button>
        </div>
      ))}
      <button type="button" className="btn sm" onClick={() => onChange([...rows, { label: '', value: '' }])}><Icon name="plus" size={14} />사양 추가</button>
    </div>
  );
}

/** 적용 제품 체크 목록. 아무것도 고르지 않으면 모든 제품 공통 */
function ProductChecks({ products, value, onChange }) {
  const set = new Set(value || []);
  const toggle = (id) => onChange(set.has(id) ? [...set].filter((x) => x !== id) : [...set, id]);
  return (
    <div>
      <div className="check-list" data-testid="item-products" data-enter-group>
        {products.map((p) => (
          <label key={p.id} className="row"><input type="checkbox" checked={set.has(p.id)} onChange={() => toggle(p.id)} /> {p.name}{!p.active && <span className="muted small">(미사용)</span>}</label>
        ))}
        {!products.length && <span className="muted small">등록된 제품이 없습니다.</span>}
      </div>
      <div className="muted small" style={{ marginTop: 4 }}>{set.size ? `${set.size}개 제품에서 쓸 수 있습니다.` : '체크하지 않으면 모든 제품 공통입니다.'}</div>
    </div>
  );
}

/** 품목 등록/수정 (제품·AS 공통). initial: 새 품목의 미리 채울 값(분류·적용 제품 등), categories: 고를 수 있는 분류 */
export function ItemForm({ domain, row, initial, items, categories, onClose, onSaved }) {
  const toast = useToast();
  const product = domain === 'PRODUCT';
  const allCats = product ? PRODUCT_PRICE_CATEGORIES : SERVICE_PRICE_CATEGORIES;
  const cats = Object.fromEntries(Object.entries(allCats).filter(([k]) => !categories || categories.includes(k) || k === row?.category));
  const [f, setF] = useState(() =>
    row
      ? { ...row, price: row.approved_price ?? '', specRows: parseSpecs(row.spec_details), product_ids: row.product_ids || [] }
      : { domain, category: Object.keys(cats)[0], spec: product ? 'SET' : '', sort: 100, active: 1, price: '', specRows: [], product_ids: [], ...initial },
  );
  const on = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const isProduct = product && f.category === 'product';
  const linkable = product && !isProduct;
  const needSpec = product && SPEC_REQUIRED.includes(f.category);
  const hasSpecTable = needSpec;
  const groups = [...new Set((items || []).map((i) => i.group_name).filter(Boolean))].sort();
  const priceChanged = row?.approved_price != null && f.price !== '' && Number(f.price) !== row.approved_price;
  // '견적 작성에 사용'을 끈 채 새로 등록하거나, 쓰던 품목을 끄려고 하면 한 번 확인한다
  const [askInactive, setAskInactive] = useState(false);
  const turningOff = f.active === 0 && (!row || row.active !== 0);
  const save = async (confirmed = false, over = {}) => {
    const miss = [];
    if (!String(f.name || '').trim()) miss.push('품목명');
    if (needSpec && !String(f.specification || '').trim()) miss.push('규격');
    if (product && !String(f.spec || '').trim()) miss.push('단위');
    if (product && (f.price === '' || f.price === null || f.price === undefined)) miss.push('표준견적가');
    if (miss.length) return toast(`${miss.join(', ')}을(를) 입력하세요.`, 'err');
    if (turningOff && !confirmed && over.active === undefined) return setAskInactive(true);
    try {
      const { specRows, ...rest } = f;
      const body = {
        ...rest,
        ...over,
        product_ids: linkable ? f.product_ids || [] : [],
        group_name: linkable ? f.group_name || '' : null,
        spec_details: hasSpecTable ? specRows : [],
        lead_time: isProduct ? f.lead_time || '' : null,
        warranty_months: isProduct ? f.warranty_months ?? '' : null,
      };
      const r = row ? await api.put(`/api/items/${row.id}`, body) : await api.post('/api/items', body);
      toast(f.price !== '' && (!row || priceChanged || row.approved_price == null) ? '저장했습니다. 입력한 가격이 공식 단가로 적용되었습니다.' : '저장했습니다.', 'ok');
      onSaved(r);
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  const products = (items || []).filter((i) => i.category === 'product' && i.id !== row?.id);
  if (askInactive) {
    return (
      <Modal
        title="'견적 작성에 사용'이 꺼져 있습니다"
        onClose={() => setAskInactive(false)}
        footer={
          <>
            <button className="btn" onClick={() => setAskInactive(false)}>돌아가기</button>
            <button className="btn" onClick={() => { setAskInactive(false); save(true); }} data-testid="save-inactive">미사용으로 저장</button>
            <button className="btn primary" onClick={() => { setAskInactive(false); setF({ ...f, active: 1 }); save(true, { active: 1 }); }} data-testid="save-active">사용으로 저장</button>
          </>
        }
      >
        <p style={{ marginTop: 0 }}>
          <b>{f.name}</b>을(를) 미사용으로 저장하면 견적서를 작성할 때 {isProduct ? '[제품 추가]' : '[옵션/부품 추가]'} 목록에 나오지 않습니다.
        </p>
        <p className="muted small" style={{ marginBottom: 0 }}>단종 등으로 더 이상 견적에 쓰지 않을 때만 미사용으로 저장하세요. 다시 쓰려면 [수정]에서 '견적 작성에 사용'을 체크하면 됩니다.</p>
      </Modal>
    );
  }
  return (
    <Modal title={row ? '품목 수정' : '품목 등록'} size="lg" onClose={onClose} footer={<><button className="btn" onClick={onClose}>취소</button><button className="btn primary" onClick={() => save()} data-testid="item-save">저장</button></>}>
      <div className="grid2">
        <div className="form wide">
          <label className="req">분류</label>
          <select className="inp" value={f.category} onChange={on('category')}>{Object.entries(cats).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <label>품목코드</label>
          <input className="inp" value={f.code || ''} onChange={on('code')} placeholder="비우면 자동 생성" disabled={Boolean(row)} />
          <label className="req">품목명</label>
          <input className="inp" value={f.name || ''} onChange={on('name')} data-testid="item-name" />
          {product && (
            <>
              <label className={needSpec ? 'req' : ''}>규격</label>
              <input className="inp" value={f.specification || ''} onChange={on('specification')} placeholder="예: 220V · 1HP · 처리량 500L/h" data-testid="item-specification" />
            </>
          )}
          <label className={product ? 'req' : ''}>단위</label>
          <input className="inp" value={f.spec || ''} onChange={on('spec')} placeholder={product ? 'SET, EA, 식 (견적서 규격 칸에 표시)' : '시간, 일, 회, EA'} data-testid="item-unit" />
          <label className={product ? 'req' : ''}>{product ? '표준견적가' : '표준가격'}</label>
          <div>
            <div className="row">
              <div style={{ width: 180 }}><MoneyInput value={f.price} onChange={(v) => setF({ ...f, price: v })} placeholder="0" data-testid="item-price" /></div>
              <span className="muted small">원 (부가세 별도)</span>
            </div>
            {row?.pending_price != null && <div className="small" style={{ marginTop: 4 }}><span className="tag amber">승인 대기 {won(row.pending_price)}원</span></div>}
            {priceChanged && <div className="muted small" style={{ marginTop: 4 }}>저장하면 새 공식 단가로 바뀝니다. 이전 단가는 가격 이력에 남습니다.</div>}
          </div>
          {linkable && (
            <>
              <label>세부 분류</label>
              <div>
                <input className="inp" list="item-groups" value={f.group_name || ''} onChange={on('group_name')} placeholder="예: 밸브, 센서, 자동화 (새로 입력하면 새 분류)" data-testid="item-group" />
                <datalist id="item-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
              </div>
              <label>적용 제품</label>
              <ProductChecks products={products} value={f.product_ids} onChange={(v) => setF({ ...f, product_ids: v })} />
            </>
          )}
          {isProduct && (
            <>
              <label>기본 납기</label>
              <input className="inp" value={f.lead_time || ''} onChange={on('lead_time')} placeholder="예: 발주 후 60일 이내 (견적 납기 칸에 자동 입력)" data-testid="item-lead-time" />
              <label>무상 보증기간</label>
              <div className="row">
                <input className="inp num" type="number" min={0} style={{ width: 100 }} value={f.warranty_months ?? ''} onChange={on('warranty_months')} data-testid="item-warranty" />
                <span className="muted small">개월 (설치 장비 등록 시 보증 만료일 계산)</span>
              </div>
            </>
          )}
          {domain === 'SERVICE' && (
            <>
              <label>지역</label>
              <select className="inp" value={f.region || ''} onChange={on('region')}><option value="">해당 없음</option>{REGIONS.map((r) => <option key={r}>{r}</option>)}</select>
              <label>대상 장비 모델</label>
              <input className="inp" value={f.equipment_model || ''} onChange={on('equipment_model')} placeholder="비우면 공통" />
            </>
          )}
          <label>정렬 순서</label>
          <input className="inp" type="number" value={f.sort ?? 100} onChange={on('sort')} />
          <label>사용</label>
          <label className="row"><input type="checkbox" checked={f.active !== 0} onChange={(e) => setF({ ...f, active: e.target.checked ? 1 : 0 })} data-testid="item-active" /> 견적 작성에 사용</label>
        </div>
        <div className="form wide">
          <label>설명</label>
          <textarea className="inp" rows={3} value={f.description || ''} onChange={on('description')} placeholder="견적서 비고 기본값" />
          {hasSpecTable && (
            <>
              <label>상세 사양</label>
              <SpecRows rows={f.specRows} onChange={(v) => setF({ ...f, specRows: v })} />
            </>
          )}
          {product && (
            <>
              <label>기본 특이사항</label>
              <textarea className="inp" rows={4} value={f.default_notes || ''} onChange={on('default_notes')} placeholder={`한 줄에 하나씩. 이 ${isProduct ? '제품' : '품목'}을 견적에 넣으면 특이사항에 자동 반영됩니다.`} />
              <label>{isProduct ? '제품 소개 웹 링크' : '웹 링크'}</label>
              <input className="inp" value={f.web_url || ''} onChange={on('web_url')} placeholder="https://" />
            </>
          )}
        </div>
      </div>
      <p className="muted small">
        {product
          ? `표준견적가는 저장하면 바로 공식 단가로 적용되고 가격 이력에 남습니다(이미 발행된 견적서 금액은 바뀌지 않음). 규격·상세 사양은 기록·참고용이고, 견적서 규격 칸에는 단위가 표시됩니다.${linkable ? ' 적용 제품을 고르면 견적에서 그 제품을 넣었을 때 이 품목이 먼저 보입니다.' : ''}`
          : '표준가격을 넣으면 저장할 때 바로 공식 단가로 적용되고 가격 이력에 남습니다.'}
      </p>
    </Modal>
  );
}

/** 품목 가격 이력 + 가격 등록 + 승인/반려 */
export function PriceDetail({ itemId, onClose, onChanged }) {
  const toast = useToast();
  const { user } = useApp();
  const canManage = ['manager', 'admin'].includes(user.role);
  const { data: item, error, setData } = useLoad(() => api.get(`/api/items/${itemId}`), [itemId]);
  const [f, setF] = useState({ price: '', effectiveFrom: todayIso(), note: '', approve: true });
  const [decision, setDecision] = useState('');
  const submit = async () => {
    try {
      setData(await api.post(`/api/items/${itemId}/prices`, f));
      setF({ price: '', effectiveFrom: todayIso(), note: '', approve: true });
      toast(f.approve ? '공식 단가로 적용했습니다.' : '가격을 등록했습니다. 승인 후 공식 단가로 적용됩니다.', 'ok');
      onChanged();
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  const decide = async (id, ok) => {
    try {
      setData(await api.post(`/api/prices/${id}/${ok ? 'approve' : 'reject'}`, { note: decision }));
      setDecision('');
      toast(ok ? '승인했습니다. 이제 견적에 공식 단가로 적용됩니다.' : '반려했습니다.', 'ok');
      onChanged();
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  return (
    <Modal title={item ? `${item.name} — 표준가격` : '표준가격'} size="lg" onClose={onClose}>
      {error && <ErrorBox error={error} />}
      {!item ? <Spinner /> : (
        <>
          <div className="grid4" style={{ marginBottom: 14 }}>
            <div className="kpi card"><div className="k">공식 단가 (승인)</div><div className="v">{item.approved_price != null ? `${won(item.approved_price)}원` : '미등록'}</div><div className="s">{item.approved_from ? `${item.approved_from}부터 · ${item.approved_by_name || ''}` : ''}</div></div>
            <div className="kpi card"><div className="k">승인 대기</div><div className="v">{item.pending_price != null ? `${won(item.pending_price)}원` : '-'}</div><div className="s">{item.pending_by_name || ''}</div></div>
            <div className="kpi card"><div className="k">품목코드</div><div className="v" style={{ fontSize: 16 }}>{item.code}</div><div className="s">{[item.specification, item.spec].filter(Boolean).join(' / ')}</div></div>
            <div className="kpi card"><div className="k">분류</div><div className="v" style={{ fontSize: 16 }}>{{ ...PRODUCT_PRICE_CATEGORIES, ...SERVICE_PRICE_CATEGORIES }[item.category]}</div><div className="s">{item.region || item.equipment_model || (item.domain === 'PRODUCT' && item.category !== 'product' ? item.product_names || '모든 제품 공통' : '')}</div></div>
          </div>
          {canManage ? (
            <Card title="가격 등록">
              <div data-enter-scope>
                <div className="row" style={{ flexWrap: 'wrap' }}>
                  <div style={{ width: 160 }}><MoneyInput value={f.price} onChange={(v) => setF({ ...f, price: v })} placeholder="단가 (원)" data-testid="price-input" /></div>
                  <input className="inp" type="date" style={{ width: 150 }} value={f.effectiveFrom} onChange={(e) => setF({ ...f, effectiveFrom: e.target.value })} title="적용 시작일" />
                  <input className="inp grow" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="등록 사유 (예: 2027년 단가 조정)" />
                  <button className="btn primary" onClick={submit} data-testid="price-submit" data-enter-save>등록</button>
                </div>
                <label className="row small" style={{ marginTop: 8 }}>
                  <input type="checkbox" checked={f.approve} onChange={(e) => setF({ ...f, approve: e.target.checked })} data-testid="price-approve-now" />
                  바로 공식 단가로 적용 (끄면 승인 대기로 등록되어 다른 승인권자가 확인 후 승인)
                </label>
              </div>
            </Card>
          ) : (
            <div className="alert info"><Icon name="info" size={15} /> 가격 등록·승인은 승인권자(관리자) 권한이 필요합니다.</div>
          )}
          <h4 style={{ margin: '16px 0 8px' }}>가격 이력</h4>
          <table className="tbl">
            <thead><tr><th className="num">단가</th><th>적용일</th><th>상태</th><th>등록</th><th>처리</th><th>메모</th><th style={{ width: 220 }} /></tr></thead>
            <tbody>
              {item.prices.map((p) => (
                <tr key={p.id}>
                  <td className="num"><b>{won(p.price)}</b></td>
                  <td className="small">{p.effective_from}</td>
                  <td><span className={`badge ${PSTATUS_TONE[p.status]}`}>{PRICE_STATUS[p.status]}</span></td>
                  <td className="small">{p.requested_by_name}<div className="muted">{fmtDateTime(p.requested_at)}</div></td>
                  <td className="small">{p.decided_by_name}<div className="muted">{fmtDateTime(p.decided_at)}</div></td>
                  <td className="small">{p.note}{p.decision_note && <div className="muted">→ {p.decision_note}</div>}</td>
                  <td>
                    {p.status === 'pending' && canManage && (
                      <div className="row">
                        <input className="inp" style={{ width: 90 }} placeholder="의견" value={decision} onChange={(e) => setDecision(e.target.value)} />
                        <button className="btn sm primary" onClick={() => decide(p.id, true)} data-testid="price-approve">승인</button>
                        <button className="btn sm" onClick={() => decide(p.id, false)}>반려</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {!item.prices.length && <tr><td colSpan={7} className="c muted" style={{ padding: 18 }}>등록된 가격이 없습니다.</td></tr>}
            </tbody>
          </table>
        </>
      )}
    </Modal>
  );
}

export default function Prices({ domain }) {
  const { user } = useApp();
  const toast = useToast();
  const canManage = ['manager', 'admin'].includes(user.role);
  const cats = domain === 'SERVICE' ? SERVICE_PRICE_CATEGORIES : PRODUCT_PRICE_CATEGORIES;
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const [detail, setDetail] = useState(null);
  const [edit, setEdit] = useState(null);
  const items = useLoad(() => api.get(`/api/items?domain=${domain}&includeInactive=1`), [domain]);
  const pending = useLoad(() => api.get(`/api/prices/pending?domain=${domain}`), [domain]);
  const reload = () => {
    items.reload();
    pending.reload();
  };
  const list = (items.data || []).filter((i) => (!cat || i.category === cat) && (!q || `${i.name} ${i.code} ${i.region || ''} ${i.equipment_model || ''} ${i.group_name || ''} ${i.product_names || ''}`.toLowerCase().includes(q.toLowerCase())));
  const quick = async (id, ok) => {
    try {
      await api.post(`/api/prices/${id}/${ok ? 'approve' : 'reject'}`, {});
      toast(ok ? '승인했습니다.' : '반려했습니다.', 'ok');
      reload();
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  return (
    <div>
      <div className="page-head">
        <h1>{domain === 'SERVICE' ? 'AS 표준가격 관리' : '표준가격 관리'}</h1>
        <span className="muted small">등록된 가격은 승인권자가 승인해야 공식 단가로 견적에 적용됩니다. 미승인 단가는 견적서에 [미승인]으로 표시되고 발행 시 확인을 요구합니다.</span>
        <div className="right">{canManage && <button className="btn primary" onClick={() => setEdit({})}><Icon name="plus" size={16} />품목 등록</button>}</div>
      </div>
      {pending.data?.length > 0 && (
        <Card title={`승인 대기 (${pending.data.length})`} className="mb">
          <table className="tbl" data-testid="pending-table">
            <thead><tr><th>품목</th><th>분류</th><th className="num">현재 공식 단가</th><th className="num">요청 단가</th><th>적용일</th><th>요청</th><th>사유</th><th style={{ width: 150 }} /></tr></thead>
            <tbody>
              {pending.data.map((p) => (
                <tr key={p.id}>
                  <td className="click" onClick={() => setDetail(p.item_id)}><b>{p.item_name}</b> <span className="muted small">{p.code}</span></td>
                  <td className="small">{cats[p.category]}</td>
                  <td className="num">{p.current_price != null ? won(p.current_price) : '-'}</td>
                  <td className="num"><b>{won(p.price)}</b></td>
                  <td className="small">{p.effective_from}</td>
                  <td className="small">{p.requested_by_name}<div className="muted">{fmtDate(p.requested_at)}</div></td>
                  <td className="small">{p.note}</td>
                  <td>{canManage && <div className="row"><button className="btn sm primary" onClick={() => quick(p.id, true)}>승인</button><button className="btn sm" onClick={() => quick(p.id, false)}>반려</button></div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <Card>
        <div className="filters">
          <input className="inp" style={{ width: 240 }} placeholder="품목명, 코드, 지역, 장비" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="inp" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">전체 분류</option>
            {Object.entries(cats).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <span className="muted small" style={{ marginLeft: 'auto' }}>{list.length}개 품목 · 미등록 {list.filter((i) => i.approved_price == null).length}개</span>
        </div>
        {items.error && <ErrorBox error={items.error} />}
        {items.loading && !items.data ? <Spinner /> : (
          <table className="tbl" data-testid="price-table">
            <thead><tr><th style={{ width: 130 }}>코드</th><th>품목명</th><th>분류</th><th>{domain === 'SERVICE' ? '단위' : '규격 / 단위'}</th>{domain === 'SERVICE' ? <th>지역 / 장비</th> : <th>적용 제품</th>}<th className="num">공식 단가</th><th>승인일</th><th className="num">승인 대기</th><th style={{ width: 120 }} /></tr></thead>
            <tbody>
              {list.map((i) => (
                <tr key={i.id} className={i.active ? '' : 'muted'}>
                  <td className="small">{i.code}</td>
                  <td className="click" onClick={() => setDetail(i.id)}><b>{i.name}</b>{!i.active && <span className="tag gray" style={{ marginLeft: 6 }}>미사용</span>}</td>
                  <td className="small">{cats[i.category]}</td>
                  <td className="small">{[i.specification, i.spec].filter(Boolean).join(' / ')}</td>
                  <td className="small">{domain === 'SERVICE' ? [i.region, i.equipment_model].filter(Boolean).join(' / ') : i.category === 'product' ? '' : i.product_names || '공통'}</td>
                  <td className="num">{i.approved_price != null ? <b>{won(i.approved_price)}</b> : <span className="tag red">미등록</span>}</td>
                  <td className="small">{fmtDate(i.approved_at)}</td>
                  <td className="num">{i.pending_price != null ? <span className="tag amber">{won(i.pending_price)}</span> : ''}</td>
                  <td>
                    <div className="row">
                      <button className="btn sm" onClick={() => setDetail(i.id)}>{canManage ? '가격 등록' : '이력'}</button>
                      {canManage && <button className="btn ghost sm" onClick={() => setEdit(i)} title="품목 수정"><Icon name="edit" size={14} /></button>}
                    </div>
                  </td>
                </tr>
              ))}
              {!list.length && <tr><td colSpan={9} className="c muted" style={{ padding: 24 }}>품목이 없습니다.</td></tr>}
            </tbody>
          </table>
        )}
      </Card>
      {detail && <PriceDetail itemId={detail} onClose={() => setDetail(null)} onChanged={reload} />}
      {edit && <ItemForm domain={domain} row={edit.id ? edit : null} items={items.data} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
}
