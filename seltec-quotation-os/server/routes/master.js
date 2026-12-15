// 고객사·담당자·사업장·프로젝트·장비·AS 접수·표준가격·문서 API
import { Router } from 'express';
import multer from 'multer';
import { all, one, run, tx } from '../db.js';
import { HttpError, requireRole } from '../auth.js';
import { decidePrice, getItem, listItems, pendingPrices, requestPrice, saveItemWithPrice } from '../catalog.js';
import { absolutePath, decodeUploadName, fileRecord, storeFile } from '../storage.js';
import { nextReceiptNo } from '../quotes.js';
import { DOC_TYPES, AS_TICKET_STATUS, SERVICE_TYPES } from '../../shared/constants.js';
import { todayIso } from '../../shared/calc.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });
const r = Router();

const pick = (body, fields) => {
  const o = {};
  for (const f of fields) if (body[f] !== undefined) o[f] = body[f] === '' ? null : body[f];
  return o;
};

function insert(table, obj) {
  const keys = Object.keys(obj);
  return run(`INSERT INTO ${table}(${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map((k) => obj[k])).id;
}

function update(table, id, obj, touch = false) {
  const keys = Object.keys(obj);
  if (!keys.length) return;
  run(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')}${touch ? ", updated_at = datetime('now','localtime')" : ''} WHERE id = ?`, ...keys.map((k) => obj[k]), id);
}

// ── 고객사 ─────────────────────────────────────────────
const CUSTOMER_FIELDS = ['name', 'biz_no', 'ceo', 'industry', 'address', 'phone', 'fax', 'email', 'memo', 'active'];

r.get('/customers', (req, res) => {
  const q = req.query.q ? `%${req.query.q}%` : null;
  res.json(
    all(
      `SELECT c.*,
         (SELECT COUNT(*) FROM quotes WHERE customer_id = c.id AND business_type = 'PRODUCT') AS product_quotes,
         (SELECT COUNT(*) FROM quotes WHERE customer_id = c.id AND business_type = 'SERVICE') AS service_quotes,
         (SELECT COUNT(*) FROM equipment WHERE customer_id = c.id AND active = 1) AS equipment_count,
         (SELECT COUNT(*) FROM as_tickets WHERE customer_id = c.id) AS ticket_count,
         (SELECT name || IFNULL(' ' || title, '') FROM contacts WHERE customer_id = c.id AND active = 1 ORDER BY is_primary DESC, id LIMIT 1) AS primary_contact
       FROM customers c WHERE c.active = 1 ${q ? 'AND (c.name LIKE ? OR IFNULL(c.biz_no,\'\') LIKE ? OR IFNULL(c.address,\'\') LIKE ?)' : ''} ORDER BY c.name`,
      ...(q ? [q, q, q] : []),
    ),
  );
});

r.post('/customers', (req, res) => {
  const v = pick(req.body, CUSTOMER_FIELDS);
  if (!v.name) throw new HttpError(400, '고객사명을 입력하세요.');
  if (one('SELECT id FROM customers WHERE name = ? AND active = 1', v.name)) throw new HttpError(409, '이미 등록된 고객사입니다.');
  res.json(customerDetail(insert('customers', v)));
});

function customerDetail(id) {
  const c = one('SELECT * FROM customers WHERE id = ?', id);
  if (!c) throw new HttpError(404, '고객사를 찾을 수 없습니다.');
  return {
    ...c,
    contacts: all('SELECT * FROM contacts WHERE customer_id = ? AND active = 1 ORDER BY is_primary DESC, name', id),
    sites: all('SELECT * FROM sites WHERE customer_id = ? AND active = 1 ORDER BY name', id),
    projects: all('SELECT * FROM projects WHERE customer_id = ? AND active = 1 ORDER BY id DESC', id),
    equipment: all('SELECT e.*, s.name AS site_name FROM equipment e LEFT JOIN sites s ON s.id = e.site_id WHERE e.customer_id = ? AND e.active = 1 ORDER BY e.id DESC', id),
    tickets: all('SELECT t.*, e.model, e.serial_no FROM as_tickets t LEFT JOIN equipment e ON e.id = t.equipment_id WHERE t.customer_id = ? ORDER BY t.id DESC', id),
    quotes: all(
      `SELECT q.id, q.quote_no, q.business_type, q.status, q.title, q.created_at,
        (SELECT label FROM quote_versions WHERE quote_id = q.id ORDER BY version_no DESC LIMIT 1) AS latest_label,
        (SELECT supply_amount FROM quote_versions WHERE quote_id = q.id ORDER BY version_no DESC LIMIT 1) AS supply_amount
       FROM quotes q WHERE q.customer_id = ? ORDER BY q.id DESC`,
      id,
    ),
  };
}

