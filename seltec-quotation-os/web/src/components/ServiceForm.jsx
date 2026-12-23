import { Fragment, useState } from 'react';
import { api } from '../api.js';
import { Card, Combo, Icon, MoneyInput, Seg, Tabs, useToast, won } from './ui.jsx';
import ItemPicker, { PriceTag, priceOf } from './ItemPicker.jsx';
import { AttachmentsEditor, EmailPrefs, NotesEditor, StatusCard, SummaryCard } from './EditorParts.jsx';
import { ValiditySelect } from './ProductForm.jsx';
import { lineAmount, todayIso } from '@shared/calc.js';
import { FREE_SERVICE_TYPES, SERVICE_COST_CATEGORIES, SERVICE_PRICE_TO_COST, SERVICE_TYPES } from '@shared/constants.js';
import { serviceAutoNotes, techDetailRecommended } from '@shared/quoteTemplate.js';

const uid = () => Math.random().toString(36).slice(2, 10);

export function historyFromTickets(list) {
  return (list || []).map((h) => ({ date: h.received_at, receiptNo: h.receipt_no, summary: `[${h.service_type}] ${h.symptom || ''}${h.result ? ` → ${h.result}` : ''}`, status: h.status }));
}

function BasicInfoService({ ctx }) {
  const { data, set, update, readOnly, customers, customer, quoteNoText, versions, versionId, onSelectVersion, applyTicket } = ctx;
  const h = data.header;
  const contacts = customer?.contacts || [];
  const sites = customer?.sites || [];
  const tickets = (customer?.tickets || []).filter((t) => !['완료', '취소'].includes(t.status) || t.id === h.asTicketId);
  return (
    <Card title="기본정보" id="sec-basic">
      <div className="form">
        <label className="req">견적번호</label>
        <div className="pair">
          <input className="inp" readOnly value={quoteNoText} data-testid="quote-no" title={ctx.quoteBundle ? quoteNoText : '예정 번호 — 저장할 때 확정됩니다'} style={ctx.quoteBundle ? undefined : { color: 'var(--muted)' }} />
          <label>버전</label>
          <select className="inp" value={versionId || ''} onChange={(e) => onSelectVersion(Number(e.target.value))} disabled={!versions.length}>
            {!versions.length && <option value="">V1.0 (최초 견적)</option>}
            {versions.map((v) => <option key={v.id} value={v.id}>{v.label} ({v.revision_type}){v.status === 'issued' ? ' · 발행' : ' · 작성중'}</option>)}
          </select>
        </div>
        <label className="req">고객사</label>
        <Combo
          value={h.customerName}
          readOnly={readOnly}
          placeholder="고객사 검색 또는 신규 입력"
          options={customers.map((c) => ({ key: c.id, label: c.name, hint: c.equipment_count ? `장비 ${c.equipment_count}대` : '', value: c }))}
          onText={(v) => update((d) => ({ ...d, header: { ...d.header, customerName: v, customerId: null, contactId: null, siteId: null, asTicketId: null, asReceiptNo: '' }, equipment: { ...d.equipment, equipmentId: null } }))}
          onPick={(o) => update((d) => ({ ...d, header: { ...d.header, customerName: o.value.name, customerId: o.value.id, contactId: null, siteId: null, asTicketId: null, asReceiptNo: '' }, equipment: { ...d.equipment, equipmentId: null } }))}
          inputProps={{ 'data-testid': 'customer' }}
        />
        <label>수신자</label>
        <div className="pair">
          <Combo value={h.contactName} readOnly={readOnly} icon="user" placeholder="고객 담당자"
            options={contacts.map((c) => ({ key: c.id, label: c.name, hint: [c.title, c.dept].filter(Boolean).join(' · '), value: c }))}
            onText={(v) => update((d) => ({ ...d, header: { ...d.header, contactName: v, contactId: null } }))}
            onPick={(o) => update((d) => ({ ...d, header: { ...d.header, contactName: o.value.name, contactId: o.value.id, contactTitle: o.value.title || '', contactDept: o.value.dept || '', contactEmail: o.value.email || d.header.contactEmail } }))} />
          <label>이메일</label>
          <input className="inp" value={h.contactEmail} readOnly={readOnly} onChange={(e) => set(['header', 'contactEmail'], e.target.value)} data-testid="contact-email" />
        </div>
        <label>설치 사업장</label>
        <div className="pair">
          <Combo value={h.siteName} readOnly={readOnly} icon={null} placeholder="사업장"
            options={sites.map((s) => ({ key: s.id, label: s.name, hint: s.region || '', value: s }))}
            onText={(v) => update((d) => ({ ...d, header: { ...d.header, siteName: v, siteId: null } }))}
            onPick={(o) => update((d) => ({ ...d, header: { ...d.header, siteName: o.value.name, siteId: o.value.id, siteAddress: o.value.address || '' } }))} />
          <label>주소</label>
          <input className="inp" value={h.siteAddress} readOnly={readOnly} onChange={(e) => set(['header', 'siteAddress'], e.target.value)} />
        </div>
        <label>AS 접수번호</label>
        <select className="inp" value={h.asTicketId || ''} disabled={readOnly} onChange={(e) => applyTicket(e.target.value ? Number(e.target.value) : null)} data-testid="ticket">
          <option value="">{h.asReceiptNo && !h.asTicketId ? h.asReceiptNo : '신규 접수 (저장 시 자동 발급)'}</option>
          {tickets.map((t) => <option key={t.id} value={t.id}>{t.receipt_no} · {t.service_type} · {t.model || '장비 미지정'} · {t.status}</option>)}
        </select>
        <label className="req">견적일자</label>
        <div className="pair">
          <input className="inp" type="date" value={h.quoteDate} readOnly={readOnly} onChange={(e) => set(['header', 'quoteDate'], e.target.value)} />
          <label>유효기간</label>
          <ValiditySelect value={h.validity} readOnly={readOnly} onChange={(v) => set(['header', 'validity'], v)} />
        </div>
        <label>결제조건</label>
        <input className="inp" value={h.paymentTerms} readOnly={readOnly} onChange={(e) => set(['header', 'paymentTerms'], e.target.value)} />
        <label>작업 기간</label>
        <input className="inp" value={h.delivery} readOnly={readOnly} placeholder="예: 승인 후 7일 이내 방문, 작업 1일" onChange={(e) => set(['header', 'delivery'], e.target.value)} />
        <label>담당자</label>
        <div className="pair">
          <input className="inp" value={h.ownerName} readOnly={readOnly} onChange={(e) => set(['header', 'ownerName'], e.target.value)} />
          <label>이메일</label>
          <input className="inp" value={h.ownerEmail} readOnly={readOnly} onChange={(e) => set(['header', 'ownerEmail'], e.target.value)} />
        </div>
        <label>업무 구분</label>
        <Seg options={SERVICE_TYPES} value={data.serviceType} disabled={readOnly} onChange={(v) => set(['serviceType'], v)} />
      </div>
    </Card>
  );
}

