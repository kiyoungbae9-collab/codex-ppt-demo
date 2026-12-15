// 제품·AS 표준가격: 등록(승인 대기) → 승인/반려, 또는 승인권자·관리자가 등록과 동시에 승인. 승인된 가격만 공식 단가.
import { all, one, run, tx } from './db.js';
import { HttpError } from './auth.js';
import { todayIso, toNumber } from '../shared/calc.js';

const ITEM_SELECT = `
  SELECT i.*,
    ap.id AS approved_price_id, ap.price AS approved_price, ap.effective_from AS approved_from, ap.decided_at AS approved_at, au.name AS approved_by_name,
    pp.id AS pending_price_id, pp.price AS pending_price, pp.note AS pending_note, pp.requested_at AS pending_at, pu.name AS pending_by_name
  FROM price_items i
  LEFT JOIN price_versions ap ON ap.id = (SELECT id FROM price_versions WHERE item_id = i.id AND status = 'approved' ORDER BY effective_from DESC, id DESC LIMIT 1)
  LEFT JOIN users au ON au.id = ap.decided_by
  LEFT JOIN price_versions pp ON pp.id = (SELECT id FROM price_versions WHERE item_id = i.id AND status = 'pending' ORDER BY id DESC LIMIT 1)
  LEFT JOIN users pu ON pu.id = pp.requested_by`;

/** 품목마다 연결된 제품(product_ids, product_names)을 붙인다. 옵션 등에 연결이 없으면 모든 제품 공통 */
function withProducts(rows) {
  const links = new Map();
  for (const l of all('SELECT ip.item_id, p.id, p.name FROM item_products ip JOIN price_items p ON p.id = ip.product_id ORDER BY p.sort, p.name')) {
    if (!links.has(l.item_id)) links.set(l.item_id, []);
    links.get(l.item_id).push(l);
  }
  return rows.map((r) => {
    const ps = links.get(r.id) || [];
    return { ...r, product_ids: ps.map((p) => p.id), product_names: ps.map((p) => p.name).join(', ') };
  });
}

export function listItems({ domain, category, q, productId, parentId, includeInactive } = {}) {
  const where = [];
  const params = [];
  const pid = productId || parentId;
  if (domain) where.push('i.domain = ?'), params.push(domain);
  if (category) where.push('i.category = ?'), params.push(category);
  if (pid) where.push('EXISTS (SELECT 1 FROM item_products ip WHERE ip.item_id = i.id AND ip.product_id = ?)'), params.push(Number(pid));
  if (!includeInactive) where.push('i.active = 1');
  if (q) where.push('(i.name LIKE ? OR i.code LIKE ? OR IFNULL(i.description, \'\') LIKE ? OR IFNULL(i.group_name, \'\') LIKE ?)'), params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  return withProducts(all(`${ITEM_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY i.domain, i.category, IFNULL(i.group_name, ''), i.sort, i.name`, ...params));
}

export function getItem(id) {
  const row = one(`${ITEM_SELECT} WHERE i.id = ?`, id);
  if (!row) throw new HttpError(404, '품목을 찾을 수 없습니다.');
  const [item] = withProducts([row]);
  const prices = all(
    `SELECT v.*, ru.name AS requested_by_name, du.name AS decided_by_name FROM price_versions v
     LEFT JOIN users ru ON ru.id = v.requested_by LEFT JOIN users du ON du.id = v.decided_by WHERE v.item_id = ? ORDER BY v.id DESC`,
    id,
  );
  // 제품이면: 이 제품에 연결된 옵션·부속품·설치시운전·운송비
  const children = withProducts(all(`${ITEM_SELECT} WHERE i.active = 1 AND EXISTS (SELECT 1 FROM item_products ip WHERE ip.item_id = i.id AND ip.product_id = ?) ORDER BY i.category, i.sort, i.name`, id));
  return { ...item, prices, children };
}

const ITEM_FIELDS = [
  'domain', 'category', 'code', 'name', 'spec', 'region', 'equipment_model', 'description', 'default_notes', 'web_url', 'sort', 'active',
  'specification', 'spec_details', 'lead_time', 'warranty_months', 'group_name',
];

const blank = (v) => v === undefined || v === null || String(v).trim() === '';

/** 상세 사양 표: [{label, value}] → JSON 문자열 (빈 줄 제외) */
function specDetailsJson(v) {
  if (v === null || v === '') return null;
  let rows = v;
  if (typeof v === 'string') {
    try {
      rows = JSON.parse(v || '[]');
    } catch {
      throw new HttpError(400, '상세 사양 형식이 올바르지 않습니다.');
    }
  }
  if (!Array.isArray(rows)) throw new HttpError(400, '상세 사양 형식이 올바르지 않습니다.');
  const clean = rows
    .map((r) => ({ label: String(r?.label ?? '').trim().slice(0, 100), value: String(r?.value ?? '').trim().slice(0, 500) }))
    .filter((r) => r.label || r.value);
  return clean.length ? JSON.stringify(clean) : null;
}