r.get('/customers/:id', (req, res) => res.json(customerDetail(Number(req.params.id))));
r.put('/customers/:id', (req, res) => {
  update('customers', Number(req.params.id), pick(req.body, CUSTOMER_FIELDS), true);
  res.json(customerDetail(Number(req.params.id)));
});

// 하위 항목 (담당자/사업장/프로젝트/장비)
const CHILD = {
  contacts: ['name', 'dept', 'title', 'email', 'phone', 'mobile', 'is_primary', 'memo', 'active'],
  sites: ['name', 'address', 'region', 'phone', 'memo', 'active'],
  projects: ['name', 'business_type', 'status', 'memo', 'active'],
  equipment: ['site_id', 'item_id', 'model', 'serial_no', 'install_date', 'warranty_months', 'warranty_end', 'status', 'memo', 'active'],
};

function warrantyEnd(installDate, months) {
  if (!installDate || !months) return null;
  const [y, m, d] = installDate.split('-').map(Number);
  const dt = new Date(y, m - 1 + Number(months), d - 1);
  return todayIso(dt);
}

for (const [table, fields] of Object.entries(CHILD)) {
  r.post(`/customers/:id/${table}`, (req, res) => {
    const v = pick(req.body, fields);
    const required = table === 'equipment' ? 'model' : 'name';
    if (!v[required]) throw new HttpError(400, table === 'equipment' ? '장비 모델명을 입력하세요.' : '이름을 입력하세요.');
    if (table === 'equipment' && !v.warranty_end) v.warranty_end = warrantyEnd(v.install_date, v.warranty_months);
    if (table === 'contacts' && v.is_primary) run('UPDATE contacts SET is_primary = 0 WHERE customer_id = ?', Number(req.params.id));
    insert(table, { customer_id: Number(req.params.id), ...v });
    res.json(customerDetail(Number(req.params.id)));
  });
  r.put(`/${table}/:id`, (req, res) => {
    const row = one(`SELECT * FROM ${table} WHERE id = ?`, Number(req.params.id));
    if (!row) throw new HttpError(404, '항목을 찾을 수 없습니다.');
    const v = pick(req.body, fields);
    if (table === 'equipment' && (v.install_date || v.warranty_months) && !req.body.warranty_end) {
      v.warranty_end = warrantyEnd(v.install_date ?? row.install_date, v.warranty_months ?? row.warranty_months);
    }
    if (table === 'contacts' && v.is_primary) run('UPDATE contacts SET is_primary = 0 WHERE customer_id = ?', row.customer_id);
    update(table, row.id, v);
    res.json(customerDetail(row.customer_id));
  });
}

// ── 장비 / AS 이력 ─────────────────────────────────────
r.get('/equipment', (req, res) => {
  const { customerId, q } = req.query;
  const where = ['e.active = 1'];
  const params = [];
  if (customerId) where.push('e.customer_id = ?'), params.push(Number(customerId));
  if (q) where.push('(e.model LIKE ? OR IFNULL(e.serial_no,\'\') LIKE ? OR c.name LIKE ?)'), params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  res.json(
    all(
      `SELECT e.*, c.name AS customer_name, s.name AS site_name, s.address AS site_address,
         (SELECT COUNT(*) FROM as_tickets WHERE equipment_id = e.id) AS ticket_count,
         (SELECT MAX(received_at) FROM as_tickets WHERE equipment_id = e.id) AS last_as_date
       FROM equipment e JOIN customers c ON c.id = e.customer_id LEFT JOIN sites s ON s.id = e.site_id
       WHERE ${where.join(' AND ')} ORDER BY c.name, e.model`,
      ...params,
    ),
  );
});

