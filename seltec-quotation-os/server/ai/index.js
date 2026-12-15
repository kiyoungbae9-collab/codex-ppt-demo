// AI 지원: 규칙 기반 결과는 항상 제공, Claude API 키가 있으면 AI 분석을 함께 제공한다.
// 모든 제안은 담당자가 확인 후 [적용]해야 견적에 반영된다 (자동 확정 없음).
import { all, one, run } from '../db.js';
import { HttpError } from '../auth.js';
import { listItems, quotePrice } from '../catalog.js';
import { normalizeData, validateForIssue } from '../quotes.js';
import { equipmentHistory } from '../routes/master.js';
import { computeQuote, formatWon, todayIso } from '../../shared/calc.js';
import { FREE_SERVICE_TYPES, SERVICE_COST_CATEGORIES, SERVICE_PRICE_TO_COST } from '../../shared/constants.js';
import { AiError, askClaude, claudeAvailable } from './claude.js';

const SYSTEM = `당신은 산업용 절삭유 관리 장비 제조사 (주)셀텍의 견적 지원 AI입니다.
- 셀텍 영업·기술지원 담당자가 견적서를 작성할 때 참고할 제안만 합니다. 제안은 담당자가 확인한 뒤 확정합니다.
- 제공된 카탈로그 코드(itemCode)만 추천하고, 카탈로그에 없는 품목은 추천하지 말고 questions 에 확인 질문으로 남기세요.
- 가격을 새로 만들거나 추정하지 마세요. 고장 원인은 '추정'임을 분명히 하고 확인 방법을 함께 제시하세요.
- 한국어 비즈니스 문체로, 간결하게 작성하세요.`;

const FEATURES = {
  PRODUCT: ['requirements', 'recommend', 'review', 'similar', 'draft'],
  SERVICE: ['history', 'symptom', 'inspection', 'review', 'draft'],
};

function catalogFor(domain) {
  return listItems({ domain }).map((i) => ({
    itemCode: i.code, name: i.name, category: i.category, spec: i.spec, group: i.group_name || '', productCodes: i.product_ids.map((id) => one('SELECT code FROM price_items WHERE id = ?', id)?.code).filter(Boolean),
    description: i.description || '', equipmentModel: i.equipment_model || '', priceStatus: i.approved_price != null ? '승인' : i.pending_price != null ? '승인대기' : '미등록',
  }));
}

function itemByCode(domain, code) {
  return listItems({ domain }).find((i) => i.code === code);
}

function lineFromItem(item, qty = 1, extra = {}) {
  return { itemId: item.id, itemCode: item.code, name: item.name, spec: item.spec || '', qty, ...quotePrice(item), ...extra };
}

// ───────────────────────── 규칙 기반 ─────────────────────────
function rulesRequirements(data, input) {
  const text = `${input || ''}\n${data.requirements || ''}`;
  const items = listItems({ domain: 'PRODUCT' });
  const recs = [];
  const keywords = [
    { re: /절삭유|희석|농도|쿨런트|coolant|SMP/i, code: 'SMP-PLUS', reason: '절삭유 자동희석·공급 관련 요구' },
    { re: /정화|여과|필터|부유|슬러지|칩|CLEANFIT/i, code: 'CLEANFIT-FS', reason: '절삭유 정화·여과 관련 요구' },
  ];
  for (const k of keywords) {
    if (!k.re.test(text)) continue;
    const it = items.find((i) => i.code === k.code);
    if (!it) continue;
    const m = text.match(/(\d+)\s*(대|세트|SET|set)/);
    recs.push({ ...lineFromItem(it, m ? Number(m[1]) : 1), reason: k.reason });
  }
  for (const it of items.filter((i) => i.category === 'product' && !recs.some((r) => r.itemCode === i.code))) {
    if (text.includes(it.name)) recs.push({ ...lineFromItem(it), reason: '요구사항에 제품명이 언급됨' });
  }
  const questions = [];
  if (!/전압|V\b|볼트/.test(text)) questions.push('사용 전압(220V/380V)을 확인하세요.');
  if (!/설치|위치|레이아웃/.test(text)) questions.push('설치 위치와 배관 거리(물·압축공기·희석액)를 확인하세요.');
  if (!/납기|일정|월|주/.test(text)) questions.push('희망 납기 일정을 확인하세요.');
  if (/맞춤|주문|특수|커스텀|변경/.test(text)) questions.push('고객 맞춤 제작 사양을 [고객 맞춤 제작 사양] 항목에 구체적으로 기재하세요.');
  return { summary: text.trim() ? `요구사항에서 ${recs.length}개 제품 후보를 찾았습니다.` : '분석할 요구사항을 입력하세요.', recommendations: recs, questions };
}

