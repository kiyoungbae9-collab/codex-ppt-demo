// 디지털 트윈: DB(원본)의 내용을 사람이 읽는 MD 파일로 한 방향 복제한다.
// - DB → MD 한 방향이다. MD를 고쳐도 DB는 바뀌지 않고, 다음 저장 때 DB 내용으로 다시 쓰인다.
// - 바뀐 파일만 다시 쓰고, 없어진 기록의 파일은 지운다 (이 시스템이 만든 표시가 있는 파일만).
// - 트윈 폴더가 git 저장소이면 자동으로 커밋하고, 원격(origin)이 있으면 몇 분마다 올린다(push).
// - 비밀번호·세션·메일 서버 비밀번호·API 키 같은 비밀 값은 넣지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { all } from './db.js';
import { BUSINESS_TYPES, DOC_TYPES, PRICE_STATUS, PRODUCT_PRICE_CATEGORIES, QUOTE_STATUS, ROLES, SERVICE_PRICE_CATEGORIES } from '../shared/constants.js';
import { computeQuote, formatWon } from '../shared/calc.js';

export const TWIN_MARK = 'twin: seltec-quotation-os';

const COMMENT_KIND = { comment: '내부 코멘트', negotiation: '협상 내용', customer: '고객 요청' };
const EMAIL_STATUS = { sending: '보내는 중', sent: '발송 완료', failed: '실패' };
const VERSION_STATUS = { draft: '작성 중', issued: '공식 발행' };