export function equipmentHistory(equipmentId) {
  return all(
    `SELECT t.*, (SELECT q.quote_no FROM quotes q WHERE q.as_ticket_id = t.id ORDER BY q.id DESC LIMIT 1) AS quote_no,
       (SELECT q.status FROM quotes q WHERE q.as_ticket_id = t.id ORDER BY q.id DESC LIMIT 1) AS quote_status,
       (SELECT v.supply_amount FROM quotes q JOIN quote_versions v ON v.quote_id = q.id WHERE q.as_ticket_id = t.id ORDER BY v.id DESC LIMIT 1) AS quote_amount
     FROM as_tickets t WHERE t.equipment_id = ? ORDER BY t.received_at DESC, t.id DESC`,
    equipmentId,
  );
}

r.get('/equipment/:id', (req, res) => {
  const e = one(
    'SELECT e.*, c.name AS customer_name, s.name AS site_name, s.address AS site_address FROM equipment e JOIN customers c ON c.id = e.customer_id LEFT JOIN sites s ON s.id = e.site_id WHERE e.id = ?',
    Number(req.params.id),
  );
  if (!e) throw new HttpError(404, '장비를 찾을 수 없습니다.');
  res.json({ ...e, history: equipmentHistory(e.id) });
});

// ── AS 접수 ─────────────────────────────────────────────
const TICKET_FIELDS = ['customer_id', 'contact_id', 'site_id', 'equipment_id', 'received_at', 'channel', 'service_type', 'symptom', 'request', 'status', 'engineer', 'visit_date', 'completed_at', 'result'];

r.get('/as-tickets', (req, res) => {
  const { status, q, open } = req.query;
  const where = ['1=1'];
  const params = [];
  if (status) where.push('t.status = ?'), params.push(status);
  if (open) where.push("t.status NOT IN ('완료','취소')");
  if (q) where.push('(t.receipt_no LIKE ? OR c.name LIKE ? OR IFNULL(e.model,\'\') LIKE ? OR IFNULL(t.symptom,\'\') LIKE ?)'), params.push(...Array(4).fill(`%${q}%`));
  res.json(
    all(
      `SELECT t.*, c.name AS customer_name, ct.name AS contact_name, ct.email AS contact_email, s.name AS site_name, e.model, e.serial_no,
         (SELECT q.id FROM quotes q WHERE q.as_ticket_id = t.id ORDER BY q.id DESC LIMIT 1) AS quote_id,
         (SELECT q.quote_no FROM quotes q WHERE q.as_ticket_id = t.id ORDER BY q.id DESC LIMIT 1) AS quote_no
       FROM as_tickets t JOIN customers c ON c.id = t.customer_id LEFT JOIN contacts ct ON ct.id = t.contact_id
       LEFT JOIN sites s ON s.id = t.site_id LEFT JOIN equipment e ON e.id = t.equipment_id
       WHERE ${where.join(' AND ')} ORDER BY t.id DESC`,
      ...params,
    ),
  );
});

r.post('/as-tickets', (req, res) => {
  const v = pick(req.body, TICKET_FIELDS);
  if (!v.customer_id) throw new HttpError(400, '고객사를 선택하세요.');
  if (v.service_type && !SERVICE_TYPES.includes(v.service_type)) throw new HttpError(400, '업무 구분이 올바르지 않습니다.');
  const id = tx(() => insert('as_tickets', { receipt_no: nextReceiptNo(), received_at: todayIso(), service_type: '유상 AS', status: '접수', ...v, created_by: req.user.id }));
  res.json(one('SELECT * FROM as_tickets WHERE id = ?', id));
});

