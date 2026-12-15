-- SELTEC Quotation OS V1.1 schema (SQLite)
-- 공식 발행된 견적 버전(quote_versions.status='issued')과 저장 파일(files)은 트리거로 수정·삭제가 차단된다.

CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  dept TEXT,
  role TEXT NOT NULL CHECK (role IN ('admin','manager','staff')),
  password_hash TEXT NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_by INTEGER
);

CREATE TABLE IF NOT EXISTS sequences (key TEXT PRIMARY KEY, value INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  biz_no TEXT,
  ceo TEXT,
  industry TEXT,
  address TEXT,
  phone TEXT,
  fax TEXT,
  email TEXT,
  memo TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  name TEXT NOT NULL,
  dept TEXT,
  title TEXT,
  email TEXT,
  phone TEXT,
  mobile TEXT,
  is_primary INTEGER NOT NULL DEFAULT 0,
  memo TEXT,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS sites (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  name TEXT NOT NULL,
  address TEXT,
  region TEXT,
  phone TEXT,
  memo TEXT,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  name TEXT NOT NULL,
  business_type TEXT CHECK (business_type IN ('PRODUCT','SERVICE')),
  status TEXT NOT NULL DEFAULT '진행',
  memo TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- 표준가격 품목 (PRODUCT: 제품/옵션/부속품/설치/운송, SERVICE: 부품/인건비/출장비/점검/유지보수/기타)
CREATE TABLE IF NOT EXISTS price_items (
  id INTEGER PRIMARY KEY,
  domain TEXT NOT NULL CHECK (domain IN ('PRODUCT','SERVICE')),
  category TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  spec TEXT,
  parent_id INTEGER REFERENCES price_items(id), -- (이전 버전) 상위 제품. 지금은 item_products 를 쓴다
  region TEXT,
  equipment_model TEXT,
  description TEXT,
  default_notes TEXT,
  web_url TEXT,
  specification TEXT,      -- 규격 (예: 220V · 1HP · 500L/h). 견적서에는 출력하지 않고 기록·참고용
  spec_details TEXT,       -- 상세 사양 표 JSON [{label, value}]
  lead_time TEXT,          -- 기본 납기 (제품을 견적에 넣으면 납기 칸에 자동 입력)
  warranty_months INTEGER, -- 무상 보증기간(개월). 설치 장비 등록 시 보증 만료일 계산에 사용
  group_name TEXT,         -- 세부 분류 (예: 밸브, 센서, 자동화). 옵션·부속품을 묶어 찾을 때 사용
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (domain, code)
);

-- 옵션·부속품·설치시운전·운송비 ↔ 쓸 수 있는 제품 (여러 제품에 연결, 연결이 없으면 모든 제품 공통)
CREATE TABLE IF NOT EXISTS item_products (
  item_id INTEGER NOT NULL REFERENCES price_items(id),
  product_id INTEGER NOT NULL REFERENCES price_items(id),
  PRIMARY KEY (item_id, product_id)
);
CREATE INDEX IF NOT EXISTS idx_item_products_product ON item_products(product_id);

-- 가격 등록/승인 이력: 승인(approved)된 가격만 공식 단가로 사용된다.
CREATE TABLE IF NOT EXISTS price_versions (
  id INTEGER PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES price_items(id),
  price INTEGER NOT NULL CHECK (price >= 0),
  effective_from TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected','superseded')),
  note TEXT,
  requested_by INTEGER REFERENCES users(id),
  requested_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  decided_by INTEGER REFERENCES users(id),
  decided_at TEXT,
  decision_note TEXT
);

CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY,
  original_name TEXT NOT NULL,
  stored_path TEXT NOT NULL UNIQUE,
  mime TEXT,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  category TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  doc_type TEXT NOT NULL,
  domain TEXT NOT NULL CHECK (domain IN ('PRODUCT','SERVICE','COMMON')),
  item_id INTEGER REFERENCES price_items(id),
  quote_id INTEGER REFERENCES quotes(id),
  file_id INTEGER NOT NULL REFERENCES files(id),
  description TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS equipment (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  site_id INTEGER REFERENCES sites(id),
  item_id INTEGER REFERENCES price_items(id),
  model TEXT NOT NULL,
  serial_no TEXT,
  install_date TEXT,
  warranty_months INTEGER,
  warranty_end TEXT,
  status TEXT NOT NULL DEFAULT '가동',
  memo TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS as_tickets (
  id INTEGER PRIMARY KEY,
  receipt_no TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  contact_id INTEGER REFERENCES contacts(id),
  site_id INTEGER REFERENCES sites(id),
  equipment_id INTEGER REFERENCES equipment(id),
  received_at TEXT NOT NULL,
  channel TEXT,
  service_type TEXT NOT NULL,
  symptom TEXT,
  request TEXT,
  status TEXT NOT NULL DEFAULT '접수' CHECK (status IN ('접수','견적','작업예정','작업중','완료','취소')),
  engineer TEXT,
  visit_date TEXT,
  completed_at TEXT,
  result TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS quotes (
  id INTEGER PRIMARY KEY,
  quote_no TEXT NOT NULL UNIQUE,
  business_type TEXT NOT NULL CHECK (business_type IN ('PRODUCT','SERVICE')),
  customer_id INTEGER REFERENCES customers(id),
  project_id INTEGER REFERENCES projects(id),
  as_ticket_id INTEGER REFERENCES as_tickets(id),
  title TEXT,
  service_type TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','review','issued','sent','negotiating','won','lost','cancelled')),
  owner_id INTEGER REFERENCES users(id),
  won_amount INTEGER,
  won_at TEXT,
  closed_note TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS quote_versions (
  id INTEGER PRIMARY KEY,
  quote_id INTEGER NOT NULL REFERENCES quotes(id),
  version_no INTEGER NOT NULL,
  label TEXT NOT NULL,
  revision_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued')),
  data_json TEXT NOT NULL,
  supply_amount INTEGER NOT NULL DEFAULT 0,
  vat_amount INTEGER NOT NULL DEFAULT 0,
  total_amount INTEGER NOT NULL DEFAULT 0,
  change_note TEXT,
  pdf_file_id INTEGER REFERENCES files(id),
  detail_pdf_file_id INTEGER REFERENCES files(id),
  pdf_sha256 TEXT,
  issued_at TEXT,
  issued_by INTEGER REFERENCES users(id),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (quote_id, version_no)
);

CREATE TABLE IF NOT EXISTS quote_events (
  id INTEGER PRIMARY KEY,
  quote_id INTEGER NOT NULL REFERENCES quotes(id),
  version_id INTEGER REFERENCES quote_versions(id),
  event TEXT NOT NULL,
  detail TEXT,
  user_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS quote_comments (
  id INTEGER PRIMARY KEY,
  quote_id INTEGER NOT NULL REFERENCES quotes(id),
  version_id INTEGER REFERENCES quote_versions(id),
  kind TEXT NOT NULL DEFAULT 'comment' CHECK (kind IN ('comment','negotiation','customer')),
  body TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS emails (
  id INTEGER PRIMARY KEY,
  quote_id INTEGER REFERENCES quotes(id),
  version_id INTEGER REFERENCES quote_versions(id),
  business_type TEXT,
  customer_id INTEGER REFERENCES customers(id),
  from_addr TEXT,
  to_addrs TEXT NOT NULL,
  cc_addrs TEXT,
  bcc_addrs TEXT,
  subject TEXT NOT NULL,
  body_html TEXT NOT NULL,
  body_text TEXT,
  attachments_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL CHECK (status IN ('sending','sent','failed')),
  error_code TEXT,
  error_message TEXT,
  message_id TEXT,
  smtp_response TEXT,
  retry_of INTEGER REFERENCES emails(id),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  sent_at TEXT
);

CREATE TABLE IF NOT EXISTS ai_logs (
  id INTEGER PRIMARY KEY,
  feature TEXT NOT NULL,
  business_type TEXT,
  quote_id INTEGER,
  provider TEXT NOT NULL,
  input_json TEXT,
  output_json TEXT,
  status TEXT NOT NULL,
  error TEXT,
  accepted INTEGER,
  user_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE INDEX IF NOT EXISTS idx_quotes_customer ON quotes(customer_id);
CREATE INDEX IF NOT EXISTS idx_quotes_type_status ON quotes(business_type, status);
CREATE INDEX IF NOT EXISTS idx_versions_quote ON quote_versions(quote_id);
CREATE INDEX IF NOT EXISTS idx_price_versions_item ON price_versions(item_id, status);
CREATE INDEX IF NOT EXISTS idx_emails_quote ON emails(quote_id);
CREATE INDEX IF NOT EXISTS idx_tickets_equipment ON as_tickets(equipment_id);

-- 발행된 견적 버전은 변경/삭제 불가
CREATE TRIGGER IF NOT EXISTS trg_issued_version_no_update
BEFORE UPDATE ON quote_versions WHEN OLD.status = 'issued'
BEGIN SELECT RAISE(ABORT, 'ISSUED_VERSION_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS trg_issued_version_no_delete
BEFORE DELETE ON quote_versions WHEN OLD.status = 'issued'
BEGIN SELECT RAISE(ABORT, 'ISSUED_VERSION_IMMUTABLE'); END;

-- 저장된 파일 레코드는 추가만 가능 (덮어쓰기 금지)
CREATE TRIGGER IF NOT EXISTS trg_files_no_update
BEFORE UPDATE ON files
BEGIN SELECT RAISE(ABORT, 'FILE_RECORD_IMMUTABLE'); END;

-- 파일 레코드 삭제: 자료실 자료(브로셔 등) 중 어디에도 쓰이지 않은 파일만 지울 수 있다.
-- 견적서 PDF·견적 데이터·로고, 자료 목록에 남아 있는 파일, 메일 발송 기록에 들어간 파일은 지울 수 없다.
CREATE TRIGGER IF NOT EXISTS trg_files_delete_guard
BEFORE DELETE ON files
WHEN OLD.category IS NULL
  OR OLD.category NOT IN ('brochure','spec','company','site_photo','inspection_report','part_doc','work_scope','other')
  OR EXISTS (SELECT 1 FROM documents WHERE file_id = OLD.id)
  OR EXISTS (SELECT 1 FROM quote_versions WHERE pdf_file_id = OLD.id OR detail_pdf_file_id = OLD.id)
  OR EXISTS (SELECT 1 FROM emails e, json_each(e.attachments_json) a WHERE json_extract(a.value, '$.fileId') = OLD.id)
BEGIN SELECT RAISE(ABORT, 'FILE_RECORD_IMMUTABLE'); END;

-- 자료 삭제: 공식 발행된 견적의 첨부자료이거나 메일로 보낸(보내려던) 자료는 지울 수 없다(목록에서 숨기기만).
CREATE TRIGGER IF NOT EXISTS trg_documents_delete_guard
BEFORE DELETE ON documents
WHEN EXISTS (SELECT 1 FROM quote_versions v, json_each(v.data_json, '$.attachments') a WHERE v.status = 'issued' AND a.value = OLD.id)
  OR EXISTS (SELECT 1 FROM emails e, json_each(e.attachments_json) a WHERE json_extract(a.value, '$.fileId') = OLD.file_id)
BEGIN SELECT RAISE(ABORT, 'DOCUMENT_IN_USE'); END;

-- 발송 기록은 'sending' 상태에서 결과(sent/failed)로 한 번만 확정된다
CREATE TRIGGER IF NOT EXISTS trg_emails_finalized
BEFORE UPDATE ON emails WHEN OLD.status <> 'sending'
BEGIN SELECT RAISE(ABORT, 'EMAIL_LOG_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS trg_emails_no_delete
BEFORE DELETE ON emails
BEGIN SELECT RAISE(ABORT, 'EMAIL_LOG_IMMUTABLE'); END;