// ── 글자 다듬기 ─────────────────────────────────────────
const blank = (v) => v === null || v === undefined || v === '';
const cell = (v) => (blank(v) ? '' : String(v).replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|'));
const won = (n) => (blank(n) ? '' : `${formatWon(n)}원`);
const yaml = (v) => (typeof v === 'number' ? String(v) : JSON.stringify(String(v)));
const active = (v) => (v ? '사용' : '보관');

function front(meta) {
  const lines = ['---', TWIN_MARK];
  for (const [k, v] of Object.entries(meta)) if (!blank(v)) lines.push(`${k}: ${yaml(v)}`);
  return `${lines.join('\n')}\n---\n\n`;
}

function table(headers, rows) {
  if (!rows.length) return '_없음_\n';
  return `${[`| ${headers.join(' | ')} |`, `|${headers.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n')}\n`;
}

/** 값이 있는 항목만 "- **라벨**: 값" 목록으로 */
function fields(pairs) {
  const out = pairs.filter(([, v]) => !blank(v)).map(([k, v]) => `- **${k}**: ${String(v).replace(/\r?\n/g, ' / ')}`);
  return out.length ? `${out.join('\n')}\n` : '';
}

const section = (title, text) => (blank(text) ? '' : `\n## ${title}\n\n${String(text).trim()}\n`);

/** 파일 이름에 쓸 수 없는 글자를 바꾼다 */
export function safeName(s, max = 60) {
  const t = String(s ?? '').normalize('NFC').replace(/[\\/:*?"<>|#%[\]\x00-\x1f]/g, '_').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
  return (t || '이름없음').slice(0, max).trim();
}

const PATHS = {
  quote: (q) => `견적/${safeName(q.quote_no)}.md`,
  customer: (c) => `고객사/${String(c.id).padStart(4, '0')}_${safeName(c.name)}.md`,
  ticket: (t) => `AS접수/${safeName(t.receipt_no)}.md`,
  item: (i) => `품목/${i.domain === 'SERVICE' ? 'AS' : '제품'}/${safeName(i.code)}.md`,
};

function link(from, to, text) {
  const href = path.posix.relative(path.posix.dirname(from), to).replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');
  return `[${String(text ?? '').replace(/[[\]]/g, '')}](${href})`;
}

function quoteRowCells(r) {
  if (r.type === 'subtotal') return ['', `**${r.label}**`, '', '', '', `**${won(r.amount)}**`, ''];
  if (r.type === 'group') return [r.no, `**${r.name}**`, '', '', '', '', ''];
  return [r.no ?? '', r.level ? `└ ${r.name || ''}` : r.name, r.spec, r.qty, blank(r.unitPrice) ? '' : won(r.unitPrice), won(r.amount), r.note];
}

// ── DB → MD ─────────────────────────────────────────────
/** 트윈 파일 전체를 만든다: Map<상대경로, 내용> */
export function buildTwin() {
  const files = new Map();
  const users = all('SELECT id, name, dept, role, active, created_at FROM users ORDER BY id');
  const userName = new Map(users.map((u) => [u.id, u.name]));
  const uname = (id) => userName.get(id) || '';
  const who = (at, id) => [at, uname(id)].filter(Boolean).join(' ');

  const customers = all('SELECT * FROM customers ORDER BY id');
  const customerById = new Map(customers.map((c) => [c.id, c]));
  const tickets = all('SELECT * FROM as_tickets ORDER BY id');
  const ticketById = new Map(tickets.map((t) => [t.id, t]));
  const items = all('SELECT * FROM price_items ORDER BY domain, sort, id');
  const itemById = new Map(items.map((i) => [i.id, i]));
  const itemLinks = all('SELECT item_id, product_id FROM item_products');
  const productsOf = (i) => itemLinks.filter((l) => l.item_id === i.id).map((l) => itemById.get(l.product_id)).filter(Boolean);
  const linkedTo = (p) => itemLinks.filter((l) => l.product_id === p.id).map((l) => itemById.get(l.item_id)).filter(Boolean);
  const quotes = all(
    `SELECT q.*, v.label AS latest_label, v.total_amount AS latest_total, v.status AS latest_status
     FROM quotes q LEFT JOIN quote_versions v ON v.id = (SELECT id FROM quote_versions WHERE quote_id = q.id ORDER BY version_no DESC LIMIT 1)
     ORDER BY q.id`,
  );
  const docs = all('SELECT d.*, f.original_name, f.size FROM documents d JOIN files f ON f.id = d.file_id WHERE d.active = 1 ORDER BY d.id');
  const docTable = (list) => table(['제목', '종류', '파일', '등록'], list.map((d) => [d.title, DOC_TYPES[d.doc_type]?.label || d.doc_type, d.original_name, who(d.created_at, d.created_by)]));
  const approvedPrice = new Map(all("SELECT item_id, price FROM price_versions WHERE status = 'approved'").map((p) => [p.item_id, p.price]));

  // 견적
  for (const q of quotes) {
    const f = PATHS.quote(q);
    const c = customerById.get(q.customer_id);
    const t = ticketById.get(q.as_ticket_id);
    const project = q.project_id ? all('SELECT name FROM projects WHERE id = ?', q.project_id)[0] : null;
    const versions = all('SELECT * FROM quote_versions WHERE quote_id = ? ORDER BY version_no DESC', q.id);
    let md = front({
      type: 'quote', id: q.id, quote_no: q.quote_no, business_type: q.business_type, status: q.status,
      customer: c?.name, latest_version: q.latest_label, total_amount: q.latest_total, updated_at: q.updated_at,
    });
    md += `# 견적 ${q.quote_no}${q.title ? ` — ${q.title}` : ''}\n\n`;
    md += fields([
      ['업무', BUSINESS_TYPES[q.business_type]?.label],
      ['상태', QUOTE_STATUS[q.status]?.label || q.status],
      ['고객사', c ? link(f, PATHS.customer(c), c.name) : ''],
      ['프로젝트', project?.name],
      ['AS 접수', t ? link(f, PATHS.ticket(t), t.receipt_no) : ''],
      ['AS 구분', q.service_type],
      ['담당', uname(q.owner_id)],
      ['수주 금액', blank(q.won_amount) ? '' : won(q.won_amount)],
      ['수주일', q.won_at],
      ['종결 메모', q.closed_note],
      ['작성', who(q.created_at, q.created_by)],
      ['최종 수정', q.updated_at],
    ]);
    md += `\n## 버전\n\n${table(
      ['버전', '구분', '상태', '공급가액', '부가세', '합계', '발행'],
      versions.map((v) => [v.label, v.revision_type, VERSION_STATUS[v.status], won(v.supply_amount), won(v.vat_amount), won(v.total_amount), who(v.issued_at, v.issued_by)]),
    )}`;
    for (const v of versions) {
      let data = {};
      try {
        data = JSON.parse(v.data_json);
      } catch {
        // 손상된 데이터는 건너뛰고 금액만 남긴다
      }
      const h = data.header || {};
      md += `\n## ${v.label} · ${v.revision_type} · ${VERSION_STATUS[v.status]}\n\n`;
      md += fields([
        ['견적일', h.quoteDate],
        ['수신', [h.contactName, h.contactTitle].filter(Boolean).join(' ')],
        ['수신 부서', h.contactDept],
        ['수신 이메일', h.contactEmail],
        ['현장', h.siteName],
        ['유효기간', h.validity],
        ['납기', h.delivery],
        ['결제 조건', h.paymentTerms],
        ['작성자', h.ownerName],
        ['변경 사유', v.change_note],
        ['발행', who(v.issued_at, v.issued_by)],
        ['PDF SHA-256', v.pdf_sha256],
      ]);
      const calc = computeQuote(data, data.vatRate ?? 10);
      md += `\n${table(['No', '품목', '규격', '수량', '단가', '금액', '비고'], calc.rows.map(quoteRowCells))}`;
      md += `\n공급가액 ${won(v.supply_amount)} · 부가세 ${won(v.vat_amount)} · **합계 ${won(v.total_amount)}**\n`;
      if (data.notes?.length) md += `\n**특이사항**\n\n${data.notes.map((n) => `- ${n}`).join('\n')}\n`;
      if (data.requirements) md += `\n**요구사항**\n\n${data.requirements}\n`;
      if (data.internalMemo) md += `\n**내부 메모**\n\n${data.internalMemo}\n`;
    }
    const comments = all('SELECT * FROM quote_comments WHERE quote_id = ? ORDER BY id', q.id);
    md += `\n## 협상·코멘트\n\n${table(['일시', '구분', '작성자', '내용'], comments.map((x) => [x.created_at, COMMENT_KIND[x.kind] || x.kind, uname(x.user_id), x.body]))}`;
    const emails = all('SELECT created_at, sent_at, to_addrs, subject, status FROM emails WHERE quote_id = ? ORDER BY id', q.id);
    md += `\n## 메일 발송\n\n${table(['일시', '받는 사람', '제목', '결과'], emails.map((e) => [e.sent_at || e.created_at, e.to_addrs, e.subject, EMAIL_STATUS[e.status] || e.status]))}`;
    md += `\n## 첨부 자료\n\n${docTable(docs.filter((d) => d.quote_id === q.id))}`;
    const events = all('SELECT * FROM quote_events WHERE quote_id = ? ORDER BY id', q.id);
    md += `\n## 이력\n\n${table(['일시', '내용', '상세', '처리자'], events.map((e) => [e.created_at, e.event, e.detail, uname(e.user_id)]))}`;
    files.set(f, md);
  }

  // 고객사
  for (const c of customers) {
    const f = PATHS.customer(c);
    let md = front({ type: 'customer', id: c.id, name: c.name, state: active(c.active), updated_at: c.updated_at });
    md += `# 고객사 ${c.name}${c.active ? '' : ' (보관)'}\n\n`;
    md += fields([
      ['사업자번호', c.biz_no], ['대표', c.ceo], ['업종', c.industry], ['주소', c.address],
      ['전화', c.phone], ['팩스', c.fax], ['이메일', c.email], ['등록', c.created_at], ['최종 수정', c.updated_at],
    ]);
    md += section('메모', c.memo);
    const contacts = all('SELECT * FROM contacts WHERE customer_id = ? AND active = 1 ORDER BY is_primary DESC, name', c.id);
    md += `\n## 담당자\n\n${table(['이름', '부서', '직함', '이메일', '전화', '휴대폰', '주 담당', '메모'], contacts.map((x) => [x.name, x.dept, x.title, x.email, x.phone, x.mobile, x.is_primary ? '●' : '', x.memo]))}`;
    const sites = all('SELECT * FROM sites WHERE customer_id = ? AND active = 1 ORDER BY name', c.id);
    md += `\n## 사업장\n\n${table(['이름', '주소', '지역', '전화', '메모'], sites.map((x) => [x.name, x.address, x.region, x.phone, x.memo]))}`;
    const projects = all('SELECT * FROM projects WHERE customer_id = ? AND active = 1 ORDER BY id', c.id);
    md += `\n## 프로젝트\n\n${table(['이름', '업무', '상태', '메모', '등록'], projects.map((x) => [x.name, BUSINESS_TYPES[x.business_type]?.label, x.status, x.memo, x.created_at]))}`;
    const equipment = all('SELECT e.*, s.name AS site_name FROM equipment e LEFT JOIN sites s ON s.id = e.site_id WHERE e.customer_id = ? AND e.active = 1 ORDER BY e.id', c.id);
    md += `\n## 장비\n\n${table(['모델', '시리얼', '사업장', '설치일', '보증 종료', '상태', '메모'], equipment.map((x) => [x.model, x.serial_no, x.site_name, x.install_date, x.warranty_end, x.status, x.memo]))}`;
    md += `\n## 견적\n\n${table(
      ['견적번호', '업무', '제목', '상태', '최신 버전', '합계', '작성일'],
      quotes.filter((q) => q.customer_id === c.id).map((q) => [link(f, PATHS.quote(q), q.quote_no), BUSINESS_TYPES[q.business_type]?.short, q.title, QUOTE_STATUS[q.status]?.label, q.latest_label, won(q.latest_total), q.created_at?.slice(0, 10)]),
    )}`;
    md += `\n## AS 접수\n\n${table(
      ['접수번호', '접수일', '구분', '상태', '증상'],
      tickets.filter((t) => t.customer_id === c.id).map((t) => [link(f, PATHS.ticket(t), t.receipt_no), t.received_at, t.service_type, t.status, t.symptom]),
    )}`;
    files.set(f, md);
  }

  // AS 접수
  for (const t of tickets) {
    const f = PATHS.ticket(t);
    const c = customerById.get(t.customer_id);
    const contact = t.contact_id ? all('SELECT name, title, phone, mobile FROM contacts WHERE id = ?', t.contact_id)[0] : null;
    const site = t.site_id ? all('SELECT name FROM sites WHERE id = ?', t.site_id)[0] : null;
    const eq = t.equipment_id ? all('SELECT model, serial_no FROM equipment WHERE id = ?', t.equipment_id)[0] : null;
    let md = front({ type: 'as_ticket', id: t.id, receipt_no: t.receipt_no, status: t.status, customer: c?.name, updated_at: t.updated_at });
    md += `# AS 접수 ${t.receipt_no}\n\n`;
    md += fields([
      ['고객사', c ? link(f, PATHS.customer(c), c.name) : ''],
      ['담당자', contact ? [contact.name, contact.title, contact.mobile || contact.phone].filter(Boolean).join(' ') : ''],
      ['사업장', site?.name],
      ['장비', eq ? [eq.model, eq.serial_no && `S/N ${eq.serial_no}`].filter(Boolean).join(' ') : ''],
      ['접수일', t.received_at], ['접수 경로', t.channel], ['구분', t.service_type], ['상태', t.status],
      ['엔지니어', t.engineer], ['방문일', t.visit_date], ['완료일', t.completed_at],
      ['등록', who(t.created_at, t.created_by)], ['최종 수정', t.updated_at],
    ]);
    md += section('증상', t.symptom) + section('요청 사항', t.request) + section('처리 결과', t.result);
    md += `\n## 연결된 견적\n\n${table(
      ['견적번호', '상태', '최신 버전', '합계'],
      quotes.filter((q) => q.as_ticket_id === t.id).map((q) => [link(f, PATHS.quote(q), q.quote_no), QUOTE_STATUS[q.status]?.label, q.latest_label, won(q.latest_total)]),
    )}`;
    files.set(f, md);
  }

  // 품목·표준가격
  const catLabel = (i) => (i.domain === 'SERVICE' ? SERVICE_PRICE_CATEGORIES : PRODUCT_PRICE_CATEGORIES)[i.category] || i.category;
  for (const i of items) {
    const f = PATHS.item(i);
    const linkable = i.domain === 'PRODUCT' && i.category !== 'product';
    const products = productsOf(i);
    let md = front({
      type: 'price_item', id: i.id, domain: i.domain, code: i.code, name: i.name, category: i.category,
      state: active(i.active), approved_price: approvedPrice.get(i.id), updated_at: i.updated_at,
    });
    md += `# 품목 ${i.name} (${i.code})${i.active ? '' : ' (보관)'}\n\n`;
    md += fields([
      ['업무', BUSINESS_TYPES[i.domain]?.label], ['분류', catLabel(i)], ['세부 분류', i.group_name], ['규격', i.specification], ['단위', i.spec],
      ['기본 납기', i.lead_time], ['무상 보증기간', blank(i.warranty_months) ? '' : `${i.warranty_months}개월`],
      ['적용 제품', !linkable ? '' : products.length ? products.map((p) => link(f, PATHS.item(p), p.name)).join(', ') : '모든 제품 공통'],
      ['지역', i.region], ['장비 모델', i.equipment_model],
      ['공식 단가(승인)', approvedPrice.has(i.id) ? won(approvedPrice.get(i.id)) : '승인된 가격 없음'],
      ['웹 주소', i.web_url], ['등록', i.created_at], ['최종 수정', i.updated_at],
    ]);
    let specRows = [];
    try {
      specRows = JSON.parse(i.spec_details || '[]');
    } catch {
      // 손상된 값은 건너뜀
    }
    if (specRows.length) md += `\n## 상세 사양\n\n${table(['항목', '값'], specRows.map((r) => [r.label, r.value]))}`;
    md += section('설명', i.description) + section('기본 특이사항', i.default_notes);
    const children = i.category === 'product' ? linkedTo(i) : [];
    if (children.length) {
      md += `\n## 연결된 옵션·부속품\n\n${table(['분류', '세부 분류', '품목', '규격', '단위', '공식 단가'], children.map((x) => [catLabel(x), x.group_name, link(f, PATHS.item(x), x.name), x.specification, x.spec, won(approvedPrice.get(x.id))]))}`;
    }
    const prices = all('SELECT * FROM price_versions WHERE item_id = ? ORDER BY id DESC', i.id);
    md += `\n## 가격 이력\n\n${table(
      ['적용일', '가격', '상태', '요청', '처리', '메모', '처리 메모'],
      prices.map((p) => [p.effective_from, won(p.price), PRICE_STATUS[p.status] || p.status, who(p.requested_at, p.requested_by), who(p.decided_at, p.decided_by), p.note, p.decision_note]),
    )}`;
    md += `\n## 자료\n\n${docTable(docs.filter((d) => d.item_id === i.id))}`;
    files.set(f, md);
  }

  // 목록 파일
  const idx = (type, title) => front({ type }) + `# ${title}\n\n`;
  files.set('견적/목록.md', idx('quote_index', '견적 목록') + table(
    ['견적번호', '업무', '고객사', '제목', '상태', '최신 버전', '합계', '작성일'],
    [...quotes].reverse().map((q) => [link('견적/목록.md', PATHS.quote(q), q.quote_no), BUSINESS_TYPES[q.business_type]?.short, customerById.get(q.customer_id)?.name, q.title, QUOTE_STATUS[q.status]?.label, q.latest_label, won(q.latest_total), q.created_at?.slice(0, 10)]),
  ));
  files.set('고객사/목록.md', idx('customer_index', '고객사 목록') + table(
    ['고객사', '상태', '사업자번호', '주소', '전화', '견적', 'AS 접수'],
    customers.map((c) => [link('고객사/목록.md', PATHS.customer(c), c.name), active(c.active), c.biz_no, c.address, c.phone, quotes.filter((q) => q.customer_id === c.id).length, tickets.filter((t) => t.customer_id === c.id).length]),
  ));
  files.set('AS접수/목록.md', idx('as_ticket_index', 'AS 접수 목록') + table(
    ['접수번호', '접수일', '고객사', '구분', '상태', '증상'],
    [...tickets].reverse().map((t) => [link('AS접수/목록.md', PATHS.ticket(t), t.receipt_no), t.received_at, customerById.get(t.customer_id)?.name, t.service_type, t.status, t.symptom]),
  ));
  let itemIndex = idx('price_item_index', '품목·표준가격 목록');
  for (const domain of ['PRODUCT', 'SERVICE']) {
    itemIndex += `## ${BUSINESS_TYPES[domain].label}\n\n${table(
      ['분류', '품목', '코드', '규격', '단위', '공식 단가', '상태'],
      items.filter((i) => i.domain === domain).map((i) => [catLabel(i), link('품목/목록.md', PATHS.item(i), i.name), i.code, i.specification, i.spec, won(approvedPrice.get(i.id)), active(i.active)]),
    )}\n`;
  }
  files.set('품목/목록.md', itemIndex);
  files.set('사용자.md', idx('user_index', '사용자') + table(['이름', '부서', '권한', '상태', '등록'], users.map((u) => [u.name, u.dept, ROLES[u.role] || u.role, u.active ? '사용' : '사용 중지', u.created_at])));

  files.set('README.md', `${front({ type: 'readme' })}# SELTEC 견적 시스템 — 디지털 트윈

견적 시스템 DB의 내용을 사람이 읽을 수 있게 자동으로 옮겨 적은 파일입니다.

- **원본은 견적 시스템의 DB입니다.** 이 파일들은 앱에서 저장할 때마다 자동으로 다시 쓰입니다.
- 여기서 직접 고쳐도 앱에는 반영되지 않고, 다음 저장 때 DB 내용으로 되돌아갑니다. 수정은 앱에서 하세요.
- 비밀번호, 로그인 정보, 메일 서버 비밀번호, API 키는 들어 있지 않습니다. 발행된 PDF 파일 자체도 들어 있지 않고, PDF의 SHA-256 값으로 원본인지 확인할 수 있습니다.

| 구분 | 건수 |
|---|---|
| ${link('README.md', '견적/목록.md', '견적')} | ${quotes.length} |
| ${link('README.md', '고객사/목록.md', '고객사')} | ${customers.length} |
| ${link('README.md', 'AS접수/목록.md', 'AS 접수')} | ${tickets.length} |
| ${link('README.md', '품목/목록.md', '품목·표준가격')} | ${items.length} |
| ${link('README.md', '사용자.md', '사용자')} | ${users.length} |
`);
  return files;
}

function* walk(dir) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(abs);
    else if (e.isFile()) yield abs;
  }
}

function readHead(file, bytes = 64) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    const n = fs.readSync(fd, buf, 0, bytes, 0);
    return buf.subarray(0, n).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function removeEmptyDirs(dir, root) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory() && !e.name.startsWith('.')) removeEmptyDirs(path.join(dir, e.name), root);
  }
  if (dir !== root && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
}

