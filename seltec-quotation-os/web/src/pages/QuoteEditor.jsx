import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError, fileUrl, withFileToken } from '../api.js';
import { navigate } from '../router.js';
import { useApp } from '../App.jsx';
import { Confirm, ErrorBox, fmtDateTime, Icon, Modal, Seg, Spinner, StatusBadge, useToast, won } from '../components/ui.jsx';
import ProductForm from '../components/ProductForm.jsx';
import ServiceForm, { historyFromTickets } from '../components/ServiceForm.jsx';
import RightPanel from '../components/RightPanel.jsx';
import EmailComposer from '../components/EmailComposer.jsx';
import { computeQuote, todayIso } from '@shared/calc.js';
import { REVISION_TYPES } from '@shared/constants.js';

const uid = () => Math.random().toString(36).slice(2, 10);

function setIn(obj, path, value) {
  if (!path.length) return value;
  const [k, ...rest] = path;
  const base = Array.isArray(obj) ? [...obj] : { ...(obj || {}) };
  base[k] = setIn(base[k], rest, value);
  return base;
}

export function emptyData(type, d = {}) {
  const header = {
    customerId: null, customerName: '', contactId: null, contactName: '', contactTitle: '', contactDept: '', contactEmail: '',
    projectId: null, projectName: '', quoteDate: todayIso(), validity: d.validity || '', delivery: d.delivery || '', paymentTerms: d.paymentTerms || '',
    ownerName: d.ownerName || '', ownerEmail: d.ownerEmail || '', ownerPhone: d.ownerPhone || '', customSpec: '',
  };
  const base = { businessType: type, header, notes: [], attachments: [], extraDiscount: '', extraDiscountLabel: '', requirements: '', internalMemo: '', emailPrefs: { cc: '', bcc: '', intro: '' } };
  if (type === 'PRODUCT') return { ...base, groups: [] };
  Object.assign(header, { siteId: null, siteName: '', siteAddress: '', asTicketId: null, asReceiptNo: '' });
  return {
    ...base,
    serviceType: '유상 AS',
    equipment: { equipmentId: null, model: '', serialNo: '', installDate: '', warrantyEnd: '', warrantyApplied: false, warrantyNote: '' },
    history: [],
    tech: { request: '', symptom: '', cause: '', causeConfirmed: false, inspection: '', workScope: '', partsNote: '', workHours: '', visitDate: '', engineer: '' },
    costs: [],
    autoNoteFlags: { equipment: true, scope: true, conditions: true, detail: true },
    techDetail: { attach: false },
  };
}

/** AS 접수 → 견적 데이터 반영 */
function fromTicket(d, t) {
  const inWarranty = Boolean(t.warranty_end && t.warranty_end >= (d.header.quoteDate || todayIso()));
  return {
    ...d,
    serviceType: t.service_type || d.serviceType,
    header: {
      ...d.header,
      customerId: t.customer_id, customerName: t.customer_name,
      contactId: t.contact_id || null, contactName: t.contact_name || '', contactTitle: t.contact_title || '', contactDept: t.contact_dept || '', contactEmail: t.contact_email || d.header.contactEmail,
      siteId: t.site_id || null, siteName: t.site_name || '', siteAddress: t.site_address || '',
      asTicketId: t.id, asReceiptNo: t.receipt_no,
    },
    equipment: t.equipment_id
      ? { ...d.equipment, equipmentId: t.equipment_id, model: t.model || '', serialNo: t.serial_no || '', installDate: t.install_date || '', warrantyEnd: t.warranty_end || '', warrantyApplied: inWarranty }
      : d.equipment,
    history: historyFromTickets(t.history || []),
    tech: { ...d.tech, request: t.request || d.tech.request, symptom: t.symptom || d.tech.symptom, engineer: t.engineer || d.tech.engineer, visitDate: t.visit_date || d.tech.visitDate },
  };
}

const STEPS = (type) => [
  { n: 1, label: '기본정보', target: 'sec-basic' },
  { n: 2, label: type === 'SERVICE' ? '기술지원 및 비용' : '제품 및 견적', target: type === 'SERVICE' ? 'sec-tech' : 'sec-items' },
  { n: 3, label: '특이사항/첨부', target: 'sec-notes' },
  { n: 4, label: '검토 및 발행', target: null },
];

