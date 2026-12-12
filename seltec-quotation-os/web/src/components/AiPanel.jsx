import { useState } from 'react';
import { api } from '../api.js';
import { navigate } from '../router.js';
import { Icon, StatusBadge, useToast, won } from './ui.jsx';
import { PriceTag } from './ItemPicker.jsx';
import { SERVICE_COST_CATEGORIES } from '@shared/constants.js';

const uid = () => Math.random().toString(36).slice(2, 10);

const FEATURES = {
  PRODUCT: [
    { key: 'requirements', label: '요구사항 분석', input: true, hint: '고객 요구사항을 붙여넣으면 제품·옵션 후보와 확인 질문을 정리합니다.' },
    { key: 'recommend', label: '제품·옵션 추천', hint: '현재 구성에서 빠진 옵션·부속품·설치시운전·운송비를 찾습니다.' },
    { key: 'review', label: '누락사항 검토', hint: '발행 전 누락·불일치 사항을 검토합니다.' },
    { key: 'similar', label: '유사 견적 검색', hint: '같은 제품·고객의 과거 견적을 찾습니다.' },
    { key: 'draft', label: '제안·이메일 문구', hint: '이메일·제안서 문구 초안을 만듭니다.' },
  ],
  SERVICE: [
    { key: 'history', label: '장비 이력 분석', hint: '대상 장비의 이전 AS 이력과 반복 고장을 분석합니다.' },
    { key: 'symptom', label: '고장 증상 정리', input: true, hint: '고객이 설명한 증상을 정리하고 추정 원인을 제시합니다.' },
    { key: 'inspection', label: '점검 항목·교체 부품', hint: '현장 점검 체크리스트와 예상 교체 부품을 추천합니다.' },
    { key: 'review', label: '누락사항 확인', hint: '출장비·인건비·보증 적용 등 누락을 확인합니다.' },
    { key: 'draft', label: '작업 범위·이메일 문구', hint: '작업 범위 설명과 이메일 문구 초안을 만듭니다.' },
  ],
};

const LEVEL = { error: ['red', '오류'], warning: ['amber', '확인'], info: ['gray', '참고'] };

function mergeBy(a = [], b = [], key) {
  const out = [];
  const seen = new Set();
  for (const [src, list] of [['AI', a], ['규칙', b]]) {
    for (const x of list || []) {
      const k = key(x);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ ...x, _src: src });
    }
  }
  return out;
}