/** 트윈 폴더에 쓴다. 바뀐 파일만 쓰고, 이 시스템이 만든 파일 중 필요 없어진 것은 지운다. */
export function writeTwin(dir) {
  const files = buildTwin();
  fs.mkdirSync(dir, { recursive: true });
  let written = 0;
  let removed = 0;
  for (const [rel, content] of files) {
    const abs = path.join(dir, rel);
    let current = null;
    try {
      current = fs.readFileSync(abs, 'utf8');
    } catch {
      // 새 파일
    }
    if (current === content) continue;
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const tmp = `${abs}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, content);
    fs.renameSync(tmp, abs);
    written++;
  }
  const wanted = new Set([...files.keys()].map((rel) => path.join(dir, rel).normalize('NFC')));
  for (const abs of walk(dir)) {
    if (!abs.endsWith('.md') || wanted.has(abs.normalize('NFC'))) continue;
    if (readHead(abs).startsWith(`---\n${TWIN_MARK}\n`)) {
      fs.unlinkSync(abs);
      removed++;
    }
  }
  if (removed) removeEmptyDirs(dir, dir);
  return { written, removed, total: files.size };
}

// ── git 자동 저장 ───────────────────────────────────────
function git(dir, args, timeout = 60_000) {
  return new Promise((resolve, reject) => {
    execFile('git', ['-C', dir, ...args], { timeout, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(err, { detail: String(stderr || err.message).trim().split('\n')[0] }));
      else resolve(String(stdout));
    });
  });
}

const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

// 같은 폴더의 git 작업은 한 번에 하나씩 (자동 올리기와 직접 호출이 겹쳐도 충돌하지 않게)
const gitLocks = new Map();
function locked(dir, fn) {
  const prev = gitLocks.get(dir) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  gitLocks.set(dir, next);
  next.finally(() => gitLocks.get(dir) === next && gitLocks.delete(dir)).catch(() => {});
  return next;
}

/** 트윈 폴더가 git 저장소이면 바뀐 내용을 커밋한다. 커밋했으면 true. */
export function commitTwin(dir) {
  return locked(dir, () => commitNow(dir));
}

async function commitNow(dir) {
  if (!fs.existsSync(path.join(dir, '.git'))) return false;
  const status = (await git(dir, ['status', '--porcelain', '--untracked-files=all'])).trim();
  if (!status) return false;
  await git(dir, ['add', '-A']);
  const count = status.split('\n').length;
  await git(dir, ['-c', 'user.name=SELTEC 견적 시스템', '-c', 'user.email=twin@seltec.local', 'commit', '-q', '-m', `자동 저장 ${stamp()} (${count}개 파일)`]);
  return true;
}

/** origin 원격이 있으면 올린다. 원격이 없으면 false. */
export function pushTwin(dir) {
  return locked(dir, () => pushNowGit(dir));
}

async function pushNowGit(dir) {
  if (!fs.existsSync(path.join(dir, '.git'))) return false;
  const remotes = (await git(dir, ['remote'])).split('\n').map((s) => s.trim());
  if (!remotes.includes('origin')) return false;
  await git(dir, ['push', '-q', '-u', 'origin', 'HEAD'], 120_000);
  return true;
}

// ── 자동 실행 ───────────────────────────────────────────
let st = null;

/** 서버 시작 시 호출: 바로 한 번 쓰고, 이후 저장 요청마다(몇 초 모아서) 그리고 주기적으로 다시 쓴다. */
export function startTwin({ dir, delayMs = 3000, sweepMs = 10 * 60_000, pushMinutes = 2, log = console } = {}) {
  stopTwin();
  st = { dir, delayMs, pushMs: pushMinutes * 60_000, log, timer: null, pushTimer: null, lastPush: 0, unpushed: true, pushFailed: false, chain: Promise.resolve() };
  st.sweep = setInterval(() => schedule(0), sweepMs);
  st.sweep.unref();
  schedule(0);
  return st;
}

export function stopTwin() {
  if (!st) return;
  clearInterval(st.sweep);
  clearTimeout(st.timer);
  clearTimeout(st.pushTimer);
  st = null;
}

/** 데이터가 바뀌었을 때 호출 (트윈이 꺼져 있으면 아무 일도 하지 않는다) */
export function markTwinDirty() {
  if (st) schedule(st.delayMs);
}

/** 테스트·스크립트용: 지금 바로 쓰고 git 작업이 끝날 때까지 기다린다 */
export async function flushTwin() {
  if (!st) return;
  clearTimeout(st.timer);
  st.timer = null;
  run();
  await st.chain;
}

function schedule(ms) {
  if (st.timer) return; // 이미 예약됨: 몇 초 안의 변경은 한 번에 모아서 쓴다
  st.timer = setTimeout(run, ms);
  st.timer.unref?.();
}

function run() {
  const s = st;
  if (!s) return;
  s.timer = null;
  try {
    const r = writeTwin(s.dir);
    if (r.written || r.removed) s.log.log(`[트윈] MD ${r.written}개 저장, ${r.removed}개 정리`);
  } catch (e) {
    s.log.error('[트윈] MD 저장 실패:', e.message);
    return;
  }
  s.chain = s.chain
    .then(async () => {
      if (await commitTwin(s.dir)) s.unpushed = true;
      if (s.unpushed) planPush(s);
    })
    .catch((e) => s.log.error('[트윈] git 저장 실패:', e.detail || e.message));
}

function planPush(s) {
  if (s.pushTimer || !fs.existsSync(path.join(s.dir, '.git'))) return;
  const wait = Math.max(0, s.lastPush + s.pushMs - Date.now());
  s.pushTimer = setTimeout(() => {
    s.pushTimer = null;
    s.chain = s.chain.then(() => pushNow(s));
  }, wait);
  s.pushTimer.unref?.();
}

async function pushNow(s) {
  s.lastPush = Date.now();
  try {
    if (await pushTwin(s.dir)) {
      if (s.pushFailed) s.log.log('[트윈] GitHub에 다시 올라가기 시작했습니다.');
      s.pushFailed = false;
    }
    s.unpushed = false;
  } catch (e) {
    if (!s.pushFailed) s.log.error('[트윈] GitHub에 올리지 못했습니다(잠시 후 다시 시도):', e.detail || e.message);
    s.pushFailed = true;
    if (st === s) planPush(s);
  }
}