function EquipmentCard({ ctx }) {
  const { data, set, update, readOnly, customer } = ctx;
  const toast = useToast();
  const eq = data.equipment;
  const list = customer?.equipment || [];
  const inWarranty = eq.warrantyEnd && eq.warrantyEnd >= (data.header.quoteDate || todayIso());
  const pick = async (e) => {
    update((d) => ({
      ...d,
      equipment: { ...d.equipment, equipmentId: e.id, model: e.model, serialNo: e.serial_no || '', installDate: e.install_date || '', warrantyEnd: e.warranty_end || '', warrantyApplied: Boolean(e.warranty_end && e.warranty_end >= (d.header.quoteDate || todayIso())) },
      header: { ...d.header, siteId: d.header.siteId || e.site_id, siteName: d.header.siteName || e.site_name || '' },
    }));
    const hist = await api.get(`/api/equipment/${e.id}/history`).catch(() => []);
    update((d) => ({ ...d, history: historyFromTickets(hist.filter((t) => t.id !== d.header.asTicketId)) }));
  };
  const reloadHistory = async () => {
    if (!eq.equipmentId) return toast('등록된 장비를 선택하면 이력을 불러옵니다.', 'err');
    const hist = await api.get(`/api/equipment/${eq.equipmentId}/history`);
    set(['history'], historyFromTickets(hist.filter((t) => t.id !== data.header.asTicketId)));
    toast(`이전 AS 이력 ${hist.length}건을 불러왔습니다.`, 'ok');
  };
  return (
    <Card title="대상 장비 및 이력" id="sec-equipment" right={eq.warrantyEnd && <span className={`badge ${inWarranty ? 'green' : 'gray'}`}>{inWarranty ? '보증기간 내' : '보증 만료'}</span>}>
      <div className="grid2">
        <div className="form">
          <label>장비 선택</label>
          <select className="inp" value={eq.equipmentId || ''} disabled={readOnly} onChange={(e) => { const x = list.find((i) => i.id === Number(e.target.value)); if (x) pick(x); else set(['equipment', 'equipmentId'], null); }}>
            <option value="">{list.length ? '등록 장비 선택 또는 아래 직접 입력' : '등록된 장비 없음 (직접 입력)'}</option>
            {list.map((e) => <option key={e.id} value={e.id}>{e.model} / {e.serial_no || 'S/N 없음'} {e.site_name ? `· ${e.site_name}` : ''}</option>)}
          </select>
          <label className="req">모델명</label>
          <input className="inp" value={eq.model} readOnly={readOnly} onChange={(e) => update((d) => ({ ...d, equipment: { ...d.equipment, model: e.target.value, equipmentId: null } }))} data-testid="eq-model" />
          <label>제조번호</label>
          <input className="inp" value={eq.serialNo} readOnly={readOnly} onChange={(e) => update((d) => ({ ...d, equipment: { ...d.equipment, serialNo: e.target.value, equipmentId: null } }))} />
        </div>
        <div className="form">
          <label>장비 설치일</label>
          <input className="inp" type="date" value={eq.installDate} readOnly={readOnly} onChange={(e) => set(['equipment', 'installDate'], e.target.value)} />
          <label>보증 만료일</label>
          <input className="inp" type="date" value={eq.warrantyEnd} readOnly={readOnly} onChange={(e) => set(['equipment', 'warrantyEnd'], e.target.value)} />
          <label>보증 적용</label>
          <label className="row" style={{ fontWeight: 400 }}>
            <input type="checkbox" checked={eq.warrantyApplied} disabled={readOnly} onChange={(e) => set(['equipment', 'warrantyApplied'], e.target.checked)} />
            보증 적용 {inWarranty && !eq.warrantyApplied && <span className="tag amber">보증기간 내 장비</span>}
          </label>
        </div>
      </div>
      <div className="row" style={{ margin: '14px 0 6px' }}>
        <h4>이전 AS 이력</h4>
        <span className="muted small">({(data.history || []).length}건)</span>
        {!readOnly && <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={reloadHistory}><Icon name="history" size={14} />이력 불러오기</button>}
      </div>
      <table className="tbl">
        <thead><tr><th style={{ width: 100 }}>일자</th><th style={{ width: 140 }}>접수번호</th><th>내용</th><th style={{ width: 70 }}>상태</th></tr></thead>
        <tbody>
          {(data.history || []).map((x, i) => <tr key={i}><td>{x.date}</td><td>{x.receiptNo}</td><td>{x.summary}</td><td>{x.status}</td></tr>)}
          {!(data.history || []).length && <tr><td colSpan={4} className="muted c">이전 AS 이력이 없습니다.</td></tr>}
        </tbody>
      </table>
    </Card>
  );
}

