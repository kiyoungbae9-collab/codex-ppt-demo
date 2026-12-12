import { useEffect, useState } from 'react';
import { api, qs } from '../api.js';
import { navigate } from '../router.js';
import { useApp } from '../App.jsx';
import { Card, ErrorBox, Icon, Spinner, StatusBadge, Tabs, useLoad, won } from '../components/ui.jsx';
import { BarList, ChartFrame, compactWon, MonthlyColumns, StatTile } from '../components/Charts.jsx';
import { QUOTE_STATUS } from '@shared/constants.js';
import { todayIso } from '@shared/calc.js';

const pct = (v) => (v === null || v === undefined ? '-' : `${(v * 100).toFixed(1)}%`);
const fmtM = (v) => `${formatWonShort(v)}`;
function formatWonShort(v) {
  return `${won(v)}원`;
}

export function PeriodFilter({ value, onChange }) {
  const y = new Date().getFullYear();
  const presets = [
    { label: '올해', from: `${y}-01-01`, to: todayIso() },
    { label: '최근 3개월', from: todayIso(new Date(Date.now() - 89 * 864e5)), to: todayIso() },
    { label: '이번 달', from: todayIso().slice(0, 8) + '01', to: todayIso() },
    { label: '작년', from: `${y - 1}-01-01`, to: `${y - 1}-12-31` },
  ];
  return (
    <div className="filters" style={{ marginBottom: 0 }}>
      {presets.map((p) => (
        <button key={p.label} className={`btn sm ${value.from === p.from && value.to === p.to ? 'primary' : ''}`} onClick={() => onChange({ from: p.from, to: p.to })}>{p.label}</button>
      ))}
      <input className="inp" type="date" value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })} />
      <span className="muted">~</span>
      <input className="inp" type="date" value={value.to} onChange={(e) => onChange({ ...value, to: e.target.value })} />
    </div>
  );
}

