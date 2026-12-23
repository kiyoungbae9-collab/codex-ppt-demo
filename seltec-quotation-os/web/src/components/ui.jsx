import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatWon, toNumber } from '@shared/calc.js';
import { QUOTE_STATUS } from '@shared/constants.js';

// ── Icons (stroke icons, 24px grid) ───────────────────────
const P = {
  home: 'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z',
  filePlus: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M12 12v6M9 15h6',
  files: 'M15 3H8a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V7zM15 3v4h4M3 7v13a1 1 0 0 0 1 1h11',
  users: 'M16 20v-1.5A3.5 3.5 0 0 0 12.5 15h-5A3.5 3.5 0 0 0 4 18.5V20M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M20 20v-1.5a3.5 3.5 0 0 0-2.5-3.35M15.5 4.2a3.5 3.5 0 0 1 0 6.6',
  user: 'M19 20v-1.5A4.5 4.5 0 0 0 14.5 14h-5A4.5 4.5 0 0 0 5 18.5V20M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  box: 'M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
  layers: 'M12 3 2 8l10 5 10-5zM2 12.5l10 5 10-5M2 17l10 5 10-5',
  tag: 'M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9zM7.5 7.5h.01',
  book: 'M4 19V5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h13M8 7h7',
  handshake: 'M11 17 8.5 19.5a2 2 0 0 1-3-3L9 13M14 8l2-2 6 6-2 2M2 12l6-6 3 3M10 13l3 3a2 2 0 0 0 3-3l-3-3',
  send: 'M22 2 11 13M22 2l-7 20-4-9-9-4z',
  chart: 'M3 21h18M6 17V11M11 17V6M16 17v-4M20 17V8',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 9 4.6 1.7 1.7 0 0 0 10 3.1V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 19.4 9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M21 21l-4.3-4.3',
  bell: 'M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0',
  help: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01',
  save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2M17 21v-8H7v8M7 3v5h8',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6',
  check: 'M20 6 9 17l-5-5',
  plus: 'M12 5v14M5 12h14',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  trash: 'M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15M10 11v6M14 11v6',
  up: 'M12 19V5M5 12l7-7 7 7',
  down: 'M12 5v14M19 12l-7 7-7-7',
  chevronDown: 'M6 9l6 6 6-6',
  chevronRight: 'M9 6l6 6-6 6',
  x: 'M18 6 6 18M6 6l12 12',
  menu: 'M4 6h16M4 12h16M4 18h16',
  wrench: 'M14.7 6.3a4 4 0 0 0 5 5L22 14l-8 8-2.3-2.3a4 4 0 0 0-5-5L2 10l8-8z',
  clipboard: 'M9 4h6v3H9zM9 5H6a1 1 0 0 0-1 1v15h14V6a1 1 0 0 0-1-1h-3M9 12h6M9 16h4',
  cpu: 'M6 6h12v12H6zM9 9h6v6H9zM9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4',
  mail: 'M3 5h18v14H3zM3 6l9 7 9-7',
  download: 'M12 3v12M7 10l5 5 5-5M4 21h16',
  sparkles: 'M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
  refresh: 'M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M3 21v-5h5',
  clip: 'M21.4 11.1 12.2 20.3a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5',
  alert: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l4 2',
  message: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  calendar: 'M4 5h16v16H4zM4 10h16M9 3v4M15 3v4',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 16v-4M12 8h.01',
  file: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6',
  pdf: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h1.5a1.5 1.5 0 0 1 0 3H8v-3zM8 16v2M13 13v5h1a2 2 0 0 0 2-2v-1a2 2 0 0 0-2-2z',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
};

export function Icon({ name, size = 18, stroke = 2, className, style }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" className={className} style={style} aria-hidden="true">
      <path d={P[name] || P.file} />
    </svg>
  );
}

export const won = (n) => formatWon(n);
export const wonText = (n) => `${formatWon(n)} 원`;
export const fmtDate = (s) => (s ? String(s).slice(0, 10) : '');
export const fmtDateTime = (s) => (s ? String(s).slice(0, 16) : '');
export const fileSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export function StatusBadge({ status }) {
  const s = QUOTE_STATUS[status] || { label: status, tone: 'gray' };
  return <span className={`badge ${s.tone}`}>{s.label}</span>;
}