function TechCard({ ctx }) {
  const { data, set, readOnly, users } = ctx;
  const t = data.tech;
  const ta = (field, label, ph, rows = 3) => (
    <>
      <label>{label}</label>
      <textarea className="inp" rows={rows} value={t[field]} readOnly={readOnly} placeholder={ph} onChange={(e) => set(['tech', field], e.target.value)} data-testid={`tech-${field}`} />
    </>
  );
  return (
    <Card title="기술지원 정보" id="sec-tech">
      <div className="form wide">
        {ta('request', '고객 요청사항', '고객이 요청한 내용')}
        {ta('symptom', '고장·이상 증상', '증상, 발생 시점, 빈도')}
        <label>원인</label>
        <div className="stack" style={{ gap: 6 }}>
          <Seg options={[{ value: false, label: '예상 원인' }, { value: true, label: '확인된 원인' }]} value={t.causeConfirmed} disabled={readOnly} onChange={(v) => set(['tech', 'causeConfirmed'], v)} />
          <textarea className="inp" rows={2} value={t.cause} readOnly={readOnly} onChange={(e) => set(['tech', 'cause'], e.target.value)} data-testid="tech-cause" />
        </div>
        {ta('inspection', '현장 점검 내용', '점검 항목 및 결과', 4)}
        {ta('workScope', '예상 작업 범위', '1. ...\n2. ...', 4)}
        {ta('partsNote', '교체 예정 부품', '부품 메모 (비용은 아래 [교체 부품비]에 입력)', 2)}
        <label>작업 일정</label>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <span className="muted">예상 작업시간</span>
          <input className="inp num" style={{ width: 80 }} value={t.workHours} readOnly={readOnly} onChange={(e) => set(['tech', 'workHours'], e.target.value.replace(/[^0-9.]/g, ''))} />
          <span className="muted">시간</span>
          <span className="muted" style={{ marginLeft: 10 }}>방문 예정일</span>
          <input className="inp" type="date" style={{ width: 150 }} value={t.visitDate} readOnly={readOnly} onChange={(e) => set(['tech', 'visitDate'], e.target.value)} />
          <span className="muted" style={{ marginLeft: 10 }}>담당 엔지니어</span>
          <div style={{ width: 150 }}>
            <Combo value={t.engineer} readOnly={readOnly} icon="user" allowNew options={users.map((u) => ({ key: u.id, label: u.name, hint: u.dept || '' }))} onText={(v) => set(['tech', 'engineer'], v)} onPick={(o) => set(['tech', 'engineer'], o.label)} />
          </div>
        </div>
      </div>
    </Card>
  );
}