function ProductView({ d }) {
  const p = d.product;
  return (
    <div className="stack">
      <div className="grid4">
        <StatTile label="신규 견적금액" value={`${compactWon(p.newAmount)}원`} sub={`발행 ${p.newCount}건 · ${won(p.newAmount)}원`} accent testid="kpi-new" />
        <StatTile label="협상 진행금액" value={`${compactWon(p.negotiatingAmount)}원`} sub={`발행·발송·협상 중 ${p.negotiatingCount}건`} />
        <StatTile label="수주 확정금액" value={`${compactWon(p.wonAmount)}원`} sub={`수주 ${p.wonCount}건 · ${won(p.wonAmount)}원`} testid="kpi-won" />
        <StatTile label="견적 대비 수주율" value={pct(p.winRateCount)} sub={`금액 기준 ${pct(p.winRateAmount)}`} />
      </div>
      <div className="grid2">
        <ChartFrame title="월별 견적·수주 금액" sub="공급가액 기준 (VAT 별도)" table={{ rows: p.trend, cols: [{ key: 'month', label: '월' }, { key: 'issued', label: '신규 견적', num: true, fmt: fmtM }, { key: 'won', label: '수주 확정', num: true, fmt: fmtM }] }}>
          <MonthlyColumns data={p.trend} series={[{ key: 'issued', label: '신규 견적' }, { key: 'won', label: '수주 확정' }]} />
        </ChartFrame>
        <ChartFrame title="제품별 판매실적" sub="수주 확정 견적의 제품 그룹 소계" table={{ rows: p.productSales, cols: [{ key: 'name', label: '제품' }, { key: 'qty', label: '수량', num: true }, { key: 'quotes', label: '견적 수', num: true }, { key: 'amount', label: '금액', num: true, fmt: fmtM }] }}>
          <BarList rows={p.productSales.map((s) => ({ label: s.name, value: s.amount, sub: `수량 ${s.qty} · 견적 ${s.quotes}건` }))} empty="기간 내 수주 확정 실적이 없습니다." />
        </ChartFrame>
      </div>
      <div className="grid2">
        <Card title="견적 진행 현황 (전체)">
          <div className="chips">
            {Object.keys(QUOTE_STATUS).map((k) => {
              const n = p.status.find((s) => s.status === k)?.n || 0;
              return <span key={k} className="row" style={{ gap: 6, marginRight: 10 }}><StatusBadge status={k} /><b>{n}</b></span>;
            })}
          </div>
        </Card>
        <Card title="최근 발행 견적" right={<a className="small" onClick={() => navigate('/product/quotes')} style={{ cursor: 'pointer' }}>전체 보기</a>}>
          <table className="tbl small">
            <tbody>
              {p.recent.map((q) => (
                <tr key={q.id} className="click" onClick={() => navigate(`/quotes/${q.id}`)}>
                  <td>{q.quote_no}</td><td>{q.customer_name}</td><td><StatusBadge status={q.status} /></td><td className="num">{won(q.issued_supply)}</td>
                </tr>
              ))}
              {!p.recent.length && <tr><td className="muted c">발행된 견적이 없습니다.</td></tr>}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}

function ServiceView({ d }) {
  const s = d.service;
  return (
    <div className="stack">
      <div className="grid5">
        <StatTile label="AS 접수 건수" value={`${s.ticketCount}건`} sub={`유상 ${s.paidCount} · 무상/보증 ${s.freeCount} · 기타 ${s.otherCount}`} accent testid="kpi-tickets" />
        <StatTile label="AS 견적금액" value={`${compactWon(s.quoteAmount)}원`} sub={`발행 ${s.quoteCount}건`} />
        <StatTile label="기술지원 매출" value={`${compactWon(s.revenue)}원`} sub={`수주 ${s.wonCount}건 · ${won(s.revenue)}원`} />
        <StatTile label="미완료 작업" value={`${s.openCount}건`} sub="접수·견적·작업예정·작업중" />
        <StatTile label="반복 고장 장비" value={`${s.repeatFailures.length}대`} sub="정기점검 제외 AS 2회 이상" />
      </div>
      <div className="grid2">
        <ChartFrame title="월별 AS 접수 건수" table={{ rows: s.trend, cols: [{ key: 'month', label: '월' }, { key: 'tickets', label: '접수', num: true }, { key: 'quoted', label: '견적', num: true, fmt: fmtM }, { key: 'revenue', label: '매출', num: true, fmt: fmtM }] }}>
          <MonthlyColumns data={s.trend} series={[{ key: 'tickets', label: '접수 건수', money: false }]} format={(v) => (Number.isInteger(v) ? String(v) : '')} />
        </ChartFrame>
        <ChartFrame title="월별 AS 견적·매출" sub="공급가액 기준" table={{ rows: s.trend, cols: [{ key: 'month', label: '월' }, { key: 'quoted', label: '견적', num: true, fmt: fmtM }, { key: 'revenue', label: '매출', num: true, fmt: fmtM }] }}>
          <MonthlyColumns data={s.trend} series={[{ key: 'quoted', label: 'AS 견적' }, { key: 'revenue', label: '기술지원 매출' }]} />
        </ChartFrame>
      </div>
      <div className="grid2">
        <ChartFrame title="업무 구분별 접수" table={{ rows: Object.entries(s.typeCounts).map(([k, v]) => ({ k, v })), cols: [{ key: 'k', label: '구분' }, { key: 'v', label: '건수', num: true }] }}>
          <BarList rows={Object.entries(s.typeCounts).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k, value: v }))} format={(v) => `${v}건`} empty="기간 내 접수가 없습니다." />
        </ChartFrame>
        <Card title="고객사별 AS 이력">
          <table className="tbl small">
            <thead><tr><th>고객사</th><th className="num">접수</th><th className="num">매출</th><th>최근 접수</th></tr></thead>
            <tbody>
              {s.byCustomer.map((c) => (
                <tr key={c.customerId} className="click" onClick={() => navigate(`/customers?id=${c.customerId}`)}>
                  <td>{c.name}</td><td className="num">{c.tickets}</td><td className="num">{won(c.revenue)}</td><td>{c.last}</td>
                </tr>
              ))}
              {!s.byCustomer.length && <tr><td colSpan={4} className="muted c">기간 내 접수가 없습니다.</td></tr>}
            </tbody>
          </table>
        </Card>
      </div>
      <div className="grid2">
        <Card title="장비별 반복 고장">
          <table className="tbl small">
            <thead><tr><th>장비</th><th>고객사</th><th className="num">횟수</th><th>최근 증상</th></tr></thead>
            <tbody>
              {s.repeatFailures.map((e) => (
                <tr key={e.equipmentId} className="click" onClick={() => navigate(`/service/equipment?id=${e.equipmentId}`)}>
                  <td><b>{e.model}</b><div className="muted">{e.serialNo}</div></td><td>{e.customer}</td><td className="num"><span className="tag amber">{e.count}회</span></td><td>{e.symptoms[e.symptoms.length - 1]}</td>
                </tr>
              ))}
              {!s.repeatFailures.length && <tr><td colSpan={4} className="muted c">반복 고장 장비가 없습니다.</td></tr>}
            </tbody>
          </table>
        </Card>
        <Card title={`미완료 작업 (${s.openCount})`} right={<a className="small" onClick={() => navigate('/service/tickets')} style={{ cursor: 'pointer' }}>AS 접수 관리</a>}>
          <table className="tbl small">
            <thead><tr><th>접수번호</th><th>고객사</th><th>장비</th><th>상태</th><th>방문일</th></tr></thead>
            <tbody>
              {s.open.map((t) => (
                <tr key={t.id} className="click" onClick={() => navigate(`/service/tickets?id=${t.id}`)}>
                  <td>{t.receipt_no}</td><td>{t.customer_name}</td><td>{t.model}</td><td>{t.status}</td><td>{t.visit_date || <span className="muted">미정</span>}</td>
                </tr>
              ))}
              {!s.open.length && <tr><td colSpan={5} className="muted c">미완료 작업이 없습니다.</td></tr>}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}

