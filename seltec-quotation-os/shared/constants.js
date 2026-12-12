// 프런트엔드와 서버가 함께 쓰는 코드표

export const BUSINESS_TYPES = {
  PRODUCT: { label: '제품 도입', short: 'P', numberPrefix: 'SEL-Q-P' },
  SERVICE: { label: 'AS 기술지원', short: 'AS', numberPrefix: 'SEL-Q-AS' },
};

export const QUOTE_STATUS = {
  draft: { label: '작성 중', tone: 'blue' },
  review: { label: '검토 요청', tone: 'amber' },
  issued: { label: '발행 완료', tone: 'green' },
  sent: { label: '발송 완료', tone: 'green' },
  negotiating: { label: '협상 중', tone: 'amber' },
  won: { label: '수주 확정', tone: 'teal' },
  lost: { label: '실주', tone: 'gray' },
  cancelled: { label: '취소', tone: 'gray' },
};

export const REVISION_TYPES = ['최초 견적', '사양 변경', '가격 협상', '최종 확정'];

export const SERVICE_TYPES = ['유상 AS', '무상 AS', '보증수리', '정기점검', '장비 개선', '기술지원'];
export const FREE_SERVICE_TYPES = ['무상 AS', '보증수리'];

export const AS_TICKET_STATUS = ['접수', '견적', '작업예정', '작업중', '완료', '취소'];

// 제품 도입 견적 라인 종류
export const PRODUCT_LINE_KINDS = {
  option: '옵션',
  part: '부속품',
  install: '설치시운전',
  freight: '운송비',
  custom: '맞춤 제작',
  discount: '할인',
};

// AS 견적 비용 분류 (출력 순서)
export const SERVICE_COST_CATEGORIES = [
  { key: 'parts', label: '교체 부품비' },
  { key: 'labor', label: '기술지원 인건비' },
  { key: 'travel', label: '출장비' },
  { key: 'freight', label: '운송비' },
  { key: 'repair', label: '수리비' },
  { key: 'consumable', label: '소모품비' },
  { key: 'outsourcing', label: '외주 작업비' },
  { key: 'etc', label: '기타 비용' },
];

// 표준가격 품목 분류
export const PRODUCT_PRICE_CATEGORIES = {
  product: '제품',
  option: '옵션',
  part: '부속품',
  install: '설치시운전',
  freight: '운송비',
};

export const SERVICE_PRICE_CATEGORIES = {
  part: '부품 표준 판매가',
  labor_hour: '엔지니어 시간당 기술지원비',
  labor_day: '엔지니어 일일 기술지원비',
  travel_region: '지역별 출장비',
  travel_urgent: '긴급 출장비',
  inspection: '정기점검 비용',
  maintenance: '장비별 유지보수 비용',
  etc: '기타 기술지원 비용',
};

// AS 표준가격 분류 → 견적 비용 분류
export const SERVICE_PRICE_TO_COST = {
  part: 'parts',
  labor_hour: 'labor',
  labor_day: 'labor',
  travel_region: 'travel',
  travel_urgent: 'travel',
  inspection: 'repair',
  maintenance: 'repair',
  etc: 'etc',
};

export const PRICE_STATUS = {
  pending: '승인 대기',
  approved: '승인',
  rejected: '반려',
  superseded: '이전 단가',
};

export const DOC_TYPES = {
  brochure: { label: '제품 브로셔', domain: 'PRODUCT' },
  spec: { label: '기술사양서', domain: 'PRODUCT' },
  company: { label: '회사소개서', domain: 'COMMON' },
  site_photo: { label: '현장 사진', domain: 'SERVICE' },
  inspection_report: { label: '점검 결과서', domain: 'SERVICE' },
  part_doc: { label: '교체 부품 자료', domain: 'SERVICE' },
  work_scope: { label: '작업 범위 설명서', domain: 'SERVICE' },
  other: { label: '기타 자료', domain: 'COMMON' },
};

export const ROLES = { admin: '관리자', manager: '승인권자', staff: '담당자' };
