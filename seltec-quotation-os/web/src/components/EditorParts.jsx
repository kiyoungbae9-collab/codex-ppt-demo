import { useRef, useState } from 'react';
import { api, fileUrl } from '../api.js';
import { Card, Confirm, fileSize, fmtDate, Icon, Modal, MoneyInput, Tabs, useToast, won } from './ui.jsx';
import { todayIso } from '@shared/calc.js';
import { DOC_TYPES, QUOTE_STATUS } from '@shared/constants.js';

export function SummaryCard({ calc, extra }) {
  return (
    <Card title="견적 금액 요약" className="sum-card">
      {extra}
      <div className="line"><span>공급가액 (VAT 별도)</span><b data-testid="sum-supply">{won(calc.supply)} 원</b></div>
      <div className="line"><span>부가세 ({calc.vatRate}%)</span><b>{won(calc.vat)} 원</b></div>
      <div className="line total"><span>합계 <span className="small">(VAT 포함)</span></span><b data-testid="sum-total">{won(calc.total)} 원</b></div>
    </Card>
  );
}

const NEXT = {
  draft: ['review', 'cancelled'],
  review: ['draft', 'cancelled'],
  issued: ['sent', 'negotiating', 'won', 'lost', 'cancelled'],
  sent: ['negotiating', 'won', 'lost', 'cancelled'],
  negotiating: ['won', 'lost', 'cancelled'],
  won: ['won', 'negotiating'], // won → won : 수주 정보(수주일·금액·메모) 수정
  lost: ['negotiating'],
  cancelled: ['draft'],
};

export function StatusCard({ quote, versions = [], ownerText, onChange, extra }) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState(null);
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const status = quote?.status || 'draft';
  const s = QUOTE_STATUS[status];
  const today = todayIso();
  // 처음 발행한 날 — 수주일은 이 날 이후·오늘 이전만
  const firstIssued = versions.map((v) => fmtDate(v.issued_at)).filter(Boolean).sort()[0] || '';
  const editingWon = status === 'won' && target === 'won';
  const dateError = target === 'won' && (!date ? '수주일을 선택하세요.' : date > today ? '오늘보다 뒤 날짜는 선택할 수 없습니다.' : firstIssued && date < firstIssued ? `처음 발행한 날(${firstIssued})보다 앞설 수 없습니다.` : '');
  const pick = (k) => {
    setTarget(k);
    setOpen(false);
    if (k === 'won' && status === 'won') {
      setAmount(quote.won_amount ?? '');
      setDate(fmtDate(quote.won_at) || today);
      setNote(quote.closed_note || '');
    } else {
      setAmount('');
      setDate(today);
      setNote('');
    }
  };
  return (
    <Card title="견적 진행상태">
      <div style={{ position: 'relative' }}>
        <button className={`status-pill ${s.tone}`} onClick={() => quote && setOpen((x) => !x)} title={quote ? '상태 변경' : '저장 후 변경할 수 있습니다'} data-testid="status-pill">
          <Icon name="info" size={16} /> {s.label}
          <Icon name="chevronDown" size={16} style={{ marginLeft: 'auto' }} />
        </button>
        {open && (
          <div className="dropdown" style={{ left: 0, right: 0, top: 42 }} onMouseLeave={() => setOpen(false)}>
            {(NEXT[status] || []).map((k) => (
              <button key={k} onClick={() => pick(k)} data-testid={`status-to-${status === k ? 'edit-won' : k}`}>
                {status === 'won' && k === 'won' ? '✎ 수주 정보 수정 (수주일·금액)' : `→ ${QUOTE_STATUS[k].label}`}
              </button>
            ))}
          </div>
        )}
      </div>
      {status === 'won' && (
        <div className="won-info" data-testid="won-info">
          <div className="row"><span className="muted" style={{ width: 60 }}>수주일</span><b>{fmtDate(quote.won_at) || '-'}</b></div>
          <div className="row"><span className="muted" style={{ width: 60 }}>수주 금액</span><b>{won(quote.won_amount)}원</b></div>
          {quote.closed_note && <div className="row"><span className="muted" style={{ width: 60 }}>메모</span><span className="small">{quote.closed_note}</span></div>}
        </div>
      )}
      <div className="row" style={{ marginTop: 12 }}>
        <span className="muted" style={{ width: 60 }}>담당자</span>
        <span>{ownerText}</span>
      </div>
      {extra}
      {target && (
        <Confirm
          title={editingWon ? '수주 정보 수정' : `상태 변경: ${QUOTE_STATUS[target].label}`}
          onCancel={() => setTarget(null)}
          busy={busy}
          disabled={!!dateError}
          okLabel={editingWon ? '저장' : '확인'}
          onOk={async () => {
            if (dateError) return;
            setBusy(true);
            const ok = await onChange(target === 'won' ? { status: target, note, wonAmount: amount, wonDate: date } : { status: target, note });
            setBusy(false);
            if (ok !== false) setTarget(null);
          }}
        >
          {target === 'won' && (
            <div className="form wide" style={{ marginBottom: 10 }}>
              <label>수주일 (계약일)</label>
              <div>
                <input className="inp" type="date" value={date} min={firstIssued || undefined} max={today} onChange={(e) => setDate(e.target.value)} data-testid="won-date" />
                <div className={`small ${dateError ? 'err-text' : 'muted'}`} style={{ marginTop: 4 }}>
                  {dateError || '대시보드·보고서의 수주 실적은 이 날짜로 집계됩니다.'}
                </div>
              </div>
              <label>수주 금액</label>
              <MoneyInput value={amount} onChange={setAmount} placeholder="비우면 최종 발행 공급가액" data-testid="won-amount" />
            </div>
          )}
          <textarea className="inp" placeholder={target === 'won' ? '메모 (계약 내용 등)' : '메모 (협상 결과, 실주 사유 등)'} value={note} onChange={(e) => setNote(e.target.value)} />
        </Confirm>
      )}
    </Card>
  );
}