function normalizeItem(body) {
  const v = {};
  for (const f of ITEM_FIELDS) if (body[f] !== undefined) v[f] = body[f] === '' && f.endsWith('_id') ? null : body[f];
  for (const f of ['code', 'name', 'spec', 'specification', 'lead_time', 'group_name']) if (typeof v[f] === 'string') v[f] = v[f].trim();
  if (v.group_name === '') v.group_name = null;
  if (v.spec_details !== undefined) v.spec_details = specDetailsJson(v.spec_details);
  if (v.warranty_months !== undefined) {
    if (blank(v.warranty_months)) v.warranty_months = null;
    else {
      const n = Number(v.warranty_months);
      if (!Number.isInteger(n) || n < 0 || n > 600) throw new HttpError(400, '무상 보증기간은 0~600 사이의 개월 수로 입력하세요.');
      v.warranty_months = n;
    }
  }
  return v;
}

// 제품 도입 품목의 필수 항목: 단위·표준견적가(모든 분류), 규격(제품·옵션·부속품)
export const SPEC_REQUIRED = ['product', 'option', 'part'];

function checkRequired(merged, body, isNew, hasApprovedPrice) {
  if (merged.domain !== 'PRODUCT') return;
  const touched = (f) => isNew || body[f] !== undefined;
  if (SPEC_REQUIRED.includes(merged.category) && touched('specification') && blank(merged.specification)) throw new HttpError(400, '규격을 입력하세요.');
  if (touched('spec') && blank(merged.spec)) throw new HttpError(400, '단위를 입력하세요. (예: SET, EA, 식)');
  if ((isNew || body.price !== undefined) && blank(body.price) && !hasApprovedPrice) throw new HttpError(400, '표준견적가를 입력하세요.');
}

// 잘못 입력한 엄청난 금액(숫자가 이어 붙는 실수 등)이 공식 단가가 되지 않게
export const MAX_PRICE = 1e12; // 1조 원

function parsePrice(price) {
  const p = toNumber(price);
  if (!/\d/.test(String(price)) || !(p >= 0)) throw new HttpError(400, '가격을 숫자로 입력하세요.');
  if (p >= MAX_PRICE) throw new HttpError(400, '가격이 너무 큽니다. 금액을 다시 확인하세요.');
  return Math.round(p);
}

/**
 * 품목 등록·수정 화면 저장: 품목 정보 + 표준견적가.
 * 가격을 넣으면(승인권자·관리자만 이 API 를 쓸 수 있음) 그 자리에서 승인된 공식 단가가 되고 가격 이력에 남는다.
 */
export function saveItemWithPrice(body, id, userId) {
  return tx(() => {
    const before = id ? getItem(id) : null;
    const v = normalizeItem(body);
    const merged = { ...(before || {}), ...v };
    checkRequired(merged, body, !id, before?.approved_price != null);
    const price = blank(body.price) ? null : parsePrice(body.price);
    const item = saveItem({ ...v, product_ids: productIdsOf(body) }, id);
    if (price !== null && price !== item.approved_price) {
      approveNow(item.id, price, todayIso(), id ? '품목 수정 화면에서 입력' : '품목 등록 화면에서 입력', userId);
    }
    return getItem(item.id);
  });
}

function approveNow(itemId, price, effectiveFrom, note, userId) {
  run("UPDATE price_versions SET status = 'rejected', decided_by = ?, decided_at = datetime('now','localtime'), decision_note = '새 가격 등록으로 대체' WHERE item_id = ? AND status = 'pending'", userId, itemId);
  run("UPDATE price_versions SET status = 'superseded' WHERE item_id = ? AND status = 'approved'", itemId);
  run(
    "INSERT INTO price_versions(item_id, price, effective_from, status, note, requested_by, decided_by, decided_at, decision_note) VALUES (?,?,?,'approved',?,?,?,datetime('now','localtime'),'등록과 동시에 승인')",
    itemId, price, effectiveFrom, note || null, userId, userId,
  );
}

/** 연결할 제품 목록. product_ids 가 없으면 이전 방식의 parent_id 를 받는다. undefined = 바꾸지 않음 */
function productIdsOf(body) {
  let ids = body.product_ids;
  if (ids === undefined && body.parent_id !== undefined) ids = blank(body.parent_id) ? [] : [body.parent_id];
  if (ids === undefined) return undefined;
  if (ids === null || ids === '') return [];
  if (typeof ids === 'string') ids = ids.split(',');
  if (!Array.isArray(ids)) throw new HttpError(400, '적용 제품 형식이 올바르지 않습니다.');
  return [...new Set(ids.filter((x) => !blank(x)).map(Number))];
}

function setProducts(item, ids) {
  const linkable = item.domain === 'PRODUCT' && item.category !== 'product';
  if (ids === undefined && linkable) return;
  const list = linkable ? ids || [] : [];
  for (const pid of list) {
    const p = Number.isInteger(pid) ? one('SELECT id, domain, category FROM price_items WHERE id = ?', pid) : null;
    if (!p || p.domain !== 'PRODUCT' || p.category !== 'product' || p.id === item.id) throw new HttpError(400, '적용 제품을 다시 선택하세요.');
  }
  run('DELETE FROM item_products WHERE item_id = ?', item.id);
  for (const pid of list) run('INSERT INTO item_products(item_id, product_id) VALUES (?,?)', item.id, pid);
}

