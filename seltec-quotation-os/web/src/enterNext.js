/**
 * 입력 칸에서 엔터를 누르면 다음 칸으로 넘어갑니다 (모든 입력 창 공통).
 *
 * - 한 줄 칸(input)·선택 칸(select)·체크 칸: 엔터 → 다음 칸.
 * - 여러 줄 칸(textarea): 엔터는 줄바꿈 그대로. 빠져나갈 때는 Tab 이나 클릭.
 * - 마지막 칸: 엔터 → [저장] 버튼으로 이동만 합니다. 한 번 더 누르면 저장됩니다.
 *   팝업 창은 아래쪽 주 버튼(.modal-f .btn.primary), 그 밖의 화면은 data-enter-save 표시가 붙은 버튼.
 * - 한글 조합 중 엔터(조합 확정)는 건너뜁니다. 같은 엔터가 두 번 오는 브라우저가 있어서입니다.
 * - 적용하지 않는 곳: 로그인처럼 <form> 안, 목록 위 검색·필터 줄(.filters), data-enter="off" 안.
 * - 다음 칸 계산에서 빼는 것: 읽기 전용·비활성·숨김 칸, data-enter="skip"(표의 행 선택 체크 등).
 * - data-enter-group: 체크 목록 같은 묶음은 한 칸처럼 다룹니다(엔터 → 묶음 다음 칸).
 * - 범위: 팝업 창 → 그 창 안, data-enter-scope → 그 안, 그 밖에는 본문(main) 안.
 * - 핸드폰 키보드의 엔터 키는 '다음'/'완료'로 표시됩니다(enterkeyhint).
 */

const FIELD = 'input, select, textarea';
const NO_TYPES = new Set(['hidden', 'file', 'button', 'submit', 'reset', 'image']);
const TEXTY = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'number', '']);

function isUsable(el) {
  if (!el.matches(FIELD)) return false;
  if (el.disabled || el.readOnly) return false;
  if (el.tagName === 'INPUT' && NO_TYPES.has(el.type)) return false;
  if (el.tabIndex < 0) return false;
  if (el.closest('[data-enter="skip"], [data-enter="off"], .filters')) return false;
  return el.getClientRects().length > 0; // 화면에 보이는 칸만
}

/** 엔터로 다음 칸을 찾는 대상인지 (여러 줄 칸 제외) */
function isSource(el) {
  if (!(el instanceof HTMLElement) || !el.matches('input, select')) return false;
  if (el.tagName === 'INPUT' && NO_TYPES.has(el.type)) return false;
  if (el.closest('form, .filters, [data-enter="off"]')) return false;
  return Boolean(scopeOf(el));
}

/** 가장 가까운 범위: data-enter-scope(창 안의 작은 구역) · 팝업 창 · 본문 */
function scopeOf(el) {
  return el.closest('[data-enter-scope], .modal, main');
}

const groupOf = (el) => el.closest('[data-enter-group]');

function nextField(el) {
  const scope = scopeOf(el);
  if (!scope) return null;
  const list = [...scope.querySelectorAll(FIELD)].filter((x) => x === el || isUsable(x));
  const g = groupOf(el);
  let i = list.indexOf(el) + 1;
  while (g && i < list.length && groupOf(list[i]) === g) i += 1;
  return list[i] || null;
}

function saveButton(el) {
  const ok = (b) => b && !b.disabled && b.getClientRects().length > 0;
  // 칸보다 뒤에 있는 저장 버튼을 먼저, 없으면 앞에 있는 것
  const marked = (root) => {
    const list = [...root.querySelectorAll('[data-enter-save]')].filter(ok);
    return list.find((b) => el.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) || list[0] || null;
  };
  const scope = scopeOf(el);
  const modal = el.closest('.modal');
  if (scope && scope !== modal && scope.matches('[data-enter-scope]')) {
    const b = marked(scope);
    if (b) return b;
  }
  if (modal) {
    const prim = [...modal.querySelectorAll('.modal-f .btn.primary')].filter(ok);
    if (prim.length) return prim[prim.length - 1];
  }
  return marked(modal || el.closest('main') || document);
}

const finePointer = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;

function moveTo(target) {
  target.focus();
  // PC 에서는 Tab 으로 옮길 때처럼 내용 전체를 선택해 바로 고쳐 쓸 수 있게 합니다.
  if (finePointer() && target.tagName === 'INPUT' && TEXTY.has(target.type)) {
    try {
      target.select();
    } catch {
      /* 선택을 지원하지 않는 칸 */
    }
  }
}

function onKeyDown(e) {
  if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || e.repeat) return;
  if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
  const el = e.target;
  if (!isSource(el)) return;
  const target = nextField(el) || saveButton(el);
  e.preventDefault();
  if (target) moveTo(target);
}

function onFocusIn(e) {
  const el = e.target;
  if (!isSource(el)) return;
  const hint = nextField(el) ? 'next' : 'done';
  if (el.getAttribute('enterkeyhint') !== hint) el.setAttribute('enterkeyhint', hint);
}

let installed = false;
export function installEnterNext() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  // 버블 단계에서 받아, 칸 자체가 엔터를 처리했으면(예: 검색형 선택에서 항목 고르기) 건드리지 않습니다.
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('focusin', onFocusIn);
}