export default function QuoteEditor({ businessType: typeProp, quoteId, query = {} }) {
  const { user, setMode, settings } = useApp();
  const toast = useToast();
  const [bundle, setBundle] = useState(null);
  const [versionId, setVersionId] = useState(null);
  const [data, setData] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState(null);
  const [previewNo, setPreviewNo] = useState('');
  const [customers, setCustomers] = useState([]);
  const [customer, setCustomer] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [docs, setDocs] = useState([]);
  const [users, setUsers] = useState([]);
  const [busy, setBusy] = useState('');
  const [review, setReview] = useState(null); // { errors, warnings }
  const [confirmed, setConfirmed] = useState(false);
  const [issuedDone, setIssuedDone] = useState(null);
  const [emailFor, setEmailFor] = useState(null);
  const [newVer, setNewVer] = useState(null);
  const [pendingVersion, setPendingVersion] = useState(null);
  const [conflict, setConflict] = useState(null); // 다른 사람이 먼저 저장한 경우 { message }
  const [previewLink, setPreviewLink] = useState(''); // 핸드폰: 미리보기 PDF 를 직접 눌러 여는 주소

  const type = bundle?.quote?.business_type || typeProp || 'PRODUCT';
  const version = bundle?.versions.find((v) => v.id === versionId) || null;
  const readOnly = version?.status === 'issued';
  const canIssue = ['manager', 'admin'].includes(user.role);
  const vatRate = settings?.quote?.vatRate ?? 10;

  // ── 초기 로드 ──
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (quoteId) {
          const b = await api.get(`/api/quotes/${quoteId}`);
          if (!alive) return;
          const v = b.versions.find((x) => x.id === Number(query.v)) || b.versions[b.versions.length - 1];
          setBundle(b);
          setVersionId(v.id);
          setData(v.data);
          setMode(b.quote.business_type);
          const done = b.versions.find((x) => x.id === Number(query.done) && x.status === 'issued');
          if (done) {
            setIssuedDone(done);
            window.history.replaceState(null, '', `#/quotes/${b.quote.id}`);
          }
        } else {
          const [defaults, next] = await Promise.all([api.get(`/api/quotes/defaults?type=${typeProp}`), api.get(`/api/quotes/next-number?type=${typeProp}`)]);
          let d = emptyData(typeProp, defaults);
          if (query.copy) {
            const src = await api.get(`/api/quotes/${query.copy}`);
            const sv = src.versions[src.versions.length - 1].data;
            d = { ...sv, header: { ...sv.header, quoteDate: todayIso(), ownerName: defaults.ownerName, ownerEmail: defaults.ownerEmail, asTicketId: null, asReceiptNo: '' } };
            delete d.companySnapshot;
            delete d.vatRate;
            toast(`${src.quote.quote_no} 내용을 복사했습니다. 저장하면 새 견적번호가 발급됩니다.`, 'ok');
          }
          if (query.ticket && typeProp === 'SERVICE') d = fromTicket(d, await api.get(`/api/as-tickets/${query.ticket}`));
          if (query.customer) {
            const c = await api.get(`/api/customers/${query.customer}`);
            const pc = c.contacts[0];
            d = { ...d, header: { ...d.header, customerId: c.id, customerName: c.name, contactId: pc?.id || null, contactName: pc?.name || '', contactTitle: pc?.title || '', contactEmail: pc?.email || '' } };
          }
          if (query.equipment && typeProp === 'SERVICE') {
            const e = await api.get(`/api/equipment/${query.equipment}`);
            d = {
              ...d,
              header: { ...d.header, siteId: e.site_id || null, siteName: e.site_name || '', siteAddress: e.site_address || '' },
              equipment: { ...d.equipment, equipmentId: e.id, model: e.model, serialNo: e.serial_no || '', installDate: e.install_date || '', warrantyEnd: e.warranty_end || '', warrantyApplied: Boolean(e.warranty_end && e.warranty_end >= todayIso()) },
              history: historyFromTickets(e.history),
            };
          }
          if (!alive) return;
          setPreviewNo(next.quoteNo);
          setData(d);
          setMode(typeProp);
        }
      } catch (e) {
        if (alive) setError(e);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteId, typeProp]);

  useEffect(() => {
    api.get('/api/customers').then(setCustomers).catch(() => {});
    api.get('/api/users').then(setUsers).catch(() => {});
  }, []);
  useEffect(() => {
    api.get(`/api/items?domain=${type}`).then(setCatalog).catch(() => {});
  }, [type]);

  const loadDocs = useCallback(async () => {
    const lib = await api.get(`/api/documents?domain=${type}&library=1`).catch(() => []);
    const own = bundle?.quote?.id ? await api.get(`/api/documents?quoteId=${bundle.quote.id}`).catch(() => []) : [];
    setDocs([...own, ...lib.filter((d) => !own.some((o) => o.id === d.id))]);
  }, [type, bundle?.quote?.id]);
  useEffect(() => {
    loadDocs();
  }, [loadDocs]);

  const customerId = data?.header?.customerId;
  const reloadCustomer = useCallback(() => {
    if (!customerId) return setCustomer(null);
    api.get(`/api/customers/${customerId}`).then(setCustomer).catch(() => setCustomer(null));
  }, [customerId]);
  useEffect(() => {
    reloadCustomer();
  }, [reloadCustomer]);

  useEffect(() => {
    const on = (e) => {
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', on);
    return () => window.removeEventListener('beforeunload', on);
  }, [dirty]);

  // ── 편집 ──
  const set = useCallback((path, value) => {
    setData((d) => setIn(d, path, value));
    setDirty(true);
  }, []);
  const update = useCallback((fn) => {
    setData((d) => fn(d));
    setDirty(true);
  }, []);
  const calc = useMemo(() => (data ? computeQuote(data, data.vatRate ?? vatRate) : null), [data, vatRate]);

  const applyBundle = (b, vid) => {
    setBundle(b);
    const v = b.versions.find((x) => x.id === vid) || b.versions[b.versions.length - 1];
    setVersionId(v.id);
    setData(v.data);
    setDirty(false);
    return { b, v };
  };

  const save = async ({ quiet, nav = true, force = false } = {}) => {
    setBusy('save');
    try {
      if (!bundle) {
        const b = await api.post('/api/quotes', { businessType: type, data });
        applyBundle(b, b.versions[0].id);
        setDirty(false);
        if (!quiet) toast(`${b.quote.quote_no} 견적을 저장했습니다.`, 'ok');
        if (nav) navigate(`/quotes/${b.quote.id}`, { replace: true });
        return { b, v: b.versions[0], created: true };
      }
      const b = await api.put(`/api/quotes/${bundle.quote.id}/versions/${versionId}`, { data, baseUpdatedAt: force ? undefined : version?.updated_at });
      const r = applyBundle(b, versionId);
      setConflict(null);
      if (!quiet) toast(force ? '내 내용으로 저장했습니다.' : '임시저장했습니다.', 'ok');
      reloadCustomer();
      return r;
    } catch (e) {
      if (e.code === 'VERSION_CONFLICT') setConflict({ message: e.message });
      else toast(e.message, 'err');
      throw e;
    } finally {
      setBusy('');
    }
  };

  useEffect(() => {
    const on = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!readOnly && data) save().catch(() => {});
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  const previewPdf = async (doc = 'quote') => {
    setBusy('preview');
    try {
      const r = await api.post(`/api/quotes/preview-pdf?link=1${doc === 'detail' ? '&doc=detail' : ''}`, { businessType: type, data, quoteNo: bundle?.quote?.quote_no || previewNo, versionLabel: version?.label || 'V1.0' });
      const url = withFileToken(r.url);
      // 핸드폰은 기다린 뒤 여는 새 창을 막으므로 [PDF 열기]를 직접 누르게 한다. PC 는 바로 열고, 막히면 같은 안내.
      const phone = window.matchMedia('(max-width: 760px), (pointer: coarse)').matches;
      if (phone || !window.open(url, '_blank')) setPreviewLink(url);
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      setBusy('');
    }
  };

  const openReview = async () => {
    try {
      const r = await api.post('/api/quotes/validate', { businessType: type, data });
      setConfirmed(false);
      setReview(r);
    } catch (e) {
      toast(e.message, 'err');
    }
  };

  const issue = async () => {
    setBusy('issue');
    let saved = null;
    try {
      saved = dirty || !bundle ? await save({ quiet: true, nav: false }) : { b: bundle, v: version };
      const b = await api.post(`/api/quotes/${saved.b.quote.id}/versions/${saved.v.id}/issue`, { confirmWarnings: true, baseUpdatedAt: saved.v.updated_at });
      if (saved.created) return navigate(`/quotes/${b.quote.id}?done=${saved.v.id}`, { replace: true });
      const { v } = applyBundle(b, saved.v.id);
      setReview(null);
      setIssuedDone(v);
      toast(`${b.quote.quote_no} ${v.label} 공식 발행 완료`, 'ok');
    } catch (e) {
      if (e.code === 'VERSION_CONFLICT') {
        setReview(null);
        setConflict({ message: e.message });
      } else {
        if (e instanceof ApiError && e.details?.errors) setReview(e.details);
        toast(e.message, 'err');
      }
      if (saved?.created) navigate(`/quotes/${saved.b.quote.id}`, { replace: true });
    } finally {
      setBusy('');
    }
  };

  const requestReview = async () => {
    setBusy('review');
    try {
      const saved = dirty || !bundle ? await save({ quiet: true, nav: false }) : { b: bundle, v: version };
      const b = await api.post(`/api/quotes/${saved.b.quote.id}/versions/${saved.v.id}/review`, {});
      toast('승인권자에게 검토를 요청했습니다.', 'ok');
      if (saved.created) return navigate(`/quotes/${b.quote.id}`, { replace: true });
      applyBundle(b, saved.v.id);
      setReview(null);
    } catch (e) {
      if (e.code === 'VERSION_CONFLICT') setReview(null);
      else toast(e.message, 'err');
    } finally {
      setBusy('');
    }
  };

  const reloadLatest = async () => {
    try {
      const b = await api.get(`/api/quotes/${bundle.quote.id}`);
      applyBundle(b, versionId);
      setConflict(null);
      toast('최신 내용을 불러왔습니다.', 'ok');
    } catch (e) {
      toast(e.message, 'err');
    }
  };

  const createVersion = async () => {
    try {
      const b = await api.post(`/api/quotes/${bundle.quote.id}/versions`, { revisionType: newVer.type, changeNote: newVer.note });
      applyBundle(b, b.versions[b.versions.length - 1].id);
      setNewVer(null);
      toast(`${b.versions[b.versions.length - 1].label} (${newVer.type}) 버전을 만들었습니다. 수정 후 발행하세요.`, 'ok');
    } catch (e) {
      toast(e.message, 'err');
    }
  };

  const onStatus = async (body) => {
    if (!bundle) return toast('먼저 저장하세요.', 'err');
    try {
      const editWon = bundle.quote.status === 'won' && body.status === 'won';
      const b = await api.post(`/api/quotes/${bundle.quote.id}/status`, body);
      setBundle(b);
      toast(editWon ? '수주 정보를 고쳤습니다.' : '상태를 변경했습니다.', 'ok');
      return true;
    } catch (e) {
      toast(e.message, 'err');
      return false;
    }
  };

  const onComment = async (body) => {
    try {
      setBundle(await api.post(`/api/quotes/${bundle.quote.id}/comments`, body));
    } catch (e) {
      toast(e.message, 'err');
    }
  };

  const selectVersion = (id) => {
    if (id === versionId) return;
    if (dirty) return setPendingVersion(id);
    const v = bundle.versions.find((x) => x.id === id);
    setVersionId(id);
    setData(v.data);
  };

  const applyTicket = async (ticketId) => {
    if (!ticketId) return update((d) => ({ ...d, header: { ...d.header, asTicketId: null, asReceiptNo: '' } }));
    const t = await api.get(`/api/as-tickets/${ticketId}`);
    update((d) => fromTicket(d, t));
    toast(`${t.receipt_no} 접수 내용을 반영했습니다.`, 'ok');
  };

  const aiApply = {
    setField: (path, value) => set(path, value),
    addGroup: (l) => update((d) => ({ ...d, groups: [...(d.groups || []), { id: l.id || uid(), itemId: l.itemId, name: l.name, spec: l.spec || 'SET', qty: l.qty || 1, unitPrice: l.unitPrice, priceSource: l.priceSource, priceVersionId: l.priceVersionId, note: '', children: [] }] })),
    addChild: (parentId, l) =>
      update((d) => {
        const gs = d.groups || [];
        const target = gs.find((g) => g.id === parentId) || gs[gs.length - 1];
        if (!target) return d;
        const line = { id: l.id || uid(), kind: l.kind || 'option', itemId: l.itemId, name: l.name, spec: l.spec || '', qty: l.qty || 1, unitPrice: l.unitPrice, priceSource: l.priceSource, priceVersionId: l.priceVersionId, note: '' };
        return { ...d, groups: gs.map((g) => (g.id === target.id ? { ...g, children: [...g.children, line] } : g)) };
      }),
    addCost: (l) => update((d) => ({ ...d, costs: [...(d.costs || []), { id: l.id || uid(), category: l.category || 'parts', itemId: l.itemId, name: l.name, spec: l.spec || '', qty: l.qty || 1, unitPrice: l.unitPrice, priceSource: l.priceSource, priceVersionId: l.priceVersionId, note: '', covered: false }] })),
  };

  if (error) return <ErrorBox error={error} />;
  if (!data || !calc) return <Spinner />;

  const quoteNoText = bundle ? bundle.quote.quote_no : previewNo;
  const ctx = {
    data, set, update, readOnly, calc, quoteBundle: bundle, docs, catalog, customers, customer, users,
    quoteNoText, versions: bundle?.versions || [], versionId, onSelectVersion: selectVersion, onStatus, applyTicket,
    onDocUploaded: () => loadDocs(),
  };
  const steps = STEPS(type);
  const done = {
    1: Boolean(data.header.customerName),
    2: type === 'SERVICE' ? Boolean(data.equipment.model && (data.costs || []).length) : Boolean((data.groups || []).length),
    3: Boolean((data.notes || []).length || (data.attachments || []).length),
    4: readOnly,
  };
  const goStep = (s) => {
    if (s.target) document.getElementById(s.target)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else if (!readOnly) openReview();
  };
  const latest = bundle?.versions[bundle.versions.length - 1];

  return (
    <div className="editor">
      <div className="ed-head">
        <div className="ed-title">
          <Icon name="file" size={26} className="doc-ico" />
          {type === 'SERVICE' ? 'AS 견적서 작성' : '견적서 작성'}
          {bundle && <StatusBadge status={bundle.quote.status} />}
        </div>
        <div className="stepper">
          {steps.map((s, i) => (
            <span key={s.n} style={{ display: 'contents' }}>
              {i > 0 && <Icon name="chevronRight" size={16} className="arrow" />}
              <span className={`st ${done[s.n] ? 'done' : ''} ${(!readOnly && s.n === 1) || (readOnly && s.n === 4) ? 'on' : ''}`} onClick={() => goStep(s)}>
                <span className="n">{done[s.n] && s.n !== 1 ? <Icon name="check" size={14} /> : s.n}</span>
                {s.label}
              </span>
            </span>
          ))}
        </div>
        <div className="ed-actions">
          {!readOnly && (
            <>
              <button className="btn" onClick={() => save().catch(() => {})} disabled={Boolean(busy)} data-testid="btn-save" data-enter-save>
                {busy === 'save' ? <span className="spin" /> : <Icon name="save" size={16} />} 임시저장
              </button>
              <button className="btn" onClick={() => previewPdf()} disabled={Boolean(busy)} data-testid="btn-preview">
                {busy === 'preview' ? <span className="spin" /> : <Icon name="eye" size={16} />} 미리보기
              </button>
              <button className="btn primary" onClick={openReview} disabled={Boolean(busy)} data-testid="btn-issue">
                <Icon name="check" size={16} /> {canIssue ? '승인 및 발행' : '검토 요청'}
              </button>
            </>
          )}
          {readOnly && (
            <>
              <a className="btn" href={fileUrl(version.pdf_file_id, true)} data-testid="btn-download"><Icon name="download" size={16} />PDF 다운로드</a>
              <button className="btn" onClick={() => setEmailFor(version.id)} data-testid="btn-email"><Icon name="mail" size={16} />이메일 발송</button>
              {latest?.status === 'issued' ? (
                <button className="btn primary" onClick={() => setNewVer({ type: '가격 협상', note: '' })} data-testid="btn-newver"><Icon name="plus" size={16} />새 버전 만들기</button>
              ) : (
                <button className="btn primary" onClick={() => selectVersion(latest.id)}><Icon name="edit" size={16} />작성 중인 {latest.label}로 이동</button>
              )}
            </>
          )}
        </div>
      </div>

      {readOnly && (
        <div className="readonly-banner" style={{ marginBottom: 12 }} data-testid="readonly-banner">
          <Icon name="check" size={16} />
          <span><b>{version.label} ({version.revision_type})</b> — {fmtDateTime(version.issued_at)} {version.issued_by_name} 공식 발행. 발행본은 수정·덮어쓰기할 수 없으며, 변경이 필요하면 새 버전을 만드세요.</span>
          <span className="muted small" style={{ marginLeft: 'auto' }} title={version.pdf_sha256}>PDF SHA-256 {String(version.pdf_sha256 || '').slice(0, 12)}…</span>
        </div>
      )}
      {!readOnly && bundle?.quote.status === 'review' && (
        <div className="alert info" style={{ marginBottom: 12 }}><Icon name="info" size={16} /> 승인 요청된 견적입니다. {canIssue ? '내용을 확인한 뒤 [승인 및 발행]을 누르세요.' : '승인권자의 발행을 기다리는 중입니다.'}</div>
      )}

      <div className="ed-grid">
        <div className="ed-center" data-enter-scope>{type === 'SERVICE' ? <ServiceForm ctx={ctx} /> : <ProductForm ctx={ctx} />}</div>
        <RightPanel
          businessType={type} data={data} bundle={bundle} version={version} quoteNoText={bundle ? bundle.quote.quote_no : previewNo}
          company={settings?.company} vatRate={vatRate} minRows={settings?.quote?.minRows} docs={docs} readOnly={readOnly}
          onComment={onComment} onPreviewPdf={previewPdf} aiApply={aiApply}
        />
      </div>

      {review && (
        <Modal
          title={canIssue ? '검토 및 공식 발행' : '검토 요청'}
          onClose={() => setReview(null)}
          footer={
            <>
              <button className="btn" onClick={() => setReview(null)}>닫기</button>
              {canIssue ? (
                <>
                  <button className="btn" onClick={requestReview} disabled={Boolean(busy)}>검토 요청만</button>
                  <button className="btn primary" disabled={Boolean(busy) || review.errors.length > 0 || (review.warnings.length > 0 && !confirmed)} onClick={issue} data-testid="btn-issue-confirm">
                    {busy === 'issue' && <span className="spin" />} 승인 및 발행
                  </button>
                </>
              ) : (
                <button className="btn primary" disabled={Boolean(busy) || review.errors.length > 0} onClick={requestReview}>검토 요청</button>
              )}
            </>
          }
        >
          <dl className="dl" style={{ marginBottom: 14 }}>
            <dt>견적번호</dt><dd>{quoteNoText} · {version?.label || 'V1.0'} ({version?.revision_type || '최초 견적'})</dd>
            <dt>고객사</dt><dd>{data.header.customerName || '-'} {data.header.contactName && `/ ${data.header.contactName}`}</dd>
            <dt>공급가액</dt><dd>{won(calc.supply)} 원 (VAT {won(calc.vat)} 원)</dd>
            <dt>합계</dt><dd><b>{won(calc.total)} 원</b></dd>
          </dl>
          {review.errors.length > 0 && (
            <div className="alert err" style={{ marginBottom: 10, display: 'block' }}>
              <b>발행할 수 없습니다 — 아래 항목을 수정하세요.</b>
              <ul className="issue-list">{review.errors.map((m) => <li key={m}>{m}</li>)}</ul>
            </div>
          )}
          {review.warnings.length > 0 && (
            <div className="alert warn" style={{ marginBottom: 10, display: 'block' }}>
              <b>확인이 필요한 항목</b>
              <ul className="issue-list">{review.warnings.map((m) => <li key={m}>{m}</li>)}</ul>
              {canIssue && !review.errors.length && (
                <label className="row" style={{ marginTop: 8 }}>
                  <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} data-testid="confirm-warnings" /> 위 내용을 확인했으며 이대로 발행합니다.
                </label>
              )}
            </div>
          )}
          {!review.errors.length && !review.warnings.length && <div className="alert ok" style={{ marginBottom: 10 }}><Icon name="check" size={16} /> 검토 결과 문제가 없습니다.</div>}
          {canIssue && <p className="muted small">공식 발행하면 PDF와 견적 데이터가 고객사/업무/프로젝트/견적번호/버전 폴더에 보관되며, 이후 이 버전은 수정할 수 없습니다.</p>}
        </Modal>
      )}

      {issuedDone && (
        <Modal title="공식 발행 완료" onClose={() => setIssuedDone(null)} footer={
          <>
            <a className="btn" href={fileUrl(issuedDone.pdf_file_id)} target="_blank" rel="noreferrer"><Icon name="pdf" size={15} />PDF 열기</a>
            <button className="btn primary" onClick={() => { setEmailFor(issuedDone.id); setIssuedDone(null); }}><Icon name="mail" size={15} />이메일 발송</button>
          </>
        }>
          <p><b>{bundle.quote.quote_no} {issuedDone.label}</b> 견적서를 발행했습니다.</p>
          <p className="muted small">SHA-256: {issuedDone.pdf_sha256}</p>
        </Modal>
      )}

      {emailFor && (
        <EmailComposer quoteId={bundle.quote.id} versionId={emailFor} onClose={() => setEmailFor(null)}
          onDone={() => api.get(`/api/quotes/${bundle.quote.id}`).then(setBundle).catch(() => {})} />
      )}

      {newVer && (
        <Confirm title="새 버전 만들기" onCancel={() => setNewVer(null)} onOk={createVersion} okLabel="만들기">
          <p className="muted small" style={{ marginTop: 0 }}>최신 발행본({latest?.label})을 복사해 새 버전을 만듭니다. 기존 발행본은 그대로 보존됩니다.</p>
          <div className="form wide">
            <label>버전 구분</label>
            <Seg options={REVISION_TYPES.filter((r) => r !== '최초 견적')} value={newVer.type} onChange={(v) => setNewVer({ ...newVer, type: v })} />
            <label>변경 사유</label>
            <input className="inp" value={newVer.note} onChange={(e) => setNewVer({ ...newVer, note: e.target.value })} placeholder="예: 고객 요청으로 수량 변경, 가격 조정" />
          </div>
        </Confirm>
      )}

      {previewLink && (
        <Modal title="미리보기 PDF" onClose={() => setPreviewLink('')} footer={
          <>
            <button className="btn" onClick={() => setPreviewLink('')}>닫기</button>
            <a className="btn primary" href={previewLink} target="_blank" rel="noreferrer" onClick={() => setTimeout(() => setPreviewLink(''), 300)} data-testid="preview-open"><Icon name="pdf" size={15} />PDF 열기</a>
          </>
        }>
          <p style={{ marginTop: 0 }}>미리보기 PDF가 준비됐습니다. [PDF 열기]를 누르세요.</p>
          <p className="muted small">미리보기는 저장되지 않으며 10분 뒤 사라집니다. 공식 문서는 [승인 및 발행] 후의 PDF입니다.</p>
        </Modal>
      )}

      {conflict && (
        <Modal title="다른 사람이 먼저 저장했습니다" onClose={() => setConflict(null)} footer={
          <>
            <button className="btn" onClick={() => setConflict(null)}>닫기</button>
            <button className="btn" onClick={() => save({ force: true }).catch(() => {})} disabled={Boolean(busy)} data-testid="btn-conflict-overwrite">내 내용으로 덮어쓰기</button>
            <button className="btn primary" onClick={reloadLatest} data-testid="btn-conflict-reload">최신 내용 불러오기</button>
          </>
        }>
          <p style={{ marginTop: 0 }}>{conflict.message}</p>
          <p className="muted small">[최신 내용 불러오기]를 누르면 지금 화면에서 고친 내용은 사라집니다. 고친 내용이 중요하면 [내 내용으로 덮어쓰기]를 누르세요. 저장 기록은 견적 이력에 남습니다.</p>
        </Modal>
      )}

      {pendingVersion && (
        <Confirm title="저장하지 않은 변경" onCancel={() => setPendingVersion(null)} danger okLabel="변경 버리고 이동"
          onOk={() => { const v = bundle.versions.find((x) => x.id === pendingVersion); setVersionId(v.id); setData(v.data); setDirty(false); setPendingVersion(null); }}>
          저장하지 않은 변경 사항이 있습니다. 다른 버전으로 이동하면 변경 내용이 사라집니다.
        </Confirm>
      )}
    </div>
  );
}
