import { one, run } from './db.js';
import { decryptSecret, encryptSecret } from './security.js';

// 회사 정보 기본값: 고객이 제공한 기존 셀텍 공식 견적서 양식 기준 (환경설정에서 수정 가능)
export const DEFAULTS = {
  company: {
    name: '(주)셀텍',
    nameEn: 'SELTEC Co., Ltd.',
    slogan: '인간의 삶의 질과 환경을 생각하는 기업',
    address: '경기도 화성시 향남읍 토성로 310-21',
    tel: '+82-31-366-3817',
    fax: '+82-31-366-5124',
    web: 'www.selteceng.com',
    email: 'seltec@daum.net',
    ceo: '',
    bizNo: '',
    bankAccount: '', // 견적서 입금계좌 (예: ○○은행 000-000000-00-000 예금주 ㈜셀텍) — 비어 있으면 견적서에 표시하지 않음
    logoFileId: null,
  },
  quote: {
    vatRate: 10,
    minRows: 16,
    product: {
      validity: '발행일로부터 1개월',
      delivery: '발주서 계약후 60일 이내',
      paymentTerms: '발주서 계약금 50%, 설치완료후 2주 이내 잔금',
    },
    service: {
      validity: '발행일로부터 1개월',
      delivery: '',
      paymentTerms: '작업 완료 후 30일 이내 현금 결제',
    },
  },
  smtp: {
    host: 'smtp.daum.net',
    port: 465,
    secure: true,
    user: '',
    fromName: '(주)셀텍',
    fromAddress: '',
    replyTo: '',
    defaultCc: '',
    defaultBcc: '',
    timeoutSec: 30,
  },
  email: {
    PRODUCT: {
      subject: '[(주)셀텍] {customer} - {project} 견적서 송부 ({quoteNo} {version})',
      greeting:
        '안녕하십니까, {customer} {contact}님.\n인간의 삶의 질과 환경을 생각하는 기업 (주)셀텍입니다.\n\n귀사의 무궁한 발전을 기원하며, 요청하신 {project} 관련 제품 도입 견적서를 아래와 같이 송부드립니다.',
      closing: '검토 후 궁금하신 사항이나 사양 조정이 필요하시면 언제든지 연락 주시기 바랍니다.\n감사합니다.',
    },
    SERVICE: {
      subject: '[(주)셀텍] {customer} - {equipment} AS·기술지원 견적서 송부 ({quoteNo} {version})',
      greeting:
        '안녕하십니까, {customer} {contact}님.\n(주)셀텍 기술지원팀입니다.\n\n접수해 주신 장비 AS 및 기술지원 요청({receiptNo})에 대하여 점검 내용과 작업 범위, 견적을 아래와 같이 안내드립니다.',
      closing: '작업 일정은 견적 승인 후 협의하여 확정하겠습니다. 추가로 확인이 필요한 사항은 연락 주시기 바랍니다.\n감사합니다.',
    },
    signature: '(주)셀텍 {owner}\nTEL {tel} | FAX {fax}\n{address}\n{web} | {email}',
  },
  ai: {
    enabled: true,
    model: 'claude-opus-5-5',
    effort: 'medium',
  },
};

const SECRET_KEYS = new Set(['smtp_pass', 'anthropic_api_key']);

// 예전 기본 메일 제목(업체명 없음). 메일 문구 화면에서 다른 칸만 고쳐 저장하면 이 제목이 그대로 저장되어 있으므로
// 이 값이면 새 기본 제목을 쓴다. 직접 바꿔 저장한 제목은 그대로 둔다.
const LEGACY_EMAIL_SUBJECTS = {
  PRODUCT: ['[(주)셀텍] {project} 견적서 송부 ({quoteNo} {version})'],
  SERVICE: ['[(주)셀텍] {equipment} AS·기술지원 견적서 송부 ({quoteNo} {version})'],
};

function dropLegacy(key, stored) {
  if (key !== 'email' || !stored) return stored;
  const out = { ...stored };
  for (const [type, olds] of Object.entries(LEGACY_EMAIL_SUBJECTS)) {
    if (out[type] && olds.includes(out[type].subject)) {
      out[type] = { ...out[type] };
      delete out[type].subject;
    }
  }
  return out;
}

function deepMerge(base, over) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) {
    out[k] = typeof v === 'object' && v !== null && !Array.isArray(v) && typeof base[k] === 'object' ? deepMerge(base[k], v) : v;
  }
  return out;
}

export function getSetting(key) {
  const row = one('SELECT value FROM settings WHERE key = ?', key);
  if (SECRET_KEYS.has(key)) return row ? decryptSecret(row.value) : '';
  const stored = dropLegacy(key, row ? JSON.parse(row.value) : undefined);
  return DEFAULTS[key] !== undefined ? deepMerge(DEFAULTS[key], stored) : stored;
}

export function setSetting(key, value, userId = null) {
  const stored = SECRET_KEYS.has(key) ? encryptSecret(value) : JSON.stringify(value);
  run(
    `INSERT INTO settings(key, value, updated_at, updated_by) VALUES (?, ?, datetime('now','localtime'), ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    key,
    stored,
    userId,
  );
}

export function hasSecret(key) {
  return Boolean(one("SELECT value FROM settings WHERE key = ? AND value <> ''", key));
}

/** 환경변수(SMTP_PASS, ANTHROPIC_API_KEY)가 있으면 우선 사용 */
export function smtpPassword() {
  return process.env.SMTP_PASS || getSetting('smtp_pass');
}

export function anthropicKey() {
  return process.env.ANTHROPIC_API_KEY || getSetting('anthropic_api_key');
}