r.get('/as-tickets/:id', (req, res) => {
  const t = one(
    `SELECT t.*, c.name AS customer_name, ct.name AS contact_name, ct.title AS contact_title, ct.dept AS contact_dept, ct.email AS contact_email,
       s.name AS site_name, s.address AS site_address, e.model, e.serial_no, e.install_date, e.warranty_end
     FROM as_tickets t JOIN customers c ON c.id = t.customer_id LEFT JOIN contacts ct ON ct.id = t.contact_id
     LEFT JOIN sites s ON s.id = t.site_id LEFT JOIN equipment e ON e.id = t.equipment_id WHERE t.id = ?`,
    Number(req.params.id),
  );
  if (!t) throw new HttpError(404, 'AS 접수를 찾을 수 없습니다.');
  res.json({ ...t, history: t.equipment_id ? equipmentHistory(t.equipment_id).filter((h) => h.id !== t.id) : [] });
});

r.put('/as-tickets/:id', (req, res) => {
  const v = pick(req.body, TICKET_FIELDS);
  if (v.status && !AS_TICKET_STATUS.includes(v.status)) throw new HttpError(400, '상태 값이 올바르지 않습니다.');
  if (v.status === '완료' && !v.completed_at) v.completed_at = todayIso();
  update('as_tickets', Number(req.params.id), v, true);
  res.json(one('SELECT * FROM as_tickets WHERE id = ?', Number(req.params.id)));
});

// ── 표준가격 / 품목 ─────────────────────────────────────
r.get('/items', (req, res) => res.json(listItems(req.query)));
r.get('/items/:id', (req, res) => res.json(getItem(Number(req.params.id))));
r.post('/items', requireRole('manager'), (req, res) => res.json(saveItemWithPrice(req.body || {}, null, req.user.id)));
r.put('/items/:id', requireRole('manager'), (req, res) => res.json(saveItemWithPrice(req.body || {}, Number(req.params.id), req.user.id)));
r.post('/items/:id/prices', requireRole('manager'), (req, res) => res.json(requestPrice(Number(req.params.id), req.body, req.user.id)));
r.get('/prices/pending', (req, res) => res.json(pendingPrices(req.query.domain)));
r.post('/prices/:id/approve', requireRole('manager'), (req, res) => res.json(decidePrice(Number(req.params.id), true, req.body?.note, req.user.id)));
r.post('/prices/:id/reject', requireRole('manager'), (req, res) => res.json(decidePrice(Number(req.params.id), false, req.body?.note, req.user.id)));

// ── 문서 (브로셔/기술자료/현장자료) ─────────────────────
r.get('/documents', (req, res) => {
  const { domain, itemId, quoteId, docType, q } = req.query;
  const where = ['d.active = 1'];
  const params = [];
  if (domain) where.push("(d.domain = ? OR d.domain = 'COMMON')"), params.push(domain);
  if (itemId) where.push('d.item_id = ?'), params.push(Number(itemId));
  if (quoteId) where.push('d.quote_id = ?'), params.push(Number(quoteId));
  if (req.query.library) where.push('d.quote_id IS NULL');
  if (docType) where.push('d.doc_type = ?'), params.push(docType);
  if (q) where.push('(d.title LIKE ? OR f.original_name LIKE ?)'), params.push(`%${q}%`, `%${q}%`);
  res.json(
    all(
      `SELECT d.*, f.original_name, f.size, f.mime, f.created_at AS uploaded_at, i.name AS item_name, qq.quote_no, u.name AS created_by_name
       FROM documents d JOIN files f ON f.id = d.file_id LEFT JOIN price_items i ON i.id = d.item_id
       LEFT JOIN quotes qq ON qq.id = d.quote_id LEFT JOIN users u ON u.id = d.created_by
       WHERE ${where.join(' AND ')} ORDER BY d.id DESC`,
      ...params,
    ),
  );
});