export default function AiPanel({ businessType, data, quoteId, readOnly, apply }) {
  const toast = useToast();
  const [feature, setFeature] = useState(FEATURES[businessType][0].key);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [applied, setApplied] = useState({});
  const f = FEATURES[businessType].find((x) => x.key === feature);

  const run = async () => {
    setBusy(true);
    setRes(null);
    setApplied({});
    try {
      const r = await api.post(`/api/ai/${feature}`, { businessType, data, input: input || undefined, quoteId });
      setRes(r);
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const accept = (key, fn) => {
    if (readOnly) return toast('발행된 버전은 수정할 수 없습니다. 새 버전을 만든 뒤 적용하세요.', 'err');
    fn();
    setApplied((x) => ({ ...x, [key]: true }));
    if (res?.logId) api.post(`/api/ai/logs/${res.logId}/accept`, { accepted: true }).catch(() => {});
    toast('제안을 반영했습니다. 내용을 확인하세요.', 'ok');
  };
  const ApplyBtn = ({ k, label = '적용', fn }) => (
    <button className={`btn sm ${applied[k] ? '' : 'green-o'}`} disabled={applied[k] || readOnly} onClick={() => accept(k, fn)}>
      {applied[k] ? <><Icon name="check" size={13} />적용됨</> : label}
    </button>
  );

  const ai = res?.ai || {};
  const rules = res?.rules || {};

  const lineRow = (x, i, onApply) => (
    <div className="sugg" key={`${x.itemCode}-${i}`}>
      <div className="grow">
        <div className="row" style={{ gap: 6 }}>
          <b>{x.name}</b>
          {x.parentName && <span className="muted small">→ {x.parentName}</span>}
          <span className={`tag ${x._src === 'AI' ? 'blue' : 'gray'}`}>{x._src}</span>
        </div>
        <div className="small muted">{x.reason}</div>
        <div className="small">수량 {x.qty} · 단가 {won(x.unitPrice)}원 <PriceTag source={x.priceSource} /></div>
      </div>
      <ApplyBtn k={`l-${x.itemCode}-${x.parentLineId || ''}`} fn={onApply} />
    </div>
  );

  const list = (title, items, render) =>
    items?.length ? (
      <div className="ai-sec">
        <h5>{title}</h5>
        {items.map(render)}
      </div>
    ) : null;

  const textList = (title, items, src) =>
    list(title, items, (t, i) => (
      <div className="ai-li" key={i}>• {t} {src && <span className={`tag ${src === 'AI' ? 'blue' : 'gray'}`}>{src}</span>}</div>
    ));

  const renderResult = () => {
    if (!res) return null;
    switch (feature) {
      case 'requirements':
      case 'recommend': {
        const recs = mergeBy(ai.recommendations, rules.recommendations, (x) => `${x.itemCode}-${x.parentLineId || ''}`);
        return (
          <>
            {(ai.summary || rules.summary) && <p className="ai-p">{ai.summary || rules.summary}</p>}
            {textList('고객 요구 정리', ai.needs, 'AI')}
            {list('추천 품목', recs, (x, i) =>
              lineRow(x, i, () => (x.parentLineId ? apply.addChild(x.parentLineId, { ...x, id: uid() }) : apply.addGroup({ ...x, id: uid() }))),
            )}
            {!recs.length && <p className="muted small">추천할 품목이 없습니다.</p>}
            {textList('확인 질문', [...(ai.questions || []), ...(rules.questions || []).filter((q) => !(ai.questions || []).includes(q))])}
            {textList('참고', ai.notes, 'AI')}
          </>
        );
      }
      case 'review': {
        const items = mergeBy(ai.items, rules.items, (x) => x.message);
        return list(`검토 결과 (${items.length}건)`, items, (x, i) => (
          <div className="ai-li row" key={i} style={{ alignItems: 'flex-start' }}>
            <span className={`tag ${LEVEL[x.level]?.[0] || 'gray'}`}>{LEVEL[x.level]?.[1] || x.level}</span>
            <span className="grow">{x.message}</span>
            <span className={`tag ${x._src === 'AI' ? 'blue' : 'gray'}`}>{x._src}</span>
          </div>
        )) || <p className="muted">누락 사항이 발견되지 않았습니다.</p>;
      }
      case 'similar':
        return list('유사 견적', rules.similar, (x) => (
          <div className="sugg click" key={x.id} onClick={() => navigate(`/quotes/${x.id}`)}>
            <div className="grow">
              <div className="row" style={{ gap: 6 }}><b>{x.quoteNo}</b> <span className="muted small">{x.label}</span> <StatusBadge status={x.status} /></div>
              <div className="small">{x.customer} · {x.title}</div>
              <div className="small muted">일치: {x.matched.join(', ') || '-'}{x.sameCustomer ? ' · 동일 고객' : ''} · 공급가 {won(x.supply)}원</div>
            </div>
            <Icon name="chevronRight" size={16} />
          </div>
        )) || <p className="muted">유사 견적이 없습니다.</p>;
      case 'draft': {
        const paragraphs = ai.paragraphs?.length ? ai.paragraphs : rules.paragraphs || [];
        const scope = ai.workScope || rules.workScope;
        const text = paragraphs.join('\n\n');
        return (
          <>
            {ai.subject && <div className="ai-sec"><h5>제목 제안</h5><div className="ai-li">{ai.subject}</div></div>}
            <div className="ai-sec">
              <h5>본문 문구 <span className={`tag ${ai.paragraphs?.length ? 'blue' : 'gray'}`}>{ai.paragraphs?.length ? 'AI' : '규칙'}</span></h5>
              {paragraphs.map((p, i) => <p className="ai-p" key={i}>{p}</p>)}
              <div className="row">
                <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(text); toast('복사했습니다. 이메일 작성 화면에 붙여넣으세요.', 'ok'); }}><Icon name="copy" size={13} />복사</button>
                <ApplyBtn k="draft-mail" label="이메일 문구로 저장" fn={() => apply.setField(['emailPrefs', 'intro'], text)} />
              </div>
            </div>
            {businessType === 'SERVICE' && scope && (
              <div className="ai-sec">
                <h5>작업 범위</h5>
                <pre className="ai-pre">{scope}</pre>
                <ApplyBtn k="scope" label="작업 범위에 적용" fn={() => apply.setField(['tech', 'workScope'], scope)} />
              </div>
            )}
          </>
        );
      }
      case 'history':
        return (
          <>
            <p className="ai-p">{ai.summary || rules.summary}</p>
            {textList('반복 패턴', [...(ai.patterns || []), ...(rules.patterns || [])])}
            {textList('이번 작업 확인 사항', [...(ai.recommendations || []), ...(rules.recommendations || [])])}
            {rules.history?.length > 0 && <ApplyBtn k="hist" label={`이전 AS 이력 ${rules.history.length}건 견적에 반영`} fn={() => apply.setField(['history'], rules.history)} />}
          </>
        );
      case 'symptom':
        return (
          <>
            {(ai.symptomSummary || rules.symptomSummary) && (
              <div className="ai-sec">
                <h5>증상 정리</h5>
                <p className="ai-p">{ai.symptomSummary || rules.symptomSummary}</p>
                <ApplyBtn k="sym" label="고장·이상 증상에 적용" fn={() => apply.setField(['tech', 'symptom'], ai.symptomSummary || rules.symptomSummary)} />
              </div>
            )}
            {list('추정 원인 (확정 아님)', ai.possibleCauses, (c, i) => (
              <div className="sugg" key={i}>
                <div className="grow">
                  <div className="row" style={{ gap: 6 }}><b>{c.cause}</b><span className={`tag ${c.likelihood === 'high' ? 'red' : c.likelihood === 'medium' ? 'amber' : 'gray'}`}>{{ high: '높음', medium: '중간', low: '낮음' }[c.likelihood]}</span></div>
                  <div className="small muted">확인: {c.check}</div>
                </div>
                <ApplyBtn k={`cause-${i}`} label="원인에 추가" fn={() => apply.setField(['tech', 'cause'], [data.tech.cause, c.cause].filter(Boolean).join('\n'))} />
              </div>
            ))}
            {textList('추가 확인 질문', [...(ai.questions || []), ...(rules.questions || [])])}
          </>
        );
      case 'inspection': {
        const checklist = ai.checklist?.length ? ai.checklist : rules.checklist || [];
        const parts = mergeBy(ai.parts, rules.parts, (x) => x.itemCode);
        return (
          <>
            <div className="ai-sec">
              <h5>현장 점검 항목 <span className={`tag ${ai.checklist?.length ? 'blue' : 'gray'}`}>{ai.checklist?.length ? 'AI' : '규칙'}</span></h5>
              {checklist.map((c, i) => <div className="ai-li" key={i}>□ {c}</div>)}
              <ApplyBtn k="chk" label="현장 점검 내용에 적용" fn={() => apply.setField(['tech', 'inspection'], [data.tech.inspection, ...checklist.map((c) => `□ ${c}`)].filter(Boolean).join('\n'))} />
            </div>
            {list('예상 교체 부품', parts, (x, i) => lineRow(x, i, () => apply.addCost({ ...x, id: uid(), category: x.category || 'parts' })))}
            {list('기타 등록 부품', (rules.otherParts || []).map((x) => ({ ...x, _src: '규칙' })), (x, i) => lineRow(x, `o${i}`, () => apply.addCost({ ...x, id: uid(), category: 'parts' })))}
            {textList('참고', ai.notes, 'AI')}
          </>
        );
      }
      default:
        return null;
    }
  };

  return (
    <div className="ai-box">
      <div className="alert info small" style={{ marginBottom: 10 }}>
        <Icon name="sparkles" size={15} /> AI 제안은 참고용입니다. 담당자가 확인하고 [적용]을 눌러야 견적에 반영됩니다.
      </div>
      <div className="ai-feats">
        {FEATURES[businessType].map((x) => (
          <button key={x.key} className={`btn sm ${feature === x.key ? 'primary' : ''}`} onClick={() => { setFeature(x.key); setRes(null); setInput(''); }}>{x.label}</button>
        ))}
      </div>
      <p className="muted small" style={{ margin: '8px 0' }}>{f.hint}</p>
      {f.input && (
        <textarea className="inp" rows={4} value={input} onChange={(e) => setInput(e.target.value)}
          placeholder={feature === 'symptom' ? data.tech?.symptom || '고객이 설명한 증상을 입력' : data.requirements || '고객 요구사항 (메일·통화 내용 등)'} />
      )}
      <button className="btn primary" style={{ marginTop: 8, width: '100%' }} onClick={run} disabled={busy} data-testid="ai-run">
        {busy ? <span className="spin" /> : <Icon name="sparkles" size={15} />} {busy ? '분석 중…' : `${f.label} 실행`}
      </button>
      {res && (
        <div className="ai-result">
          <div className="row small" style={{ margin: '12px 0 6px' }}>
            <span className={`tag ${res.provider === 'rules' ? 'gray' : 'blue'}`}>{res.provider === 'rules' ? '규칙 기반' : `Claude + 규칙${res.ai?.model ? ` (${res.ai.model})` : ''}`}</span>
            {!res.claudeConfigured && <span className="muted">Claude API 미설정 — 환경설정 &gt; AI에서 키를 등록하면 AI 분석이 추가됩니다.</span>}
          </div>
          {res.aiError && <div className="alert warn small" style={{ marginBottom: 8 }}>{res.aiError} (규칙 기반 결과만 표시)</div>}
          {renderResult()}
        </div>
      )}
    </div>
  );
}

export { SERVICE_COST_CATEGORIES };
