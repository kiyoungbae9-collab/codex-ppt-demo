import { useState } from 'react';
import { fileUrl } from '../api.js';
import { fileSize, fmtDateTime, Icon, StatusBadge, useToast, won } from './ui.jsx';
import QuotePreview from './QuotePreview.jsx';
import AiPanel from './AiPanel.jsx';
import { DOC_TYPES } from '@shared/constants.js';

const KIND = { comment: ['내부 코멘트', 'gray'], negotiation: ['협상 내용', 'amber'], customer: ['고객 요청', 'blue'] };

export default function RightPanel({ businessType, data, bundle, version, quoteNoText, company, vatRate, minRows, docs, readOnly, onComment, onPreviewPdf, aiApply }) {
  const toast = useToast();
  const [tab, setTab] = useState('preview');
  const [doc, setDoc] = useState('quote');
  const [comment, setComment] = useState('');
  const [kind, setKind] = useState('negotiation');
  const attachments = (data.attachments || []).map((id) => docs.find((d) => d.id === id)).filter(Boolean);
  const issuedPdfs = (bundle?.versions || []).filter((v) => v.pdf_file_id);
  const hasDetail = businessType === 'SERVICE' && data.techDetail?.attach;
  const label = version?.label || 'V1.0';
  const issued = version?.status === 'issued';

  const tabs = [
    { key: 'preview', label: '견적서 미리보기(PDF)' },
    { key: 'history', label: '변경 이력' },
    { key: 'talk', label: `협상/코멘트${bundle?.comments?.length ? ` (${bundle.comments.length})` : ''}` },
    { key: 'files', label: `첨부자료 (${attachments.length})` },
    { key: 'ai', label: 'AI 지원' },
  ];

  const submit = async () => {
    if (!comment.trim()) return;
    if (!bundle) return toast('먼저 임시저장하세요.', 'err');
    await onComment({ body: comment, kind, versionId: version?.id });
    setComment('');
  };

  return (
    <aside className="ed-right">
      <section className="card">
        <div className="rp-tabs" role="tablist">
          {tabs.map((t) => (
            <button key={t.key} className={tab === t.key ? 'on' : ''} onClick={() => setTab(t.key)} role="tab" aria-selected={tab === t.key} data-testid={`rp-${t.key}`}>
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'preview' && (
          <>
            <div className="rp-tools">
              {hasDetail && (
                <div className="seg">
                  <button className={doc === 'quote' ? 'on' : ''} onClick={() => setDoc('quote')}>견적서</button>
                  <button className={doc === 'detail' ? 'on' : ''} onClick={() => setDoc('detail')}>기술지원 내역서</button>
                </div>
              )}
              <span className="muted small">{issued ? `공식 발행본 · ${fmtDateTime(version.issued_at)}` : '작성 중 · 실시간 미리보기'}</span>
              <span style={{ marginLeft: 'auto' }} />
              {issued ? (
                <>
                  <a className="btn sm" href={fileUrl(doc === 'detail' && version.detail_pdf_file_id ? version.detail_pdf_file_id : version.pdf_file_id)} target="_blank" rel="noreferrer"><Icon name="eye" size={14} />PDF 열기</a>
                  <a className="btn sm" href={fileUrl(doc === 'detail' && version.detail_pdf_file_id ? version.detail_pdf_file_id : version.pdf_file_id, true)}><Icon name="download" size={14} />다운로드</a>
                </>
              ) : (
                <button className="btn sm" onClick={() => onPreviewPdf(doc)}><Icon name="pdf" size={14} />PDF로 보기</button>
              )}
            </div>
            <div className="panel">
              <QuotePreview data={data} company={data.companySnapshot || company} quoteNo={quoteNoText} versionLabel={label} vatRate={data.vatRate ?? vatRate} minRows={minRows} doc={hasDetail ? doc : 'quote'} issued={issued} />
            </div>
          </>
        )}

        {tab === 'history' && (
          <div className="panel">
            {!bundle && <div className="empty">저장하면 버전과 변경 이력이 기록됩니다.</div>}
            {bundle && (
              <>
                <div className="rp-tools"><b>버전</b><span className="muted small">발행된 버전은 수정·삭제되지 않습니다.</span></div>
                {bundle.versions.slice().reverse().map((v) => (
                  <div className="ver-row" key={v.id}>
                    <b style={{ width: 44 }}>{v.label}</b>
                    <div className="grow">
                      <div className="row" style={{ gap: 6 }}>
                        <span>{v.revision_type}</span>
                        <span className={`tag ${v.status === 'issued' ? 'green' : 'gray'}`}>{v.status === 'issued' ? '발행' : '작성 중'}</span>
                      </div>
                      <div className="small muted">
                        공급가 {won(v.supply_amount)}원 · {v.status === 'issued' ? `${fmtDateTime(v.issued_at)} ${v.issued_by_name || ''} 발행` : `${fmtDateTime(v.updated_at)} 수정`}
                        {v.change_note ? ` · ${v.change_note}` : ''}
                      </div>
                    </div>
                    {v.pdf_file_id && <a className="btn sm" href={fileUrl(v.pdf_file_id)} target="_blank" rel="noreferrer" title={`SHA-256 ${v.pdf_sha256 || ''}`}><Icon name="pdf" size={14} />PDF</a>}
                  </div>
                ))}
                <div className="rp-tools" style={{ marginTop: 6 }}><b>활동 기록</b></div>
                <div className="timeline">
                  {bundle.events.map((e) => (
                    <div className="ev" key={e.id}>
                      <span className="dot" />
                      <div className="grow">
                        <div><b>{e.event}</b> <span className="small">{e.detail}</span></div>
                        <div className="t">{fmtDateTime(e.created_at)} · {e.user_name || '-'}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'talk' && (
          <div className="panel">
            <div style={{ padding: 12, borderBottom: '1px solid var(--line)' }}>
              <div className="seg" style={{ marginBottom: 8 }}>
                {Object.entries(KIND).map(([k, [l]]) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{l}</button>)}
              </div>
              <textarea className="inp" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="협상 내용, 고객 요청, 내부 의견을 기록합니다. (견적서에는 출력되지 않음)" />
              <div className="row" style={{ marginTop: 6 }}>
                <span className="muted small">{version ? `${version.label} 기준으로 기록됩니다.` : ''}</span>
                <button className="btn primary sm" style={{ marginLeft: 'auto' }} onClick={submit}>등록</button>
              </div>
            </div>
            {(bundle?.comments || []).map((c) => (
              <div className="comment" key={c.id}>
                <div className="meta">
                  <span className={`tag ${KIND[c.kind]?.[1] || 'gray'}`}>{KIND[c.kind]?.[0] || c.kind}</span>
                  <b style={{ color: 'var(--text)' }}>{c.user_name}</b> {fmtDateTime(c.created_at)}
                  {c.version_id && <span>· {bundle.versions.find((v) => v.id === c.version_id)?.label}</span>}
                </div>
                <div className="body">{c.body}</div>
              </div>
            ))}
            {!bundle?.comments?.length && <div className="empty">기록된 협상·코멘트가 없습니다.</div>}
          </div>
        )}

        {tab === 'files' && (
          <div className="panel" style={{ padding: '6px 14px' }}>
            <h4 style={{ margin: '8px 0' }}>첨부 예정 자료</h4>
            <div className="attach-list">
              {attachments.map((d) => (
                <div className="a" key={d.id}>
                  <Icon name="pdf" className="pdf-ico" />
                  <a className="nm" href={fileUrl(d.file_id)} target="_blank" rel="noreferrer">{d.original_name}</a>
                  <span className="muted small nowrap">{DOC_TYPES[d.doc_type]?.label} · {fileSize(d.size)}</span>
                </div>
              ))}
              {!attachments.length && <div className="muted small" style={{ padding: 6 }}>선택된 자료가 없습니다. 특이사항/첨부 영역에서 추가하세요.</div>}
            </div>
            <h4 style={{ margin: '16px 0 8px' }}>발행 문서</h4>
            <div className="attach-list">
              {issuedPdfs.map((v) => (
                <div className="a" key={v.id}>
                  <Icon name="pdf" className="pdf-ico" />
                  <a className="nm" href={fileUrl(v.pdf_file_id)} target="_blank" rel="noreferrer">견적서 {v.label} ({v.revision_type})</a>
                  {v.detail_pdf_file_id && <a className="small" href={fileUrl(v.detail_pdf_file_id)} target="_blank" rel="noreferrer">내역서</a>}
                  <span className="muted small nowrap">{fmtDateTime(v.issued_at)}</span>
                </div>
              ))}
              {!issuedPdfs.length && <div className="muted small" style={{ padding: 6 }}>아직 발행된 문서가 없습니다.</div>}
            </div>
            <h4 style={{ margin: '16px 0 8px' }}>이메일 발송</h4>
            {(bundle?.emails || []).map((e) => (
              <div className="ver-row" key={e.id} style={{ padding: '7px 0' }}>
                <span className={`tag ${e.status === 'sent' ? 'green' : e.status === 'failed' ? 'red' : 'gray'}`}>{{ sent: '발송', failed: '실패', sending: '발송 중' }[e.status]}</span>
                <div className="grow small">
                  <div>{e.to_addrs}</div>
                  <div className="muted">{fmtDateTime(e.sent_at || e.created_at)} · {bundle.versions.find((v) => v.id === e.version_id)?.label}{e.error_message ? ` · ${e.error_message}` : ''}</div>
                </div>
              </div>
            ))}
            {!bundle?.emails?.length && <div className="muted small" style={{ padding: 6 }}>발송 기록이 없습니다.</div>}
            {bundle && <div className="row" style={{ marginTop: 10 }}><StatusBadge status={bundle.quote.status} /></div>}
          </div>
        )}

        {tab === 'ai' && (
          <div className="panel">
            <AiPanel businessType={businessType} data={data} quoteId={bundle?.quote?.id} readOnly={readOnly} apply={aiApply} />
          </div>
        )}
      </section>
    </aside>
  );
}
