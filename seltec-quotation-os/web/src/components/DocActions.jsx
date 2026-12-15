import { useRef, useState } from 'react';
import { api, fileUrl } from '../api.js';
import { Confirm, fileSize, Icon, Modal, useToast } from './ui.jsx';
import { DOC_TYPES } from '@shared/constants.js';

/** 삭제·교체 결과 안내 문구 */
const removedText = (r, what = '자료') =>
  r.mode === 'deleted'
    ? `${what}를 삭제했습니다.`
    : `${what}를 목록에서 뺐습니다. ${r.usedBy}에 쓰인 자료라 기록 보존을 위해 원본 파일은 남겨 둡니다.`;

/**
 * 자료 수정 창 — 파일 바꾸기, 자료 종류 변경, 삭제 (승인권자·관리자)
 * - 파일 바꾸기: 새 파일로 바꾸고 이전 파일은 삭제 규칙대로 처리
 * - 삭제: 어디에도 쓰이지 않은 자료는 파일까지 삭제, 발행된 견적·보낸 메일에 쓰인 자료는 목록에서만 뺌
 */
export function DocEditModal({ doc, types, onClose, onDone }) {
  const toast = useToast();
  const ref = useRef(null);
  const [type, setType] = useState(doc.doc_type);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const typeList = types.includes(doc.doc_type) ? types : [doc.doc_type, ...types];
  const changed = Boolean(file) || type !== doc.doc_type;

  const save = async () => {
    setBusy(true);
    try {
      if (file) {
        const r = await api.upload(`/api/documents/${doc.id}/replace`, { docType: type }, file);
        toast(
          r.replaced.mode === 'deleted'
            ? '파일을 바꿨습니다. 이전 파일은 삭제했습니다.'
            : `파일을 바꿨습니다. 이전 파일은 ${r.replaced.usedBy}에 쓰여 기록 보존을 위해 목록에서만 뺐습니다.`,
          'ok',
        );
      } else {
        await api.put(`/api/documents/${doc.id}`, { doc_type: type });
        toast('자료 종류를 바꿨습니다.', 'ok');
      }
      onDone?.();
      onClose();
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const r = await api.del(`/api/documents/${doc.id}`);
      toast(removedText(r), 'ok');
      onDone?.();
      onClose();
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  if (confirmDel) {
    return (
      <Confirm title="자료 삭제" danger okLabel="삭제" busy={busy} onCancel={() => setConfirmDel(false)} onOk={remove}>
        <p style={{ margin: 0 }}>
          <b>{doc.original_name}</b>을(를) 삭제합니다.
        </p>
        <p className="muted small" style={{ marginBottom: 0 }}>
          어디에도 쓰이지 않은 자료는 파일까지 지웁니다. 이미 발행된 견적이나 보낸 메일에 쓰인 자료는 기록 보존을 위해 원본 파일은 남기고 목록에서만 뺍니다.
        </p>
      </Confirm>
    );
  }

  return (
    <Modal
      title="자료 수정"
      onClose={onClose}
      footer={
        <>
          <button className="btn danger" style={{ marginRight: 'auto' }} onClick={() => setConfirmDel(true)} disabled={busy} data-testid="doc-delete">
            <Icon name="trash" size={15} />삭제
          </button>
          <button className="btn" onClick={onClose}>취소</button>
          <button className="btn primary" onClick={save} disabled={!changed || busy} data-testid="doc-save">
            {busy && <span className="spin" />} 저장
          </button>
        </>
      }
    >
      <div className="form wide">
        <label>지금 파일</label>
        <div className="row" style={{ minWidth: 0 }}>
          <Icon name="pdf" className="pdf-ico" size={16} />
          <a className="ellipsis" href={fileUrl(doc.file_id)} target="_blank" rel="noreferrer" style={file ? { textDecoration: 'line-through', color: 'var(--muted)' } : undefined}>
            {doc.original_name}
          </a>
          <span className="muted small" style={{ flex: 'none' }}>{fileSize(doc.size)}</span>
        </div>
        <label>파일 바꾸기</label>
        <div>
          <input ref={ref} type="file" hidden onChange={(e) => { setFile(e.target.files?.[0] || null); e.target.value = ''; }} data-testid="doc-replace-input" />
          {file ? (
            <div className="row" style={{ minWidth: 0 }}>
              <Icon name="check" size={15} style={{ color: 'var(--green)', flex: 'none' }} />
              <b className="ellipsis" data-testid="doc-new-file">{file.name}</b>
              <span className="muted small" style={{ flex: 'none' }}>{fileSize(file.size)}</span>
              <button className="btn ghost sm" onClick={() => setFile(null)} title="새 파일 선택 취소"><Icon name="x" size={14} /></button>
            </div>
          ) : (
            <button className="btn sm" onClick={() => ref.current.click()} data-testid="doc-replace"><Icon name="clip" size={14} />새 파일 선택</button>
          )}
          <div className="muted small" style={{ marginTop: 4 }}>저장하면 새 파일로 바뀌고, 이전 파일은 삭제와 같은 방식으로 처리됩니다.</div>
        </div>
        <label>자료 종류</label>
        <select className="inp" value={type} onChange={(e) => setType(e.target.value)} data-testid="doc-type">
          {typeList.map((t) => <option key={t} value={t}>{DOC_TYPES[t]?.label || t}</option>)}
        </select>
      </div>
    </Modal>
  );
}