function rulesRecommend(data) {
  const items = listItems({ domain: 'PRODUCT' });
  const recs = [];
  for (const g of data.groups || []) {
    const product = items.find((i) => i.id === g.itemId) || items.find((i) => i.name === g.name);
    if (!product) continue;
    const children = items.filter((i) => i.product_ids.includes(product.id));
    for (const c of children) {
      const already = (g.children || []).some((x) => x.itemId === c.id || x.name === c.name);
      if (!already) recs.push({ ...lineFromItem(c, 1, { kind: c.category === 'install' ? 'install' : c.category === 'part' ? 'part' : 'option' }), parentLineId: g.id, parentName: g.name, reason: c.category === 'install' ? '설치시운전 비용 누락 방지' : `${g.name} 관련 ${c.category === 'option' ? '옵션' : '부속품'}` });
    }
  }
  const freight = items.find((i) => i.category === 'freight');
  const hasFreight = (data.groups || []).some((g) => (g.children || []).some((c) => c.kind === 'freight'));
  if (freight && data.groups?.length && !hasFreight) recs.push({ ...lineFromItem(freight, 1, { kind: 'freight' }), parentLineId: data.groups[0].id, parentName: data.groups[0].name, reason: '운송비 포함 여부 확인 (별도라면 특이사항에 명시)' });
  return { recommendations: recs };
}

function rulesReview(data) {
  const { errors, warnings } = validateForIssue(data);
  const items = [...errors.map((m) => ({ level: 'error', message: m })), ...warnings.map((m) => ({ level: 'warning', message: m }))];
  const h = data.header;
  if (!h.contactEmail) items.push({ level: 'warning', message: '수신 담당자 이메일이 없습니다. 발송 전에 입력하세요.' });
  if (!(data.notes || []).length && data.businessType === 'PRODUCT') items.push({ level: 'info', message: '특이사항이 없습니다. 제품별 기본 특이사항(전압, 배관공사 등) 포함 여부를 확인하세요.' });
  if (data.businessType === 'PRODUCT') {
    for (const g of data.groups || []) {
      if (!(g.children || []).some((c) => c.kind === 'install')) items.push({ level: 'warning', message: `${g.name}: 설치시운전 비용이 없습니다. 별도라면 특이사항에 명시하세요.` });
    }
    if (!(data.groups || []).some((g) => (g.children || []).some((c) => c.kind === 'freight')) && !(data.notes || []).some((n) => n.includes('운송'))) {
      items.push({ level: 'info', message: '운송비 항목이 없습니다. 포함/별도 여부를 확인하세요.' });
    }
    if (!(data.attachments || []).length) items.push({ level: 'info', message: '선택된 브로셔·기술사양서가 없습니다.' });
    if (/맞춤|특수|주문/.test(data.requirements || '') && !h.customSpec) items.push({ level: 'warning', message: '요구사항에 맞춤 제작 내용이 있으나 [고객 맞춤 제작 사양]이 비어 있습니다.' });
  } else {
    const cats = new Set((data.costs || []).map((c) => c.category));
    const onsite = Boolean(data.tech.visitDate) || /현장|방문|출장/.test(`${data.tech.workScope} ${data.tech.request}`);
    if (onsite && !cats.has('travel') && !FREE_SERVICE_TYPES.includes(data.serviceType)) items.push({ level: 'warning', message: '현장 방문 작업인데 출장비가 없습니다.' });
    if (!cats.has('labor') && !FREE_SERVICE_TYPES.includes(data.serviceType)) items.push({ level: 'warning', message: '기술지원 인건비가 없습니다.' });
    if (/교체|교환/.test(data.tech.workScope || '') && !cats.has('parts')) items.push({ level: 'warning', message: '작업 범위에 부품 교체가 있으나 교체 부품비가 없습니다.' });
    if (!data.tech.visitDate) items.push({ level: 'info', message: '방문 예정일이 없습니다.' });
    if (!data.tech.engineer) items.push({ level: 'info', message: '기술지원 담당자가 지정되지 않았습니다.' });
    if (!data.tech.cause) items.push({ level: 'info', message: '예상 원인 또는 확인된 원인이 비어 있습니다.' });
    const eq = data.equipment;
    if (eq.warrantyEnd && eq.warrantyEnd >= (data.header.quoteDate || todayIso()) && !eq.warrantyApplied) items.push({ level: 'warning', message: `보증기간(${eq.warrantyEnd}까지) 내 장비입니다. 보증 적용 여부를 확인하세요.` });
    if (eq.warrantyApplied && eq.warrantyEnd && eq.warrantyEnd < (data.header.quoteDate || todayIso())) items.push({ level: 'warning', message: `보증기간이 지난 장비(${eq.warrantyEnd} 만료)에 보증 적용이 표시되어 있습니다.` });
    if (data.techDetail?.attach === false && (data.tech.inspection || '').length + (data.tech.workScope || '').length > 500) items.push({ level: 'info', message: '점검 내용이 길어 견적서 한 페이지를 넘을 수 있습니다. 기술지원 내역서 별도 첨부를 권장합니다.' });
  }
  const calc = computeQuote(data);
  return { items, totals: { supply: calc.supply, total: calc.total } };
}