function CostsCard({ ctx }) {
  const { data, update, readOnly, catalog } = ctx;
  const [picker, setPicker] = useState(false);
  const costs = data.costs || [];
  const patch = (id, p) => update((d) => ({ ...d, costs: d.costs.map((c) => (c.id === id ? { ...c, ...p } : c)) }));
  const remove = (id) => update((d) => ({ ...d, costs: d.costs.filter((c) => c.id !== id) }));
  const addManual = (category) => update((d) => ({ ...d, costs: [...d.costs, { id: uid(), category, name: '', spec: '식', qty: 1, unitPrice: 0, note: '', priceSource: 'manual', covered: FREE_SERVICE_TYPES.includes(d.serviceType) }] }));
  const addItem = (item) => {
    const category = SERVICE_PRICE_TO_COST[item.category] || 'etc';
    const qty = item.category === 'labor_hour' && Number(data.tech.workHours) ? Number(data.tech.workHours) : 1;
    update((d) => ({ ...d, costs: [...d.costs, { id: uid(), category, itemId: item.id, name: item.name, spec: item.spec || '', qty, note: '', covered: FREE_SERVICE_TYPES.includes(d.serviceType), ...priceOf(item) }] }));
    setPicker(false);
  };
  const region = ctx.customer?.sites?.find((s) => s.id === data.header.siteId)?.region;
  const sortedCatalog = region ? [...catalog].sort((a, b) => (b.region === region) - (a.region === region)) : catalog;
  let total = 0;
  const cell = (c, f, o = {}) =>
    readOnly ? <span>{o.money ? won(c[f]) : c[f]}</span> : o.money ? (
      <MoneyInput className="inp cell num" value={c[f]} onChange={(v) => patch(c.id, { [f]: v, priceSource: 'manual' })} />
    ) : (
      <input className={`inp cell ${o.num ? 'num' : ''}`} style={o.c ? { textAlign: 'center' } : undefined} value={c[f] ?? ''} onChange={(e) => patch(c.id, { [f]: o.num ? e.target.value.replace(/[^0-9.]/g, '') : e.target.value })} />
    );
  return (
    <Card
      title="견적 비용"
      id="sec-costs"
      right={!readOnly && (
        <div className="items-tools">
          <button className="btn green-o" onClick={() => setPicker(true)} data-testid="add-cost-std"><Icon name="plus" size={15} />표준가격에서 추가</button>
          <select className="inp" style={{ width: 170 }} value="" onChange={(e) => e.target.value && addManual(e.target.value)} data-testid="add-cost-manual">
            <option value="">+ 직접 입력 (분류 선택)</option>
            {SERVICE_COST_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
        </div>
      )}
    >
      <div className="tbl-wrap">
        <table className="items costs" data-testid="costs-table">
          <colgroup><col style={{ width: 96 }} /><col /><col style={{ width: 52 }} /><col style={{ width: 52 }} /><col style={{ width: 124 }} /><col style={{ width: 100 }} /><col style={{ width: 44 }} /><col style={{ width: "11%" }} /><col style={{ width: 40 }} /></colgroup>
          <thead><tr><th>분류</th><th>항목</th><th>규격</th><th>수량</th><th>단가 (원)</th><th>금액 (원)</th><th title="보증/무상 처리">무상</th><th>비고</th><th /></tr></thead>
          <tbody>
            {SERVICE_COST_CATEGORIES.map((cat) => {
              const lines = costs.filter((c) => c.category === cat.key);
              if (!lines.length) return null;
              const sub = lines.reduce((s, c) => s + lineAmount(c), 0);
              total += sub;
              return (
                <Fragment key={cat.key}>
                  {lines.map((c, i) => (
                    <tr key={c.id} className="child">
                      <td className="small f-cat">{i === 0 ? <b>{cat.label}</b> : readOnly ? '' : (
                        <select className="inp cell" value={c.category} onChange={(e) => patch(c.id, { category: e.target.value })}>{SERVICE_COST_CATEGORIES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select>
                      )}</td>
                      <td className="f-name">{cell(c, 'name')}</td>
                      <td className="c f-spec" data-label="규격">{cell(c, 'spec', { c: true })}</td>
                      <td className="c f-qty" data-label="수량">{cell(c, 'qty', { num: true, c: true })}</td>
                      <td className="r f-price" data-label="단가"><div className="price-cell"><PriceTag source={c.priceSource} />{cell(c, 'unitPrice', { money: true })}</div></td>
                      <td className="r f-amt" data-label="금액">{won(lineAmount(c))}</td>
                      <td className="c f-cov" data-label="무상"><input type="checkbox" checked={Boolean(c.covered)} disabled={readOnly} onChange={(e) => patch(c.id, { covered: e.target.checked })} aria-label="보증/무상" /></td>
                      <td className="f-note" data-label="비고">{cell(c, 'note')}</td>
                      <td className="f-del">{!readOnly && <button className="btn ghost sm" onClick={() => remove(c.id)} title="삭제" aria-label="삭제"><Icon name="trash" size={14} /></button>}</td>
                    </tr>
                  ))}
                  <tr className="sub"><td colSpan={5} className="c">{cat.label} 소계</td><td className="r">{won(sub)}</td><td colSpan={3} /></tr>
                </Fragment>
              );
            })}
            {!costs.length && <tr><td colSpan={9} className="c muted" style={{ padding: 22 }}>교체 부품비, 인건비, 출장비 등 비용 항목을 추가하세요.</td></tr>}
            {(() => {
              const covered = costs.filter((c) => c.covered).reduce((s, c) => s + lineAmount(c), 0);
              return covered ? <tr className="child flat"><td /><td className="name">보증/무상 적용 차감</td><td colSpan={3} /><td className="r" style={{ color: '#c2410c' }}>-{won(covered)}</td><td colSpan={3} /></tr> : null;
            })()}
            <tr className="total">
              <td colSpan={5} className="c">합계 (VAT 별도)</td>
              <td className="r" data-testid="costs-total">{won(Math.max(0, total - costs.filter((c) => c.covered).reduce((s, c) => s + lineAmount(c), 0) - (Number(data.extraDiscount) || 0)))}</td>
              <td colSpan={3} />
            </tr>
          </tbody>
        </table>
      </div>
      <div className="row" style={{ marginTop: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <span className="muted">할인</span>
        <div style={{ width: 150 }}><MoneyInput value={data.extraDiscount || ''} readOnly={readOnly} placeholder="0" onChange={(v) => update((d) => ({ ...d, extraDiscount: v }))} /></div>
        <span className="muted">원</span>
      </div>
      {picker && <ItemPicker title="AS 표준가격에서 추가" items={sortedCatalog} onPick={addItem} onClose={() => setPicker(false)} />}
    </Card>
  );
}

export default function ServiceForm({ ctx }) {
  const { data, set, update, readOnly, calc, quoteBundle, docs, onStatus, onDocUploaded } = ctx;
  const [tab, setTab] = useState('notes');
  const autoNotes = serviceAutoNotes(data);
  const recommended = techDetailRecommended(data);
  const flags = data.autoNoteFlags || {};
  const flagLabels = { detail: '내역서 첨부 시 참조 문구' };
  const auto = (
    <div className="stack" style={{ gap: 6 }}>
      <div className="small muted">대상 장비·요청/증상·작업 범위·일정·보증 조건은 AS 견적서의 정해진 칸에 자동으로 들어갑니다.</div>
      <div className="row small muted" data-enter-group>
        자동 반영:
        {Object.entries(flagLabels).map(([k, l]) => (
          <label key={k} className="row" style={{ gap: 4 }}>
            <input type="checkbox" checked={flags[k] !== false} disabled={readOnly} onChange={(e) => set(['autoNoteFlags', k], e.target.checked)} />{l}
          </label>
        ))}
      </div>
      {autoNotes.map((n, i) => <div className="auto-note" key={i}><span className="muted">{i + 1}.</span><span>{n}</span><span className="tag green" style={{ marginLeft: 'auto' }}>자동</span></div>)}
    </div>
  );
  const attachments = (
    <AttachmentsEditor docs={docs} selected={data.attachments || []} readOnly={readOnly} quoteId={quoteBundle?.quote?.id} domain="SERVICE"
      onChange={(v) => set(['attachments'], v)} onUploaded={onDocUploaded} />
  );
  return (
    <>
      <div className="ed-top">
        <BasicInfoService ctx={ctx} />
        <div className="stack">
          <SummaryCard calc={calc} extra={FREE_SERVICE_TYPES.includes(data.serviceType) ? <div className="alert info" style={{ marginBottom: 6 }}>{data.serviceType}: 무상 처리 항목은 [무상]을 체크하면 금액이 차감됩니다.</div> : null} />
          <StatusCard quote={quoteBundle?.quote} versions={quoteBundle?.versions} ownerText={`${data.header.ownerName || '-'}${data.tech.engineer ? ` / 엔지니어 ${data.tech.engineer}` : ''}`} onChange={onStatus} />
        </div>
      </div>
      <EquipmentCard ctx={ctx} />
      <TechCard ctx={ctx} />
      <CostsCard ctx={ctx} />
      <section className="card" id="sec-notes">
        <Tabs value={tab} onChange={setTab} tabs={[
          { key: 'notes', label: '특이사항 / 기술지원 조건' },
          { key: 'attach', label: `첨부자료 (${(data.attachments || []).length})` },
          { key: 'send', label: '발송 설정' },
        ]} />
        <div className="card-b" style={{ paddingTop: 14 }}>
          {tab === 'notes' && (
            <div className="grid2">
              <div>
                <h4 style={{ marginBottom: 8 }}>특이사항</h4>
                <NotesEditor notes={data.notes || []} readOnly={readOnly} onChange={(v) => set(['notes'], v)} auto={auto} autoCount={autoNotes.length} />
              </div>
              <div>
                <h4 style={{ marginBottom: 8 }}>첨부자료 (현장 사진·점검 결과서·부품 자료·작업 범위 설명서)</h4>
                {attachments}
                <div className="alert info" style={{ marginTop: 12 }}>
                  <label className="row" style={{ gap: 6 }}>
                    <input type="checkbox" checked={Boolean(data.techDetail?.attach)} disabled={readOnly} onChange={(e) => set(['techDetail', 'attach'], e.target.checked)} data-testid="tech-detail" />
                    <b>기술지원 내역서 별도 첨부</b>
                  </label>
                  {recommended && !data.techDetail?.attach && <span className="tag amber">내용이 길어 첨부 권장</span>}
                </div>
              </div>
            </div>
          )}
          {tab === 'attach' && attachments}
          {tab === 'send' && <EmailPrefs data={data} set={set} readOnly={readOnly} />}
        </div>
      </section>
    </>
  );
}
