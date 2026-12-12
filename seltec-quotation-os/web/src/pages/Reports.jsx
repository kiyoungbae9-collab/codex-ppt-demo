import { useState } from 'react';
import { api, qs } from '../api.js';
import { Card, ErrorBox, Icon, saveBlob, Spinner, useLoad, won } from '../components/ui.jsx';
import { PeriodFilter } from './Dashboard.jsx';
import { QUOTE_STATUS } from '@shared/constants.js';
import { todayIso } from '@shared/calc.js';

const REPORTS = [
  { key: 'quotes', label: '견적 목록 (전체)' },
  { key: 'customers', label: '고객사별 견적·수주 실적' },
  { key: 'products', label: '제품별 판매실적' },
  { key: 'service', label: 'AS 고객사별 실적' },
  { key: 'repeat', label: '장비별 반복 고장' },
];

function toCsv(cols, rows) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `﻿${[cols.map((c) => esc(c.label)).join(','), ...rows.map((r) => cols.map((c) => esc(c.raw ? c.raw(r) : r[c.key])).join(','))].join('\r\n')}`;
}

export default function Reports() {
  const [period, setPeriod] = useState({ from: `${new Date().getFullYear()}-01-01`, to: todayIso() });
  const [kind, setKind] = useState('quotes');
  const quotes = useLoad(() => api.get(`/api/quotes${qs(period)}`), [period.from, period.to]);
  const dash = useLoad(() => api.get(`/api/dashboard${qs(period)}`), [period.from, period.to]);
  const loading = !quotes.data || !dash.data;
  let cols = [];
  let rows = [];
  if (!loading) {
    if (kind === 'quotes') {
      cols = [
        { key: 'quote_no', label: '견적번호' },
        { key: 'business_type', label: '업무', raw: (r) => (r.business_type === 'SERVICE' ? 'AS 기술지원' : '제품 도입') },
        { key: 'customer_name', label: '고객사' },
        { key: 'title', label: '제목' },
        { key: 'latest_label', label: '최신 버전' },
        { key: 'status', label: '상태', raw: (r) => QUOTE_STATUS[r.status]?.label },
        { key: 'supply_amount', label: '공급가액', num: true },
        { key: 'won_amount', label: '수주금액', num: true },
        { key: 'created_at', label: '작성일', raw: (r) => String(r.created_at).slice(0, 10) },
        { key: 'owner_name', label: '담당' },
      ];
      rows = quotes.data;
    } else if (kind === 'customers') {
      const m = {};
      for (const q of quotes.data) {
        const k = q.customer_name || '(미지정)';
        m[k] ||= { name: k, product: 0, service: 0, quoted: 0, won: 0, wonCount: 0 };
        m[k][q.business_type === 'SERVICE' ? 'service' : 'product'] += 1;
        m[k].quoted += q.supply_amount || 0;
        if (q.status === 'won') { m[k].won += q.won_amount || 0; m[k].wonCount += 1; }
      }
      cols = [{ key: 'name', label: '고객사' }, { key: 'product', label: '제품 견적', num: true, count: true }, { key: 'service', label: 'AS 견적', num: true, count: true }, { key: 'quoted', label: '견적금액', num: true }, { key: 'wonCount', label: '수주 건수', num: true, count: true }, { key: 'won', label: '수주금액', num: true }];
      rows = Object.values(m).sort((a, b) => b.quoted - a.quoted);
    } else if (kind === 'products') {
      cols = [{ key: 'name', label: '제품' }, { key: 'qty', label: '수량', num: true, count: true }, { key: 'quotes', label: '수주 견적 수', num: true, count: true }, { key: 'amount', label: '금액', num: true }];
      rows = dash.data.product.productSales;
    } else if (kind === 'service') {
      cols = [{ key: 'name', label: '고객사' }, { key: 'tickets', label: '접수 건수', num: true, count: true }, { key: 'revenue', label: '기술지원 매출', num: true }, { key: 'last', label: '최근 접수' }];
      rows = dash.data.service.byCustomer;
    } else {
      cols = [{ key: 'model', label: '모델' }, { key: 'serialNo', label: '제조번호' }, { key: 'customer', label: '고객사' }, { key: 'count', label: 'AS 횟수', num: true, count: true }, { key: 'last', label: '최근 접수' }, { key: 'symptoms', label: '증상 이력', raw: (r) => r.symptoms.join(' / ') }];
      rows = dash.data.service.repeatFailures;
    }
  }
  const download = () => {
    const name = `${REPORTS.find((r) => r.key === kind).label}_${period.from}_${period.to}.csv`;
    saveBlob(new Blob([toCsv(cols, rows)], { type: 'text/csv;charset=utf-8' }), name);
  };
  return (
    <div>
      <div className="page-head">
        <h1>보고서/통계</h1>
        <div className="right"><button className="btn" onClick={download} disabled={loading}><Icon name="download" size={15} />CSV(엑셀) 내려받기</button></div>
      </div>
      <Card>
        <div className="row mb" style={{ flexWrap: 'wrap' }}>
          <select className="inp" style={{ width: 240 }} value={kind} onChange={(e) => setKind(e.target.value)}>
            {REPORTS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
          </select>
          <div style={{ marginLeft: 'auto' }}><PeriodFilter value={period} onChange={setPeriod} /></div>
        </div>
        {(quotes.error || dash.error) && <ErrorBox error={quotes.error || dash.error} />}
        {loading ? <Spinner /> : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr>{cols.map((c) => <th key={c.key} className={c.num ? 'num' : ''}>{c.label}</th>)}</tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>{cols.map((c) => <td key={c.key} className={c.num ? 'num' : 'small'}>{c.raw ? c.raw(r) : c.num && !c.count ? won(r[c.key] || 0) : r[c.key]}</td>)}</tr>
                ))}
                {!rows.length && <tr><td colSpan={cols.length} className="c muted" style={{ padding: 24 }}>데이터가 없습니다.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small" style={{ marginTop: 10 }}>견적 목록은 작성일 기준, 실적은 최초 발행일·수주 확정일 기준으로 집계합니다.</p>
      </Card>
    </div>
  );
}