r.post('/documents', upload.single('file'), (req, res) => {
  if (!req.file) throw new HttpError(400, '파일을 선택하세요.');
  const b = req.body || {};
  const docType = DOC_TYPES[b.docType] ? b.docType : 'other';
  const domain = ['PRODUCT', 'SERVICE', 'COMMON'].includes(b.domain) ? b.domain : DOC_TYPES[docType].domain;
  const name = decodeUploadName(req.file.originalname);
  let relDir = `library/${DOC_TYPES[docType].label}`;
  if (b.quoteId) {
    const q = one('SELECT q.quote_no, q.business_type, c.name AS customer FROM quotes q LEFT JOIN customers c ON c.id = q.customer_id WHERE q.id = ?', Number(b.quoteId));
    if (!q) throw new HttpError(404, '견적을 찾을 수 없습니다.');
    relDir = ['quotes', q.customer || '_고객사미지정', q.business_type === 'SERVICE' ? 'AS기술지원' : '제품도입', '_첨부자료', q.quote_no].join('/');
  }
  const doc = tx(() => {
    const f = storeFile({ relDir, fileName: name, buffer: req.file.buffer, mime: req.file.mimetype, category: docType, userId: req.user.id });
    return insert('documents', {
      title: b.title || name.replace(/\.[^.]+$/, ''),
      doc_type: docType,
      domain,
      item_id: b.itemId ? Number(b.itemId) : null,
      quote_id: b.quoteId ? Number(b.quoteId) : null,
      file_id: f.id,
      description: b.description || null,
      created_by: req.user.id,
    });
  });
  res.json(one('SELECT d.*, f.original_name, f.size, f.mime FROM documents d JOIN files f ON f.id = d.file_id WHERE d.id = ?', doc));
});

r.put('/documents/:id', (req, res) => {
  const v = pick(req.body, ['title', 'doc_type', 'domain', 'item_id', 'description', 'active']);
  update('documents', Number(req.params.id), v);
  res.json(one('SELECT * FROM documents WHERE id = ?', Number(req.params.id)));
});

// 문서 목록에서 숨김(파일 자체는 보존: 발행된 견적·발송 기록이 참조할 수 있음)
r.delete('/documents/:id', (req, res) => {
  run('UPDATE documents SET active = 0 WHERE id = ?', Number(req.params.id));
  res.json({ ok: true });
});

r.get('/files/:id', (req, res) => {
  const f = fileRecord(Number(req.params.id));
  if (!f) throw new HttpError(404, '파일을 찾을 수 없습니다.');
  const disposition = req.query.download ? 'attachment' : 'inline';
  res.setHeader('Content-Type', f.mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(f.original_name)}`);
  res.setHeader('X-File-SHA256', f.sha256);
  res.sendFile(absolutePath(f));
});

// ── 통합 검색 ─────────────────────────────────────────
r.get('/search', (req, res) => {
  const q = `%${String(req.query.q || '').trim()}%`;
  if (q === '%%') return res.json({ customers: [], quotes: [], projects: [], tickets: [] });
  res.json({
    customers: all('SELECT id, name, address FROM customers WHERE active = 1 AND name LIKE ? LIMIT 8', q),
    projects: all('SELECT p.id, p.name, c.name AS customer_name, p.customer_id FROM projects p JOIN customers c ON c.id = p.customer_id WHERE p.name LIKE ? LIMIT 8', q),
    quotes: all(
      `SELECT q.id, q.quote_no, q.business_type, q.status, q.title, c.name AS customer_name FROM quotes q LEFT JOIN customers c ON c.id = q.customer_id
       WHERE q.quote_no LIKE ? OR IFNULL(q.title,'') LIKE ? OR IFNULL(c.name,'') LIKE ? ORDER BY q.id DESC LIMIT 10`,
      q, q, q,
    ),
    tickets: all('SELECT t.id, t.receipt_no, t.status, c.name AS customer_name FROM as_tickets t JOIN customers c ON c.id = t.customer_id WHERE t.receipt_no LIKE ? OR IFNULL(t.symptom,\'\') LIKE ? LIMIT 8', q, q),
  });
});

export default r;