export function Card({ title, right, children, className = '', bodyClass = '', id }) {
  return (
    <section className={`card ${className}`} id={id}>
      {(title || right) && (
        <div className="card-h">
          {typeof title === 'string' ? <h3>{title}</h3> : title}
          {right && <div className="right">{right}</div>}
        </div>
      )}
      <div className={`card-b ${bodyClass}`}>{children}</div>
    </section>
  );
}

export function Modal({ title, onClose, children, footer, size = '' }) {
  useEffect(() => {
    const on = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal ${size}`} role="dialog" aria-label={typeof title === 'string' ? title : undefined}>
        <div className="modal-h">
          <h3>{title}</h3>
          <button className="btn ghost sm x" onClick={onClose} aria-label="닫기">
            <Icon name="x" />
          </button>
        </div>
        <div className="modal-b">{children}</div>
        {footer && <div className="modal-f">{footer}</div>}
      </div>
    </div>
  );
}

export function Tabs({ tabs, value, onChange, className = '' }) {
  return (
    <div className={`tabs ${className}`} role="tablist">
      {tabs.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} className={value === t.key ? 'on' : ''} onClick={() => onChange(t.key)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

// ── Toast ────────────────────────────────
const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((message, type = '') => {
    const id = Math.random();
    setItems((x) => [...x, { id, message, type }].slice(-3)); // 최근 3개만 표시
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), type === 'err' ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toast-wrap">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.type}`}>
            {t.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

// ── Data hook ───────────────────────────
export function useLoad(fn, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const ref = useRef(0);
  const load = useCallback(async () => {
    const n = ++ref.current;
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await fn();
      if (n === ref.current) setState({ data, loading: false, error: null });
    } catch (error) {
      if (n === ref.current) setState({ data: null, loading: false, error });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    load();
  }, [load]);
  return { ...state, reload: load, setData: (d) => setState((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) };
}

// ── Inputs ──────────────────────────────
/**
 * 금액 입력: 입력하는 동안에도 쉼표를 그대로 보여 준다(들어갈 때 글자가 바뀌지 않음).
 * 처음 들어오면(클릭·Tab·터치) 금액 전체가 선택되어 새로 입력하면 금액이 바뀌고, 한 번 더 클릭하면 그 자리에 커서가 놓인다.
 * 쉼표가 새로 붙거나 빠져도 커서는 '앞에 있는 숫자 개수' 기준으로 제자리에 둔다.
 */
export function MoneyInput({ value, onChange, className = 'inp num', readOnly, ...rest }) {
  const ref = useRef(null);
  const caret = useRef(null); // { digits: 커서 앞 숫자 개수, expect: 바뀔 화면 값 }
  const shown = value === '' || value === null || value === undefined ? '' : formatWon(value);
  useLayoutEffect(() => {
    const el = ref.current;
    const c = caret.current;
    caret.current = null;
    if (!c || !el || document.activeElement !== el || el.value !== c.expect) return;
    let left = c.digits;
    let pos = 0;
    while (pos < el.value.length && left > 0) {
      if (/\d/.test(el.value[pos])) left -= 1;
      pos += 1;
    }
    el.setSelectionRange(pos, pos);
  });
  const change = (e) => {
    const raw = e.target.value;
    const at = e.target.selectionStart ?? raw.length;
    let digits = raw.replace(/\D/g, '');
    let before = raw.slice(0, at).replace(/\D/g, '').length;
    // 쉼표만 지운 경우: 그 옆 숫자를 지운 것으로 본다
    if (digits === shown.replace(/\D/g, '') && raw.length < shown.length) {
      if (e.nativeEvent?.inputType === 'deleteContentForward') digits = digits.slice(0, before) + digits.slice(before + 1);
      else if (before > 0) {
        digits = digits.slice(0, before - 1) + digits.slice(before);
        before -= 1;
      }
    }
    const trimmed = digits.replace(/^0+(?=\d)/, '');
    before = Math.max(0, before - (digits.length - trimmed.length));
    if (!trimmed) {
      caret.current = null;
      return onChange('');
    }
    const n = Number(trimmed) * (raw.trim().startsWith('-') ? -1 : 1);
    caret.current = { digits: before, expect: formatWon(n) };
    onChange(n);
  };
  // 처음 들어올 때(클릭·Tab·터치) 금액 전체를 선택 → 바로 입력하면 새 금액으로 바뀜. 한 번 더 클릭하면 그 자리에 커서
  const fresh = useRef(false);
  return (
    <input
      {...rest}
      ref={ref}
      className={className}
      inputMode="numeric"
      readOnly={readOnly}
      value={shown}
      onChange={change}
      onFocus={(e) => {
        if (readOnly) return;
        e.target.select();
        fresh.current = true;
      }}
      onMouseUp={(e) => {
        if (fresh.current) e.preventDefault();
        fresh.current = false;
      }}
      onKeyDown={() => {
        fresh.current = false;
      }}
      onBlur={() => {
        fresh.current = false;
      }}
    />
  );
}

/** 검색형 선택 (자유 입력 허용) */
export function Combo({ value, onText, options, onPick, placeholder, allowNew = true, readOnly, icon = 'search', inputProps = {} }) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  // 들어온 뒤 글자를 쳤거나 ↑↓로 고른 경우에만 엔터로 항목을 고릅니다.
  // 그냥 엔터를 누르면 고르지 않고 다음 칸으로 넘어갑니다(빈 칸에서 첫 항목이 잘못 들어가는 일 방지).
  const typed = useRef(false);
  const q = String(value || '').trim();
  const list = useMemo(() => {
    const f = q ? options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase())) : options;
    return f.slice(0, 40);
  }, [options, q]);
  const exact = options.some((o) => o.label === q);
  return (
    <div className="combo field-ico">
      <input
        className="inp"
        value={value || ''}
        placeholder={placeholder}
        readOnly={readOnly}
        onFocus={() => {
          typed.current = false;
          if (!readOnly) setOpen(true);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          typed.current = true;
          onText(e.target.value);
          setOpen(true);
          setHi(0);
        }}
        onKeyDown={(e) => {
          if (!open) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            typed.current = true;
            setHi((h) => (e.key === 'ArrowDown' ? Math.min(h + 1, list.length - 1) : Math.max(h - 1, 0)));
          }
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && typed.current && list[hi]) {
            e.preventDefault();
            typed.current = false;
            onPick(list[hi]);
            setOpen(false);
          }
        }}
        {...inputProps}
      />
      {icon && <Icon name={icon} size={16} className="ico" />}
      {open && !readOnly && (list.length > 0 || (allowNew && q && !exact)) && (
        <div className="pop">
          {list.map((o, i) => (
            <div key={o.key ?? o.label} className={`o ${i === hi ? 'hi' : ''}`} onMouseDown={() => onPick(o)}>
              <span>{o.label}</span>
              {o.hint && <span className="muted small">{o.hint}</span>}
            </div>
          ))}
          {allowNew && q && !exact && <div className="o new">'{q}' 새로 입력 (저장 시 등록)</div>}
        </div>
      )}
    </div>
  );
}

export function Seg({ options, value, onChange, disabled }) {
  return (
    <div className="seg">
      {options.map((o) => {
        const v = typeof o === 'string' ? o : o.value;
        const l = typeof o === 'string' ? o : o.label;
        return (
          <button key={v} type="button" disabled={disabled} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
            {l}
          </button>
        );
      })}
    </div>
  );
}

export function Confirm({ title, children, onCancel, onOk, okLabel = '확인', danger, busy, disabled }) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      footer={
        <>
          <button className="btn" onClick={onCancel}>취소</button>
          <button className={`btn ${danger ? 'danger' : 'primary'}`} onClick={onOk} disabled={busy || disabled} data-testid="confirm-ok">
            {busy && <span className="spin" />} {okLabel}
          </button>
        </>
      }
    >
      {children}
    </Modal>
  );
}

export function Empty({ children = '데이터가 없습니다.' }) {
  return <div className="empty">{children}</div>;
}

export function Spinner() {
  return <div className="empty"><span className="spin" /> 불러오는 중…</div>;
}

export function ErrorBox({ error }) {
  return <div className="alert err"><Icon name="alert" size={16} /> {error?.message || String(error)}</div>;
}

/** 파일 다운로드(blob) */
export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function openBlob(blob) {
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