function CombinedView({ d }) {
  const c = d.combined;
  return (
    <div className="stack">
      <div className="grid4">
        <StatTile label="총 견적금액" value={`${compactWon(c.quotedAmount)}원`} sub={`제품 ${compactWon(d.product.newAmount)} · AS ${compactWon(d.service.quoteAmount)}`} accent />
        <StatTile label="총 수주·매출" value={`${compactWon(c.wonAmount)}원`} sub={`제품 ${compactWon(d.product.wonAmount)} · AS ${compactWon(d.service.revenue)}`} />
        <StatTile label="제품 협상 진행" value={`${compactWon(c.pipelineAmount)}원`} sub={`${d.product.negotiatingCount}건`} />
        <StatTile label="AS 미완료" value={`${d.service.openCount}건`} sub={`접수 ${d.service.ticketCount}건 (기간)`} />
      </div>
      <ChartFrame title="월별 수주·매출 (제품 도입 / AS 기술지원)" sub="공급가액 기준" table={{ rows: c.trend, cols: [{ key: 'month', label: '월' }, { key: 'product', label: '제품 수주', num: true, fmt: fmtM }, { key: 'service', label: 'AS 매출', num: true, fmt: fmtM }, { key: 'productQuoted', label: '제품 견적', num: true, fmt: fmtM }, { key: 'serviceQuoted', label: 'AS 견적', num: true, fmt: fmtM }] }}>
        <MonthlyColumns data={c.trend} series={[{ key: 'product', label: '제품 도입 수주' }, { key: 'service', label: 'AS 기술지원 매출' }]} height={240} />
      </ChartFrame>
      <ChartFrame title="월별 견적금액 (제품 도입 / AS 기술지원)" table={{ rows: c.trend, cols: [{ key: 'month', label: '월' }, { key: 'productQuoted', label: '제품 견적', num: true, fmt: fmtM }, { key: 'serviceQuoted', label: 'AS 견적', num: true, fmt: fmtM }] }}>
        <MonthlyColumns data={c.trend} series={[{ key: 'productQuoted', label: '제품 도입 견적' }, { key: 'serviceQuoted', label: 'AS 기술지원 견적' }]} height={220} />
      </ChartFrame>
    </div>
  );
}

export default function Dashboard() {
  const { mode } = useApp();
  const [tab, setTab] = useState(mode);
  useEffect(() => setTab(mode), [mode]);
  const [period, setPeriod] = useState({ from: `${new Date().getFullYear()}-01-01`, to: todayIso() });
  const { data, error, loading } = useLoad(() => api.get(`/api/dashboard${qs(period)}`), [period.from, period.to]);
  return (
    <div>
      <div className="page-head">
        <h1>{tab === 'SERVICE' ? 'AS 기술지원' : tab === 'ALL' ? '통합' : '제품 도입'} 대시보드</h1>
        <div className="right">
          <button className="btn primary" onClick={() => navigate(tab === 'SERVICE' ? '/service/new' : '/product/new')}><Icon name="plus" size={16} />{tab === 'SERVICE' ? 'AS 견적서 작성' : '신규 견적서 작성'}</button>
        </div>
      </div>
      <div className="row mb" style={{ flexWrap: 'wrap', gap: 12 }}>
        <Tabs value={tab} onChange={setTab} tabs={[{ key: 'PRODUCT', label: '제품 도입' }, { key: 'SERVICE', label: 'AS 기술지원' }, { key: 'ALL', label: '통합 통계' }]} />
        <div style={{ marginLeft: 'auto' }}><PeriodFilter value={period} onChange={setPeriod} /></div>
      </div>
      {error && <ErrorBox error={error} />}
      {loading && !data && <Spinner />}
      {data && (tab === 'PRODUCT' ? <ProductView d={data} /> : tab === 'SERVICE' ? <ServiceView d={data} /> : <CombinedView d={data} />)}
    </div>
  );
}