function rulesSimilar(data, quoteId) {
  const names = data.businessType === 'PRODUCT' ? (data.groups || []).map((g) => g.name).filter(Boolean) : [data.equipment?.model].filter(Boolean);
  const rows = all(
    `SELECT q.id, q.quote_no, q.status, q.title, q.created_at, c.name AS customer_name, v.label, v.supply_amount, v.data_json
     FROM quotes q LEFT JOIN customers c ON c.id = q.customer_id
     JOIN quote_versions v ON v.id = (SELECT id FROM quote_versions WHERE quote_id = q.id ORDER BY (status = 'issued') DESC, version_no DESC LIMIT 1)
     WHERE q.business_type = ? AND q.id <> ? ORDER BY q.id DESC LIMIT 200`,
    data.businessType, quoteId || 0,
  );
  const scored = rows
    .map((r) => {
      const d = JSON.parse(r.data_json);
      const theirs = data.businessType === 'PRODUCT' ? (d.groups || []).map((g) => g.name) : [d.equipment?.model];
      const common = names.filter((n) => theirs.includes(n));
      const sameCustomer = d.header?.customerId && d.header.customerId === data.header.customerId;
      const score = common.length * 2 + (sameCustomer ? 1 : 0);
      return { id: r.id, quoteNo: r.quote_no, status: r.status, label: r.label, customer: r.customer_name, title: r.title, supply: r.supply_amount, createdAt: r.created_at, matched: common, sameCustomer: Boolean(sameCustomer), score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || b.id - a.id)
    .slice(0, 10);
  return { similar: scored };
}

function rulesHistory(data) {
  const eqId = data.equipment?.equipmentId;
  const history = eqId ? equipmentHistory(eqId) : [];
  const symptoms = history.map((h) => h.symptom || '').filter(Boolean);
  const words = {};
  for (const s of symptoms) for (const w of s.split(/[\s,()/]+/).filter((x) => x.length >= 2)) words[w] = (words[w] || 0) + 1;
  const repeated = Object.entries(words).filter(([, n]) => n >= 2).map(([w]) => w);
  const patterns = [];
  if (history.length >= 2) patterns.push(`최근 AS ${history.length}건 접수 이력이 있습니다.`);
  if (repeated.length) patterns.push(`반복 키워드: ${repeated.slice(0, 6).join(', ')}`);
  const last = history[0];
  const recommendations = [];
  if (repeated.length) recommendations.push('반복 증상 관련 부품의 근본 원인 점검(교체 주기, 설치 환경)을 견적 작업 범위에 포함하는 것을 검토하세요.');
  if (data.equipment?.warrantyEnd) recommendations.push(`보증기간: ${data.equipment.warrantyEnd}까지 (${data.equipment.warrantyEnd >= todayIso() ? '보증기간 내' : '보증 만료'})`);
  return {
    summary: history.length ? `이전 AS ${history.length}건, 최근 ${last.received_at} (${last.service_type} · ${last.symptom || '-'})` : '이전 AS 이력이 없습니다.',
    history: history.map((h) => ({ date: h.received_at, receiptNo: h.receipt_no, summary: `[${h.service_type}] ${h.symptom || ''}${h.result ? ` → ${h.result}` : ''}`, status: h.status })),
    patterns,
    recommendations,
  };
}

function rulesInspection(data) {
  const model = data.equipment?.model || '';
  const parts = listItems({ domain: 'SERVICE', category: 'part' }).filter((i) => !i.equipment_model || i.equipment_model === model);
  const text = `${data.tech?.symptom || ''} ${data.tech?.request || ''}`;
  const checklist = ['전원·제어반 상태 및 알람 이력 확인', '배관 연결부 누수 및 압력 확인', '센서(수위·농도) 측정값과 실측값 비교', '펌프·밸브 작동 상태 확인', '필터·스트레이너 오염 상태 확인'];
  if (/농도|희석/.test(text)) checklist.unshift('굴절계로 희석 농도 실측 후 설정값과 비교', '원액·용수 공급 압력 및 유량 확인');
  if (/수위|넘침|밸브/.test(text)) checklist.unshift('자동정수위 밸브 작동 및 플로트 상태 확인');
  const suggested = parts.filter((p) => text && p.name.split(/[\s()]+/).some((w) => w.length >= 2 && text.includes(w)));
  return {
    checklist: [...new Set(checklist)],
    parts: suggested.map((p) => ({ ...lineFromItem(p, 1, { category: 'parts' }), reason: '증상과 관련된 부품명 일치' })),
    otherParts: parts.filter((p) => !suggested.includes(p)).map((p) => ({ ...lineFromItem(p, 1, { category: 'parts' }), reason: `${p.equipment_model || '공통'} 부품` })),
  };
}

function rulesDraft(data) {
  const h = data.header;
  const calc = computeQuote(data);
  if (data.businessType === 'PRODUCT') {
    const names = (data.groups || []).map((g) => g.name).join(', ');
    return {
      paragraphs: [
        `${h.customerName || '귀사'}의 ${h.projectName || '설비 개선'} 검토에 감사드립니다.`,
        `요청하신 사양을 바탕으로 ${names || '제품'} 도입 견적(공급가 ₩${formatWon(calc.supply)}, VAT 별도)을 준비하였습니다.`,
        '설치 환경(전원, 배관, 설치 공간)에 따라 일부 사양과 비용이 조정될 수 있으며, 현장 확인을 통해 최적의 구성을 제안드리겠습니다.',
      ],
    };
  }
  const eq = data.equipment;
  return {
    workScope: data.tech.workScope || ['1. 현장 방문 및 장비 상태 점검', `2. ${data.tech.symptom ? `증상(${data.tech.symptom.split('\n')[0]}) 원인 확인` : '이상 증상 원인 확인'}`, '3. 필요 부품 교체 및 시운전', '4. 작업 결과 보고'].join('\n'),
    paragraphs: [
      `${eq.model || '장비'}${eq.serialNo ? `(S/N ${eq.serialNo})` : ''} ${data.serviceType} 요청에 대한 점검 결과와 작업 범위를 안내드립니다.`,
      data.tech.cause ? `${data.tech.causeConfirmed ? '확인된' : '예상되는'} 원인은 ${data.tech.cause.split('\n')[0]} 입니다.` : '정확한 원인은 현장 점검 후 확정하여 안내드리겠습니다.',
      `견적 금액은 공급가 ₩${formatWon(calc.supply)}(VAT 별도)이며, 작업 일정은 승인 후 협의하겠습니다.`,
    ],
  };
}

// ───────────────────────── Claude 프롬프트 ─────────────────────────
const S = {
  str: { type: 'string' },
  strArr: { type: 'array', items: { type: 'string' } },
};
const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

const CLAUDE = {
  requirements: {
    schema: obj({ summary: S.str, needs: S.strArr, recommendations: { type: 'array', items: obj({ itemCode: S.str, qty: { type: 'number' }, reason: S.str }) }, questions: S.strArr }),
    prompt: (data, input) => `고객 요구사항을 분석하고 카탈로그에서 적합한 제품/옵션을 추천하세요.\n\n[고객 요구사항]\n${input || data.requirements || '(없음)'}\n\n[현재 견적 품목]\n${JSON.stringify((data.groups || []).map((g) => ({ name: g.name, qty: g.qty, children: (g.children || []).map((c) => c.name) })))}\n\n[카탈로그]\n${JSON.stringify(catalogFor('PRODUCT'))}`,
  },
  recommend: {
    schema: obj({ recommendations: { type: 'array', items: obj({ itemCode: S.str, parentProduct: S.str, qty: { type: 'number' }, reason: S.str }) }, notes: S.strArr }),
    prompt: (data) => `현재 견적의 제품 구성을 보고 빠졌을 가능성이 있는 옵션·부속품·설치시운전·운송비를 추천하세요. parentProduct 에는 견적 내 제품명을 적으세요.\n\n[현재 견적]\n${JSON.stringify((data.groups || []).map((g) => ({ name: g.name, qty: g.qty, children: (g.children || []).map((c) => ({ kind: c.kind, name: c.name, qty: c.qty })) })))}\n[고객 요구사항]\n${data.requirements || '(없음)'}\n\n[카탈로그]\n${JSON.stringify(catalogFor('PRODUCT'))}`,
  },
  review: {
    schema: obj({ items: { type: 'array', items: obj({ level: { type: 'string', enum: ['error', 'warning', 'info'] }, message: S.str }) } }),
    prompt: (data) => `아래 ${data.businessType === 'SERVICE' ? 'AS 기술지원' : '제품 도입'} 견적서 초안에서 누락되었거나 불일치하는 사항을 검토하세요. 규칙 기반 검사에서 이미 찾은 항목은 반복하지 마세요.\n\n[견적 데이터]\n${JSON.stringify(stripForAi(data))}\n\n[규칙 기반 검사 결과]\n${JSON.stringify(rulesReview(data).items.map((i) => i.message))}`,
  },
  draft: {
    schema: obj({ subject: S.str, paragraphs: S.strArr, workScope: S.str }),
    prompt: (data) => data.businessType === 'SERVICE'
      ? `AS 기술지원 견적 메일 본문에 넣을 안내 문단(3~4개)과 작업 범위 설명(번호 목록 텍스트, workScope)을 작성하세요. 금액·원인은 데이터에 있는 그대로만 쓰세요.\n\n${JSON.stringify(stripForAi(data))}`
      : `제품 도입 견적 메일·제안서에 넣을 제안 문단(3~4개)을 작성하세요. 고객의 요구와 제품 구성의 장점을 연결하되 과장하지 마세요. workScope 는 빈 문자열로 두세요.\n\n${JSON.stringify(stripForAi(data))}`,
  },
  history: {
    schema: obj({ summary: S.str, patterns: S.strArr, recommendations: S.strArr }),
    prompt: (data, _input, ctx) => `장비의 이전 AS 이력을 분석해 반복 고장 패턴과 이번 작업에서 확인할 사항을 정리하세요.\n\n[장비] ${JSON.stringify(data.equipment)}\n[이번 증상] ${data.tech?.symptom || '(없음)'}\n[이력]\n${JSON.stringify(ctx.history)}`,
  },
  symptom: {
    schema: obj({ symptomSummary: S.str, possibleCauses: { type: 'array', items: obj({ cause: S.str, likelihood: { type: 'string', enum: ['high', 'medium', 'low'] }, check: S.str }) }, questions: S.strArr }),
    prompt: (data, input) => `고객이 전달한 고장·이상 증상을 정리하고, 추정 원인과 확인 방법을 제시하세요. 원인은 확정이 아닌 추정입니다.\n\n[장비] ${JSON.stringify(data.equipment)}\n[고객 설명]\n${input || data.tech?.symptom || ''}\n[고객 요청사항]\n${data.tech?.request || ''}\n[이전 이력]\n${JSON.stringify(data.history || [])}`,
  },
  inspection: {
    schema: obj({ checklist: S.strArr, parts: { type: 'array', items: obj({ itemCode: S.str, qty: { type: 'number' }, reason: S.str }) }, notes: S.strArr }),
    prompt: (data) => `증상과 장비를 바탕으로 현장 점검 항목과 예상 교체 부품(카탈로그 코드)을 추천하세요.\n\n[장비] ${JSON.stringify(data.equipment)}\n[증상] ${data.tech?.symptom || ''}\n[원인] ${data.tech?.cause || ''}\n[AS 카탈로그]\n${JSON.stringify(catalogFor('SERVICE'))}`,
  },
};

function stripForAi(data) {
  const { companySnapshot, attachments, ...rest } = data;
  return rest;
}

/** Claude 결과의 itemCode 를 실제 카탈로그 라인으로 변환 (카탈로그에 없는 코드는 버림) */
function resolveClaude(feature, result, data) {
  const domain = data.businessType;
  const out = { ...result };
  if (Array.isArray(result.recommendations)) {
    out.recommendations = result.recommendations
      .map((r) => {
        const it = itemByCode(domain, r.itemCode);
        if (!it) return null;
        const parent = (data.groups || []).find((g) => g.name === r.parentProduct) || (data.groups || [])[0];
        return { ...lineFromItem(it, r.qty || 1, { kind: it.category === 'product' ? undefined : it.category === 'install' ? 'install' : it.category === 'freight' ? 'freight' : it.category === 'part' ? 'part' : 'option' }), reason: r.reason, parentLineId: it.category === 'product' ? undefined : parent?.id, parentName: parent?.name };
      })
      .filter(Boolean);
  }
  if (feature === 'inspection' && Array.isArray(result.parts)) {
    out.parts = result.parts
      .map((p) => {
        const it = itemByCode('SERVICE', p.itemCode);
        return it ? { ...lineFromItem(it, p.qty || 1, { category: SERVICE_PRICE_TO_COST[it.category] || 'parts' }), reason: p.reason } : null;
      })
      .filter(Boolean);
  }
  return out;
}

export async function runAi(feature, { businessType, data: rawData, input, quoteId }, user) {
  const type = businessType === 'SERVICE' ? 'SERVICE' : 'PRODUCT';
  if (!FEATURES[type].includes(feature)) throw new HttpError(400, '지원하지 않는 AI 기능입니다.');
  const data = normalizeData(rawData, type);
  const ctx = {};
  let rules;
  switch (feature) {
    case 'requirements': rules = rulesRequirements(data, input); break;
    case 'recommend': rules = rulesRecommend(data); break;
    case 'review': rules = rulesReview(data); break;
    case 'similar': rules = rulesSimilar(data, quoteId); break;
    case 'history': rules = rulesHistory(data); ctx.history = rules.history; break;
    case 'symptom': rules = { symptomSummary: (input || data.tech.symptom || '').trim(), possibleCauses: [], questions: ['증상 발생 시점과 빈도를 확인하세요.', '최근 설비·작업 조건 변경이 있었는지 확인하세요.'] }; break;
    case 'inspection': rules = rulesInspection(data); break;
    case 'draft': rules = rulesDraft(data); break;
  }
  let ai = null;
  let aiError = null;
  const useClaude = CLAUDE[feature] && claudeAvailable();
  if (useClaude) {
    try {
      const { result, model } = await askClaude({ system: SYSTEM, prompt: CLAUDE[feature].prompt(data, input, ctx), schema: CLAUDE[feature].schema });
      ai = { ...resolveClaude(feature, result, data), model };
    } catch (e) {
      aiError = e instanceof AiError ? e.message : `AI 호출 실패: ${e.message}`;
    }
  }
  const provider = ai ? 'claude+rules' : 'rules';
  const { id } = run(
    'INSERT INTO ai_logs(feature, business_type, quote_id, provider, input_json, output_json, status, error, user_id) VALUES (?,?,?,?,?,?,?,?,?)',
    feature, type, quoteId || null, provider, JSON.stringify({ input: input || null }), JSON.stringify({ rules, ai }), aiError ? 'partial' : 'ok', aiError, user.id,
  );
  return { logId: id, feature, provider, claudeConfigured: claudeAvailable(), rules, ai, aiError };
}

export function markAccepted(logId, accepted) {
  run('UPDATE ai_logs SET accepted = ? WHERE id = ?', accepted ? 1 : 0, logId);
  return { ok: true };
}

export const AI_COST_CATEGORIES = SERVICE_COST_CATEGORIES;