export function NotesEditor({ notes, onChange, readOnly, onLoadDefaults, auto, autoCount = 0 }) {
  const list = notes.length ? notes : [''];
  const set = (i, v) => onChange(list.map((n, j) => (j === i ? v : n)));
  return (
    <div className="stack" style={{ gap: 8 }}>
      {auto}
      <div className="notes-list">
        {list.map((n, i) => (
          <div className="n" key={i}>
            <span className="i">{i + 1 + autoCount}.</span>
            <input className="inp" value={n} readOnly={readOnly} placeholder="특이사항 입력" onChange={(e) => set(i, e.target.value)} />
            {!readOnly && (
              <button className="btn ghost sm" title="삭제" onClick={() => onChange(list.filter((_, j) => j !== i))}>
                <Icon name="x" size={14} />
              </button>
            )}
          </div>
        ))}
      </div>
      {!readOnly && (
        <div className="row">
          <button className="btn sm" onClick={() => onChange([...list.filter((x, i) => x || i < list.length - 1), ''])}><Icon name="plus" size={14} />항목 추가</button>
          {onLoadDefaults && <button className="btn sm" onClick={onLoadDefaults}><Icon name="refresh" size={14} />기본 특이사항 불러오기</button>}
        </div>
      )}
    </div>
  );
}

/** 첨부자료 선택 (문서 라이브러리 + 견적 전용 업로드) */
export function AttachmentsEditor({ docs, selected, onChange, readOnly, quoteId, domain, onUploaded, uploadTypes }) {
  const [picker, setPicker] = useState(false);
  const chosen = selected.map((id) => docs.find((d) => d.id === id)).filter(Boolean);
  return (
    <div>
      <div className="attach-list">
        {chosen.map((d) => (
          <div className="a" key={d.id}>
            <Icon name="pdf" className="pdf-ico" />
            <a className="nm" href={fileUrl(d.file_id)} target="_blank" rel="noreferrer" title={d.original_name}>{d.original_name}</a>
            <span className="muted small nowrap">{DOC_TYPES[d.doc_type]?.label} · {fileSize(d.size)}</span>
            {!readOnly && (
              <button className="btn ghost sm" title="첨부 해제" onClick={() => onChange(selected.filter((x) => x !== d.id))}>
                <Icon name="trash" size={15} />
              </button>
            )}
          </div>
        ))}
        {!chosen.length && <div className="muted small" style={{ padding: '8px 2px' }}>선택된 첨부자료가 없습니다.</div>}
      </div>
      {!readOnly && (
        <button className="btn sm" style={{ marginTop: 8 }} onClick={() => setPicker(true)}><Icon name="plus" size={14} />첨부자료 추가</button>
      )}
      {picker && (
        <DocPicker docs={docs} selected={selected} domain={domain} quoteId={quoteId} uploadTypes={uploadTypes}
          onClose={() => setPicker(false)}
          onToggle={(id) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])}
          onUploaded={(doc) => { onUploaded?.(doc); onChange([...selected, doc.id]); }} />
      )}
    </div>
  );
}

