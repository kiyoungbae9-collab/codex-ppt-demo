import { Fragment, useMemo, useState } from 'react';
import { Card, Combo, Icon, MoneyInput, Tabs, useToast, won } from './ui.jsx';
import ItemPicker, { PriceTag, priceOf } from './ItemPicker.jsx';
import { AttachmentsEditor, EmailPrefs, NotesEditor, StatusCard, SummaryCard } from './EditorParts.jsx';
import { lineAmount } from '@shared/calc.js';
import { PRODUCT_LINE_KINDS } from '@shared/constants.js';

const uid = () => Math.random().toString(36).slice(2, 10);
const VALIDITY = ['발행일로부터 1개월', '발행일로부터 2주', '발행일로부터 2개월', '발행일로부터 3개월'];

export function BasicInfoProduct({ ctx }) {
  const { data, set, update, readOnly, customers, customer, quoteNoText, versions, versionId, onSelectVersion } = ctx;
  const h = data.header;
  const contacts = customer?.contacts || [];
  const projects = (customer?.projects || []).filter((p) => !p.business_type || p.business_type === 'PRODUCT');
  return (
    <Card title="기본정보" id="sec-basic">
      <div className="form">
        <label className="req">견적번호</label>
        <div className="pair">
          <input className="inp" readOnly value={quoteNoText} data-testid="quote-no" title={ctx.quoteBundle ? quoteNoText : '예정 번호 — 저장할 때 확정됩니다'} style={ctx.quoteBundle ? undefined : { color: 'var(--muted)' }} />
          <label>버전</label>
          <select className="inp" value={versionId || ''} onChange={(e) => onSelectVersion(Number(e.target.value))} disabled={!versions.length}>
            {!versions.length && <option value="">V1.0 (최초 견적)</option>}
            {versions.map((v) => (
              <option key={v.id} value={v.id}>{v.label} ({v.revision_type}){v.status === 'issued' ? ' · 발행' : ' · 작성중'}</option>
            ))}
          </select>
        </div>
        <label className="req">고객사</label>
        <Combo
          value={h.customerName}
          readOnly={readOnly}
          placeholder="고객사 검색 또는 신규 입력"
          options={customers.map((c) => ({ key: c.id, label: c.name, hint: c.primary_contact || '', value: c }))}
          onText={(v) => update((d) => ({ ...d, header: { ...d.header, customerName: v, customerId: null, contactId: null, projectId: null } }))}
          onPick={(o) => update((d) => ({ ...d, header: { ...d.header, customerName: o.value.name, customerId: o.value.id, contactId: null, projectId: null } }))}
          inputProps={{ 'data-testid': 'customer' }}
        />
        <label>수신자</label>
        <div className="pair">
          <Combo
            value={h.contactName}
            readOnly={readOnly}
            icon="user"
            placeholder="고객 담당자"
            options={contacts.map((c) => ({ key: c.id, label: c.name, hint: [c.title, c.dept].filter(Boolean).join(' · '), value: c }))}
            onText={(v) => update((d) => ({ ...d, header: { ...d.header, contactName: v, contactId: null } }))}
            onPick={(o) => update((d) => ({ ...d, header: { ...d.header, contactName: o.value.name, contactId: o.value.id, contactTitle: o.value.title || '', contactDept: o.value.dept || '', contactEmail: o.value.email || d.header.contactEmail } }))}
          />
          <label>이메일</label>
          <input className="inp" value={h.contactEmail} readOnly={readOnly} onChange={(e) => set(['header', 'contactEmail'], e.target.value)} placeholder="수신 이메일" data-testid="contact-email" />
        </div>
        <label>담당자</label>
        <div className="pair">
          <input className="inp" value={h.ownerName} readOnly={readOnly} onChange={(e) => set(['header', 'ownerName'], e.target.value)} />
          <label>이메일</label>
          <input className="inp" value={h.ownerEmail} readOnly={readOnly} onChange={(e) => set(['header', 'ownerEmail'], e.target.value)} />
        </div>
        <label className="req">견적일자</label>
        <div className="pair">
          <input className="inp" type="date" value={h.quoteDate} readOnly={readOnly} onChange={(e) => set(['header', 'quoteDate'], e.target.value)} />
          <label>유효기간</label>
          <ValiditySelect value={h.validity} readOnly={readOnly} onChange={(v) => set(['header', 'validity'], v)} />
        </div>
        <label>납기</label>
        <input className="inp" value={h.delivery} readOnly={readOnly} onChange={(e) => set(['header', 'delivery'], e.target.value)} />
        <label>결제조건</label>
        <input className="inp" value={h.paymentTerms} readOnly={readOnly} onChange={(e) => set(['header', 'paymentTerms'], e.target.value)} />
        <label>프로젝트명</label>
        <Combo
          value={h.projectName}
          readOnly={readOnly}
          icon={null}
          placeholder="프로젝트 선택 또는 신규 입력"
          options={projects.map((p) => ({ key: p.id, label: p.name, value: p }))}
          onText={(v) => update((d) => ({ ...d, header: { ...d.header, projectName: v, projectId: null } }))}
          onPick={(o) => update((d) => ({ ...d, header: { ...d.header, projectName: o.value.name, projectId: o.value.id } }))}
          inputProps={{ 'data-testid': 'project' }}
        />
      </div>
    </Card>
  );
}