export function saveItem(body, id) {
  return tx(() => {
    const productIds = productIdsOf(body);
    const item = saveItemRow(body, id);
    setProducts(item, productIds);
    return getItem(item.id);
  });
}

function saveItemRow(body, id) {
  const v = normalizeItem(body);
  if (!id) {
    if (!['PRODUCT', 'SERVICE'].includes(v.domain)) throw new HttpError(400, '업무 영역을 선택하세요.');
    if (!v.category || !v.name) throw new HttpError(400, '분류와 품목명을 입력하세요.');
    v.code = String(v.code || '').trim() || `${v.category.toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
    if (one('SELECT id FROM price_items WHERE domain = ? AND code = ?', v.domain, v.code)) throw new HttpError(409, `이미 사용 중인 품목코드입니다: ${v.code}`);
    const keys = Object.keys(v);
    return getItem(run(`INSERT INTO price_items(${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map((k) => v[k])).id);
  }
  delete v.domain;
  const keys = Object.keys(v);
  if (keys.length) run(`UPDATE price_items SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now','localtime') WHERE id = ?`, ...keys.map((k) => v[k]), id);
  return getItem(id);
}

/** 가격 등록. approve=true 이면(승인권자·관리자) 등록과 동시에 승인, 아니면 승인 대기 */
export function requestPrice(itemId, { price, effectiveFrom, note, approve }, userId) {
  const item = one('SELECT * FROM price_items WHERE id = ?', itemId);
  if (!item) throw new HttpError(404, '품목을 찾을 수 없습니다.');
  const p = toNumber(price);
  if (!(p >= 0) || price === '' || price === null || price === undefined) throw new HttpError(400, '가격을 입력하세요.');
  if (p >= MAX_PRICE) throw new HttpError(400, '가격이 너무 큽니다. 금액을 다시 확인하세요.');
  return tx(() => {
    if (approve === true) {
      approveNow(itemId, Math.round(p), effectiveFrom || todayIso(), note, userId);
      return getItem(itemId);
    }
    // 같은 품목의 기존 승인 대기 건은 새 요청으로 대체(반려 처리)
    run("UPDATE price_versions SET status = 'rejected', decided_by = ?, decided_at = datetime('now','localtime'), decision_note = '새 가격 등록으로 대체' WHERE item_id = ? AND status = 'pending'", userId, itemId);
    run("INSERT INTO price_versions(item_id, price, effective_from, status, note, requested_by) VALUES (?,?,?,'pending',?,?)", itemId, Math.round(p), effectiveFrom || todayIso(), note || null, userId);
    return getItem(itemId);
  });
}

export function decidePrice(priceId, approve, decisionNote, userId) {
  return tx(() => {
    const v = one('SELECT * FROM price_versions WHERE id = ?', priceId);
    if (!v) throw new HttpError(404, '가격 요청을 찾을 수 없습니다.');
    if (v.status !== 'pending') throw new HttpError(409, '승인 대기 상태의 가격만 처리할 수 있습니다.');
    if (approve) {
      run("UPDATE price_versions SET status = 'superseded' WHERE item_id = ? AND status = 'approved'", v.item_id);
      run("UPDATE price_versions SET status = 'approved', decided_by = ?, decided_at = datetime('now','localtime'), decision_note = ? WHERE id = ?", userId, decisionNote || null, priceId);
    } else {
      run("UPDATE price_versions SET status = 'rejected', decided_by = ?, decided_at = datetime('now','localtime'), decision_note = ? WHERE id = ?", userId, decisionNote || null, priceId);
    }
    return getItem(v.item_id);
  });
}

export function pendingPrices(domain) {
  return all(
    `SELECT v.*, i.name AS item_name, i.code, i.domain, i.category, i.spec, ru.name AS requested_by_name,
       (SELECT price FROM price_versions WHERE item_id = i.id AND status = 'approved' ORDER BY id DESC LIMIT 1) AS current_price
     FROM price_versions v JOIN price_items i ON i.id = v.item_id LEFT JOIN users ru ON ru.id = v.requested_by
     WHERE v.status = 'pending' ${domain ? 'AND i.domain = ?' : ''} ORDER BY v.id`,
    ...(domain ? [domain] : []),
  );
}

/** 견적 라인에 넣을 단가: 승인가 우선, 없으면 승인 대기가(표시), 둘 다 없으면 0 */
export function quotePrice(item) {
  if (item.approved_price !== null && item.approved_price !== undefined) return { unitPrice: item.approved_price, priceSource: 'approved', priceVersionId: item.approved_price_id };
  if (item.pending_price !== null && item.pending_price !== undefined) return { unitPrice: item.pending_price, priceSource: 'pending', priceVersionId: item.pending_price_id };
  return { unitPrice: 0, priceSource: 'missing', priceVersionId: null };
}
