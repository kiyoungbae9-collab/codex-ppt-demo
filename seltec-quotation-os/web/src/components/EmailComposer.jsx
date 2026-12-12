import { useEffect, useRef, useState } from 'react';
import { api, fileUrl } from '../api.js';
import { fileSize, Icon, Modal, Spinner, ErrorBox, useToast } from './ui.jsx';

const LIMIT = 10 * 1024 * 1024; // Daum 메일 일반 첨부 한도(약 10MB) 기준 안내

/** 견적 이메일 작성·발송 (공식 발행 버전만) */
export default function EmailComposer({ quoteId, versionId, onClose, onDone }) {
  const toast = useToast();
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState(null);
  const [form, setForm] = useState({ to: '', cc: '', bcc: '', subject: '' });
  const [checked, setChecked] = useState({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const body = useRef(null);

  useEffect(() => {
    api
      .get(`/api/quotes/${quoteId}/versions/${versionId}/email`)
      .then((d) => {
        setDraft(d);
        setForm({ to: d.to, cc: d.cc, bcc: d.bcc, subject: d.subject });
        setChecked(Object.fromEntries(d.attachments.map((a) => [a.fileId, a.checked])));
      })
      .catch(setError);
  }, [quoteId, versionId]);

  useEffect(() => {
    if (draft && body.current) body.current.innerHTML = draft.html;
  }, [draft]);

  const selected = draft ? draft.attachments.filter((a) => checked[a.fileId]) : [];
  const total = selected.reduce((s, a) => s + a.size, 0);

  const send = async (retryOf) => {
    setBusy(true);
    try {
      const r = retryOf
        ? await api.post(`/api/emails/${retryOf}/resend`)
        : await api.post(`/api/quotes/${quoteId}/versions/${versionId}/email`, {
          ...form,
          html: body.current.innerHTML,
          attachmentFileIds: selected.map((a) => a.fileId),
        });
      setResult(r);
      if (r.status === 'sent') toast('이메일을 발송했습니다.', 'ok');
      else toast('발송에 실패했습니다. 원인을 확인하세요.', 'err');
      onDone?.();
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const footer = result ? (
    <>
      {result.status === 'failed' && (
        <button className="btn primary" disabled={busy} onClick={() => send(result.id)}>{busy && <span className="spin" />}<Icon name="refresh" size={15} />재발송</button>
      )}
      <button className="btn" onClick={onClose}>닫기</button>
    </>
  ) : (
    <>
      <span className="muted small" style={{ marginRight: 'auto' }}>보내는 사람: {draft?.from ? `${draft.from.name} <${draft.from.address}>` : '환경설정에서 SMTP를 설정하세요'}</span>
      <button className="btn" onClick={onClose}>취소</button>
      <button className="btn primary" disabled={busy || !draft} onClick={() => send()} data-testid="email-send">
        {busy ? <span className="spin" /> : <Icon name="send" size={15} />} 발송
      </button>
    </>
  );

  return (
    <Modal title="견적서 이메일 발송" onClose={onClose} size="xl" footer={footer}>
      {error && <ErrorBox error={error} />}
      {!draft && !error && <Spinner />}
      {result && (
        <div className={`alert ${result.status === 'sent' ? 'ok' : 'err'}`} style={{ marginBottom: 12 }} data-testid="email-result">
          <Icon name={result.status === 'sent' ? 'check' : 'alert'} size={16} />
          <div>
            {result.status === 'sent' ? (
              <><b>발송 완료</b> · {result.sent_at} · {result.to_addrs}</>
            ) : (
              <><b>발송 실패</b> ({result.error_code || 'ERROR'}) — {result.error_message}<br /><span className="small">설정을 확인한 뒤 [재발송]을 누르면 같은 내용으로 다시 보냅니다. 실패 기록은 발송 이력에 남습니다.</span></>
            )}
          </div>
        </div>
      )}
      {draft && (
        <div className="mail-grid" style={result ? { opacity: 0.6, pointerEvents: 'none' } : undefined}>
          <div className="form wide">
            <label className="req">받는 사람</label>
            <input className="inp" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} placeholder="이름 <email@example.com>, 쉼표로 여러 명" data-testid="email-to" />
            <label>참조 (CC)</label>
            <input className="inp" value={form.cc} onChange={(e) => setForm({ ...form, cc: e.target.value })} />
            <label>숨은참조 (BCC)</label>
            <input className="inp" value={form.bcc} onChange={(e) => setForm({ ...form, bcc: e.target.value })} />
            <label className="req">제목</label>
            <input className="inp" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
            <label>본문</label>
            <div ref={body} className="email-body" contentEditable suppressContentEditableWarning />
          </div>
          <div>
            <h4 style={{ marginBottom: 8 }}>첨부파일</h4>
            <div className="attach-list">
              {draft.attachments.map((a) => (
                <label className="a" key={a.fileId} style={{ cursor: a.required ? 'default' : 'pointer' }}>
                  <input type="checkbox" checked={Boolean(checked[a.fileId])} disabled={a.required} onChange={(e) => setChecked({ ...checked, [a.fileId]: e.target.checked })} />
                  <Icon name="pdf" className="pdf-ico" />
                  <span className="nm" title={a.name}>{a.name}</span>
                  <a className="muted small nowrap" href={fileUrl(a.fileId)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{a.kind} · {fileSize(a.size)}</a>
                </label>
              ))}
            </div>
            <div className={`small ${total > LIMIT ? 'warn-text' : 'muted'}`} style={{ marginTop: 8 }}>
              선택 {selected.length}개 · 합계 {fileSize(total)}
              {total > LIMIT && ' — 첨부 용량이 커서 수신 서버에서 거부될 수 있습니다. 브로셔는 링크 안내를 권장합니다.'}
            </div>
            {draft.links?.length > 0 && (
              <>
                <h4 style={{ margin: '14px 0 6px' }}>본문에 포함된 웹 링크</h4>
                {draft.links.map((l) => <div key={l.url} className="small"><a href={l.url} target="_blank" rel="noreferrer">{l.label}</a></div>)}
              </>
            )}
            <div className="alert info small" style={{ marginTop: 14 }}>
              공식 견적서 PDF는 필수 첨부입니다. 발송 내역(수신자·일시·본문·첨부·결과·버전)은 모두 기록되며 수정·삭제할 수 없습니다.
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
