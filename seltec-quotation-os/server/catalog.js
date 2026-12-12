// 제품·AS 표준가격: 등록(승인 대기) → 승인/반려. 승인된 가격만 공식 단가.
import { all, one, run, tx } from './db.js';
import { HttpError } from './auth.js';
import { todayIso, toNumber } from '../shared/calc.js';

const ITEM_SELECT = `
  SELECT i.*, p.name AS parent_name,
    ap.id AS approved_price_id, ap.price AS approved_price, ap.effective_from AS approved_from, ap.decided_at AS approved_at, au.name AS approved_by_name,
    pp.id AS pending_price_id, pp.price AS pending_price, pp.note AS pending_note, pp.requested_at AS pending_at, pu.name AS pending_by_name
  FROM price_items i
  LEFT JOIN price_items p ON p.id = i.parent_id
  LEFT JOIN price_versions ap ON ap.id = (SELECT id FROM price_versions WHERE item_id = i.id AND status = 'approved' ORDER BY effective_from DESC, id DESC LIMIT 1)
  LEFT JOIN users au ON au.id = ap.decided_by
  LEFT JOIN price_versions pp ON pp.id = (SELECT id FROM price_versions WHERE item_id = i.id AND status = 'pending' ORDER BY id DESC LIMIT 1)
  LEFT JOIN users pu ON pu.id = pp.requested_by`;

export function listItems({ domain, category, q, parentId, includeInactive } = {}) {
  const where = [];
  const params = [];
  if (domain) where.push('i.domain = ?'), params.push(domain);
  if (category) where.push('i.category = ?'), params.push(category);
  if (parentId) where.push('i.parent_id = ?'), params.push(Number(parentId));
  if (!includeInactive) where.push('i.active = 1');
  if (q) where.push('(i.name LIKE ? OR i.code LIKE ? OR IFNULL(i.description, \'\') LIKE ?)'), params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  return all(`${ITEM_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY i.domain, i.category, i.sort, i.name`, ...params);
}

export function getItem(id) {
  const item = one(`${ITEM_SELECT} WHERE i.id = ?`, id);
  if (!item) throw new HttpError(404, '품목을 찾을 수 없습니다.');
  const prices = all(
    `SELECT v.*, ru.name AS requested_by_name, du.name AS decided_by_name FROM price_versions v
     LEFT JOIN users ru ON ru.id = v.requested_by LEFT JOIN users du ON du.id = v.decided_by WHERE v.item_id = ? ORDER BY v.id DESC`,
    id,
  );
  const children = all(`${ITEM_SELECT} WHERE i.parent_id = ? AND i.active = 1 ORDER BY i.sort, i.name`, id);
  return { ...item, prices, children };
}

const ITEM_FIELDS = ['domain', 'category', 'code', 'name', 'spec', 'parent_id', 'region', 'equipment_model', 'description', 'default_notes', 'web_url', 'sort', 'active'];

export function saveItem(body, id) {
  const v = {};
  for (const f of ITEM_FIELDS) if (body[f] !== undefined) v[f] = body[f] === '' && f.endsWith('_id') ? null : body[f];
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

export function requestPrice(itemId, { price, effectiveFrom, note }, userId) {
  const item = one('SELECT * FROM price_items WHERE id = ?', itemId);
  if (!item) throw new HttpError(404, '품목을 찾을 수 없습니다.');
  const p = toNumber(price);
  if (!(p >= 0) || price === '' || price === null || price === undefined) throw new HttpError(400, '가격을 입력하세요.');
  return tx(() => {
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