export function ValiditySelect({ value, onChange, readOnly }) {
  const custom = value && !VALIDITY.includes(value);
  return (
    <select className="inp" value={custom ? '__custom' : value} disabled={readOnly} onChange={(e) => (e.target.value === '__custom' ? onChange(window.prompt('유효기간 입력', value) || value) : onChange(e.target.value))}>
      {VALIDITY.map((v) => <option key={v}>{v}</option>)}
      {custom && <option value="__custom">{value}</option>}
      <option value="__custom">직접 입력…</option>
    </select>
  );
}

function ItemsTable({ ctx }) {
  const { data, update, readOnly, catalog, docs } = ctx;
  const toast = useToast();
  const [sel, setSel] = useState([]);
  const [collapsed, setCollapsed] = useState({});
  const [picker, setPicker] = useState(null); // 'product' | 'child'
  const [showAllChildren, setShowAllChildren] = useState(false);
  const groups = data.groups || [];
  const allIds = groups.flatMap((g) => [g.id, ...(g.children || []).map((c) => c.id)]);

  const patchLine = (id, patch) =>
    update((d) => ({
      ...d,
      groups: d.groups.map((g) => (g.id === id ? { ...g, ...patch } : { ...g, children: g.children.map((c) => (c.id === id ? { ...c, ...patch } : c)) })),
    }));

  const addProduct = (item) => {
    const p = item ? priceOf(item) : { unitPrice: 0, priceSource: 'manual' };
    const children = item
      ? catalog.filter((c) => c.product_ids?.includes(item.id) && c.category === 'install').map((c) => ({ id: uid(), kind: 'install', itemId: c.id, name: c.name, spec: c.spec || '식', qty: 1, note: '', ...priceOf(c) }))
      : [];
    const g = { id: uid(), itemId: item?.id || null, name: item?.name || '', spec: item?.spec || 'SET', qty: 1, note: item?.description || '', children, ...p };
    // 첫 제품이거나 납기 칸이 비어 있으면 그 제품의 기본 납기를 넣는다
    const setsDelivery = Boolean(item?.lead_time) && (!groups.length || !String(data.header?.delivery || '').trim());
    update((d) => {
      const notes = [...(d.notes || []).filter(Boolean)];
      for (const n of String(item?.default_notes || '').split('\n').map((s) => s.trim()).filter(Boolean)) if (!notes.includes(n)) notes.push(n);
      const auto = item ? docs.filter((x) => x.item_id === item.id && ['brochure', 'spec'].includes(x.doc_type)).map((x) => x.id) : [];
      const header = setsDelivery ? { ...d.header, delivery: item.lead_time } : d.header;
      return { ...d, header, groups: [...d.groups, g], notes, attachments: [...new Set([...(d.attachments || []), ...auto])] };
    });
    setSel([g.id]);
    setPicker(null);
    const applied = [item?.default_notes || docs.some((x) => x.item_id === item?.id) ? '기본 특이사항·브로셔/기술사양서' : '', setsDelivery ? `납기(${item.lead_time})` : ''].filter(Boolean);
    if (item && applied.length) toast(`${item.name}: ${applied.join(', ')}를 자동 반영했습니다.`, 'ok');
  };

  const targetGroup = () => groups.find((g) => sel.includes(g.id) || g.children.some((c) => sel.includes(c.id))) || groups[groups.length - 1];

  const addChild = (item, kind) => {
    const g = targetGroup();
    if (!g) return toast('먼저 제품을 추가하세요.', 'err');
    const line = item
      ? { id: uid(), kind: { install: 'install', freight: 'freight', part: 'part' }[item.category] || 'option', itemId: item.id, name: item.name, spec: item.spec || '', qty: 1, note: '', ...priceOf(item) }
      : { id: uid(), kind, itemId: null, name: kind === 'discount' ? '할인' : kind === 'custom' ? '맞춤 제작 사양' : '', spec: kind === 'discount' ? '' : '식', qty: 1, unitPrice: 0, note: '', priceSource: 'manual' };
    // 옵션·부속품의 기본 특이사항도 특이사항에 더한다
    const newNotes = String(item?.default_notes || '').split('\n').map((x) => x.trim()).filter(Boolean).filter((n) => !(data.notes || []).includes(n));
    update((d) => ({
      ...d,
      groups: d.groups.map((x) => (x.id === g.id ? { ...x, children: [...x.children, line] } : x)),
      notes: newNotes.length ? [...(d.notes || []).filter(Boolean), ...newNotes] : d.notes,
    }));
    setSel([line.id]);
    setPicker(null);
    if (newNotes.length) toast(`${item.name}: 기본 특이사항 ${newNotes.length}줄을 자동 반영했습니다.`, 'ok');
  };

  const dup = () =>
    update((d) => ({
      ...d,
      groups: d.groups.flatMap((g) => {
        const out = [{ ...g, children: g.children.flatMap((c) => (sel.includes(c.id) && !sel.includes(g.id) ? [c, { ...c, id: uid() }] : [c])) }];
        if (sel.includes(g.id)) out.push({ ...g, id: uid(), children: g.children.map((c) => ({ ...c, id: uid() })) });
        return out;
      }),
    }));
  const del = () => {
    update((d) => ({ ...d, groups: d.groups.filter((g) => !sel.includes(g.id)).map((g) => ({ ...g, children: g.children.filter((c) => !sel.includes(c.id)) })) }));
    setSel([]);
  };
  const move = (dir) =>
    update((d) => {
      const gs = [...d.groups];
      const gi = gs.findIndex((g) => sel.includes(g.id));
      if (gi >= 0) {
        const ni = gi + dir;
        if (ni < 0 || ni >= gs.length) return d;
        [gs[gi], gs[ni]] = [gs[ni], gs[gi]];
        return { ...d, groups: gs };
      }
      return {
        ...d,
        groups: gs.map((g) => {
          const ci = g.children.findIndex((c) => sel.includes(c.id));
          if (ci < 0) return g;
          const ch = [...g.children];
          const ni = ci + dir;
          if (ni < 0 || ni >= ch.length) return g;
          [ch[ci], ch[ni]] = [ch[ni], ch[ci]];
          return { ...g, children: ch };
        }),
      };
    });

  const toggle = (id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const g0 = targetGroup();
  // 옵션·부속품: 이 제품에 연결된 것 → 공통 → (모두 보기) 다른 제품용 순서
  const childItems = useMemo(() => {
    const rank = (i) => (i.product_ids?.includes(g0?.itemId) ? 0 : !i.product_ids?.length ? 1 : 2);
    return catalog
      .filter((i) => i.category !== 'product' && (showAllChildren || rank(i) < 2))
      .map((i, n) => [rank(i), n, i])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1])
      .map((x) => x[2]);
  }, [catalog, g0, showAllChildren]);

  const cell = (line, field, opts = {}) =>
    readOnly ? (
      <span>{opts.money ? won(line[field]) : line[field]}</span>
    ) : opts.money ? (
      <MoneyInput className="inp cell num" value={line[field]} onChange={(v) => patchLine(line.id, { [field]: v, ...(field === 'unitPrice' ? { priceSource: 'manual' } : {}) })} />
    ) : (
      <input className={`inp cell ${opts.num ? 'num' : ''} ${opts.c ? 'c' : ''}`} style={opts.c ? { textAlign: 'center' } : undefined} value={line[field] ?? ''} placeholder={opts.ph} onChange={(e) => patchLine(line.id, { [field]: opts.num ? e.target.value.replace(/[^0-9.]/g, '') : e.target.value })} />
    );

  let total = 0;
  return (
    <Card
      id="sec-items"
      title="견적 품목"
      right={
        !readOnly && (
          <div className="items-tools">
            <button className="btn green-o" onClick={() => setPicker('product')} data-testid="add-product"><Icon name="plus" size={15} />제품 추가</button>
            <button className="btn green-o" onClick={() => setPicker('child')} disabled={!groups.length} data-testid="add-child"><Icon name="plus" size={15} />옵션/부품 추가</button>
            <button className="btn" onClick={dup} disabled={!sel.length}><Icon name="copy" size={15} />행 복제</button>
            <button className="btn" onClick={del} disabled={!sel.length}><Icon name="trash" size={15} />행 삭제</button>
            <button className="btn" onClick={() => move(-1)} disabled={!sel.length} title="위로"><Icon name="up" size={15} /></button>
            <button className="btn" onClick={() => move(1)} disabled={!sel.length} title="아래로"><Icon name="down" size={15} /></button>
          </div>
        )
      }
    >
      <div className="tbl-wrap">
        <table className="items" data-testid="items-table">
          <colgroup>
            <col style={{ width: 34 }} /><col style={{ width: 44 }} /><col /><col style={{ width: 60 }} /><col style={{ width: 56 }} /><col style={{ width: 136 }} /><col style={{ width: 110 }} /><col style={{ width: '16%' }} />
          </colgroup>
          <thead>
            <tr>
              <th><input type="checkbox" data-enter="skip" checked={sel.length > 0 && sel.length === allIds.length} onChange={(e) => setSel(e.target.checked ? allIds : [])} /></th>
              <th>No.</th><th>품목</th><th>규격</th><th>수량</th><th>단가 (원)</th><th>공급가액 (원)</th><th>비고</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g, gi) => {
              const gAmount = lineAmount({ ...g, kind: 'product' });
              const sub = gAmount + g.children.reduce((s, c) => s + lineAmount(c), 0);
              total += sub;
              return (
                <Fragment key={g.id}>
                  <tr className={`group ${sel.includes(g.id) ? 'sel' : ''}`}>
                    <td className="c f-sel"><input type="checkbox" data-enter="skip" checked={sel.includes(g.id)} onChange={() => toggle(g.id)} aria-label="선택" /></td>
                    <td className="c f-no">{gi + 1}</td>
                    <td className="name f-name">
                      <div className="row" style={{ gap: 2 }}>
                        <button className="caret" onClick={() => setCollapsed((c) => ({ ...c, [g.id]: !c[g.id] }))}><Icon name={collapsed[g.id] ? 'chevronRight' : 'chevronDown'} size={14} stroke={3} /></button>
                        {cell(g, 'name', { ph: '제품명' })}
                      </div>
                    </td>
                    <td className="c f-spec" data-label="규격">{cell(g, 'spec', { c: true })}</td>
                    <td className="c f-qty" data-label="수량">{cell(g, 'qty', { num: true, c: true })}</td>
                    <td className="r f-price" data-label="단가"><div className="price-cell"><PriceTag source={g.priceSource} />{cell(g, 'unitPrice', { money: true })}</div></td>
                    <td className="r f-amt" data-label="공급가액"><b>{won(gAmount)}</b></td>
                    <td className="f-note" data-label="비고">{cell(g, 'note')}</td>
                  </tr>
                  {!collapsed[g.id] &&
                    g.children.map((c) => (
                      <tr key={c.id} className={`child ${sel.includes(c.id) ? 'sel' : ''}`}>
                        <td className="c f-sel"><input type="checkbox" data-enter="skip" checked={sel.includes(c.id)} onChange={() => toggle(c.id)} aria-label="선택" /></td>
                        <td className="c muted small f-no">{PRODUCT_LINE_KINDS[c.kind] ? <span title={PRODUCT_LINE_KINDS[c.kind]}>{PRODUCT_LINE_KINDS[c.kind].slice(0, 2)}</span> : ''}</td>
                        <td className="name f-name">{cell(c, 'name')}</td>
                        <td className="c f-spec" data-label="규격">{cell(c, 'spec', { c: true })}</td>
                        <td className="c f-qty" data-label="수량">{cell(c, 'qty', { num: true, c: true })}</td>
                        <td className="r f-price" data-label="단가"><div className="price-cell"><PriceTag source={c.priceSource} />{cell(c, 'unitPrice', { money: true })}</div></td>
                        <td className="r f-amt" data-label="공급가액" style={c.kind === 'discount' ? { color: '#c2410c' } : undefined}>{won(lineAmount(c))}</td>
                        <td className="f-note" data-label="비고">{cell(c, 'note')}</td>
                      </tr>
                    ))}
                  {groups.length >= 2 && g.children.length > 0 && (
                    <tr className="sub">
                      <td /><td /><td className="c" colSpan={4}>소계</td><td className="r">{won(sub)}</td><td />
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {!groups.length && (
              <tr><td colSpan={8} className="c muted" style={{ padding: 22 }}>[제품 추가]로 표준가격이 등록된 제품을 불러오세요.</td></tr>
            )}
            {Number(data.extraDiscount) > 0 && (
              <tr className="child flat"><td /><td /><td className="name">{data.extraDiscountLabel || '특별 할인'}</td><td /><td /><td /><td className="r" style={{ color: '#c2410c' }}>-{won(data.extraDiscount)}</td><td /></tr>
            )}
            <tr className="total">
              <td colSpan={6} className="c">합계 (VAT 별도)</td>
              <td className="r" data-testid="items-total">{won(Math.max(0, total - (Number(data.extraDiscount) || 0)))}</td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      <div className="row" style={{ marginTop: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <span className="muted">특별 할인</span>
        <input className="inp" style={{ width: 150 }} value={data.extraDiscountLabel || ''} placeholder="특별 할인" readOnly={readOnly} onChange={(e) => update((d) => ({ ...d, extraDiscountLabel: e.target.value }))} />
        <div style={{ width: 150 }}><MoneyInput value={data.extraDiscount || ''} readOnly={readOnly} placeholder="0" onChange={(v) => update((d) => ({ ...d, extraDiscount: v }))} /></div>
        <span className="muted">원</span>
      </div>
      {picker === 'product' && (
        <ItemPicker title="제품 추가 (표준가격 자동 불러오기)" items={catalog} categories={['product']} onPick={addProduct} onClose={() => setPicker(null)}
          extra={<button className="btn" onClick={() => addProduct(null)}>직접 입력</button>} />
      )}
      {picker === 'child' && (
        <ItemPicker title={`옵션/부품 추가 → ${g0?.name || ''}`} items={childItems} categories={['option', 'part', 'install', 'freight']} onPick={(i) => addChild(i)} onClose={() => setPicker(null)}
          extra={<>
            <label className="chk small" title="다른 제품용으로 등록된 옵션·부속품도 보여 줍니다"><input type="checkbox" checked={showAllChildren} onChange={(e) => setShowAllChildren(e.target.checked)} data-testid="show-all-children" /> 다른 제품용도 보기</label>
            <button className="btn" onClick={() => addChild(null, 'custom')}>맞춤 제작 항목</button>
            <button className="btn" onClick={() => addChild(null, 'freight')}>운송비 직접 입력</button>
            <button className="btn" onClick={() => addChild(null, 'discount')}>할인 금액</button>
          </>} />
      )}
    </Card>
  );
}

export default function ProductForm({ ctx }) {
  const { data, set, update, readOnly, calc, quoteBundle, docs, catalog, onStatus, onDocUploaded } = ctx;
  const [tab, setTab] = useState('notes');
  const loadDefaults = () =>
    update((d) => {
      const notes = [...(d.notes || []).filter(Boolean)];
      for (const g of d.groups) {
        const it = catalog.find((i) => i.id === g.itemId);
        for (const n of String(it?.default_notes || '').split('\n').map((s) => s.trim()).filter(Boolean)) if (!notes.includes(n)) notes.push(n);
      }
      return { ...d, notes };
    });
  const attachments = (
    <AttachmentsEditor docs={docs} selected={data.attachments || []} readOnly={readOnly} quoteId={quoteBundle?.quote?.id} domain="PRODUCT"
      onChange={(v) => set(['attachments'], v)} onUploaded={onDocUploaded} />
  );
  return (
    <>
      <div className="ed-top">
        <BasicInfoProduct ctx={ctx} />
        <div className="stack">
          <SummaryCard calc={calc} />
          <StatusCard quote={quoteBundle?.quote} versions={quoteBundle?.versions} ownerText={`${data.header.ownerName || '-'}${data.header.ownerEmail ? ` (${data.header.ownerEmail})` : ''}`} onChange={onStatus} />
        </div>
      </div>
      <ItemsTable ctx={ctx} />
      <section className="card" id="sec-notes">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { key: 'notes', label: '특이사항 / 기술조건' },
            { key: 'attach', label: `첨부자료 (${(data.attachments || []).length})` },
            { key: 'req', label: '고객 요구·맞춤 사양' },
            { key: 'send', label: '발송 설정' },
          ]}
        />
        <div className="card-b" style={{ paddingTop: 14 }}>
          {tab === 'notes' && (
            <div className="grid2">
              <div>
                <h4 style={{ marginBottom: 8 }}>특이사항</h4>
                <NotesEditor notes={data.notes || []} readOnly={readOnly} onChange={(v) => set(['notes'], v)} onLoadDefaults={loadDefaults} />
              </div>
              <div>
                <h4 style={{ marginBottom: 8 }}>첨부자료</h4>
                {attachments}
              </div>
            </div>
          )}
          {tab === 'attach' && attachments}
          {tab === 'req' && (
            <div className="form wide">
              <label>고객 요구사항</label>
              <textarea className="inp" rows={4} value={data.requirements || ''} readOnly={readOnly} onChange={(e) => set(['requirements'], e.target.value)} placeholder="고객 요청 내용 (AI 요구사항 분석에 사용)" />
              <label>맞춤 제작 사양</label>
              <textarea className="inp" rows={4} value={data.header.customSpec || ''} readOnly={readOnly} onChange={(e) => set(['header', 'customSpec'], e.target.value)} placeholder="견적서에 [고객 맞춤 제작 사양]으로 출력됩니다." />
              <label>내부 메모</label>
              <textarea className="inp" rows={2} value={data.internalMemo || ''} readOnly={readOnly} onChange={(e) => set(['internalMemo'], e.target.value)} placeholder="견적서에 출력되지 않습니다." />
            </div>
          )}
          {tab === 'send' && <EmailPrefs data={data} set={set} readOnly={readOnly} />}
        </div>
      </section>
    </>
  );
}