function DocPicker({ docs, selected, domain, quoteId, onClose, onToggle, onUploaded, uploadTypes }) {
  const toast = useToast();
  const fileRef = useRef(null);
  const types = uploadTypes || (domain === 'SERVICE' ? ['site_photo', 'inspection_report', 'part_doc', 'work_scope', 'other'] : ['brochure', 'spec', 'company', 'other']);
  const [docType, setDocType] = useState(types[0]);
  const [tab, setTab] = useState('lib');
  const [busy, setBusy] = useState(false);
  const shown = docs.filter((d) => (tab === 'quote' ? d.quote_id === quoteId : !d.quote_id));
  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const doc = await api.upload('/api/documents', { docType, domain, quoteId: tab === 'quote' ? quoteId : undefined, title: file.name.replace(/\.[^.]+$/, '') }, file);
      toast('업로드했습니다.', 'ok');
      onUploaded(doc);
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  return (
    <Modal title="첨부자료 선택" onClose={onClose} size="lg" footer={<button className="btn primary" onClick={onClose}>완료</button>}>
      <Tabs tabs={[{ key: 'lib', label: '자료실 (브로셔·기술자료)' }, { key: 'quote', label: domain === 'SERVICE' ? '이 견적 현장자료' : '이 견적 전용 자료' }]} value={tab} onChange={setTab} />
      <div className="filters" style={{ marginTop: 12 }}>
        <select className="inp" value={docType} onChange={(e) => setDocType(e.target.value)}>
          {types.map((t) => <option key={t} value={t}>{DOC_TYPES[t].label}</option>)}
        </select>
        <input ref={fileRef} type="file" style={{ display: 'none' }} onChange={(e) => upload(e.target.files?.[0])} />
        <button className="btn" disabled={busy || (tab === 'quote' && !quoteId)} onClick={() => fileRef.current?.click()}>
          {busy ? <span className="spin" /> : <Icon name="clip" size={15} />} 파일 업로드
        </button>
        {tab === 'quote' && !quoteId && <span className="hint">견적을 먼저 임시저장하면 이 견적 전용 자료를 올릴 수 있습니다.</span>}
      </div>
      <table className="tbl">
        <thead><tr><th style={{ width: 40 }} /><th>자료명</th><th>종류</th><th>관련 품목</th><th className="num">크기</th></tr></thead>
        <tbody>
          {shown.map((d) => (
            <tr key={d.id} className="click" onClick={() => onToggle(d.id)}>
              <td className="c"><input type="checkbox" readOnly checked={selected.includes(d.id)} /></td>
              <td>{d.original_name}</td>
              <td>{DOC_TYPES[d.doc_type]?.label}</td>
              <td className="small">{d.item_name || ''}</td>
              <td className="num small">{fileSize(d.size)}</td>
            </tr>
          ))}
          {!shown.length && <tr><td colSpan={5} className="c muted" style={{ padding: 20 }}>자료가 없습니다. 파일을 업로드하세요.</td></tr>}
        </tbody>
      </table>
    </Modal>
  );
}

export function EmailPrefs({ data, set, readOnly }) {
  const p = data.emailPrefs || {};
  return (
    <div className="form wide">
      <label>수신 담당자</label>
      <input className="inp" readOnly value={[data.header.contactName, data.header.contactTitle].filter(Boolean).join(' ')} placeholder="기본정보에서 입력" />
      <label>수신 이메일</label>
      <input className="inp" value={data.header.contactEmail} readOnly={readOnly} onChange={(e) => set(['header', 'contactEmail'], e.target.value)} placeholder="customer@example.com" />
      <label>참조 (CC)</label>
      <input className="inp" value={p.cc || ''} readOnly={readOnly} onChange={(e) => set(['emailPrefs', 'cc'], e.target.value)} placeholder="쉼표로 구분" />
      <label>숨은참조 (BCC)</label>
      <input className="inp" value={p.bcc || ''} readOnly={readOnly} onChange={(e) => set(['emailPrefs', 'bcc'], e.target.value)} placeholder="쉼표로 구분" />
      <label>추가 안내 문구</label>
      <textarea className="inp" rows={4} value={p.intro || ''} readOnly={readOnly} onChange={(e) => set(['emailPrefs', 'intro'], e.target.value)} placeholder="이메일 인사말 다음에 들어갈 문구 (선택, AI 지원의 [이메일 문구]로 채울 수 있음)" />
    </div>
  );
}
