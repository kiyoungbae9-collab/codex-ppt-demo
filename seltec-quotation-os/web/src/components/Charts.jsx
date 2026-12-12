import { useRef, useState } from 'react';
import { formatWon } from '@shared/calc.js';

// 검증된 범주형 색상 순서 (validate_palette: CVD ΔE 26.6, 정상시 ΔE 35.2). 주황은 3:1 미만 → 표 보기 제공
export const SERIES = ['#257de0', '#f47230'];
export const SINGLE = '#2f9a49';
const GRID = '#e7e7e7';
const INK2 = '#666666';

/** 금액 축약 (억/만) */
export function compactWon(v) {
  const n = Number(v) || 0;
  const a = Math.abs(n);
  if (a >= 1e8) return `${(n / 1e8).toFixed(a >= 1e9 ? 0 : 1).replace(/\.0$/, '')}억`;
  if (a >= 1e4) return `${Math.round(n / 1e4).toLocaleString('ko-KR')}만`;
  return n.toLocaleString('ko-KR');
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

function Legend({ series }) {
  return (
    <div className="legend" style={{ marginBottom: 6 }}>
      {series.map((s, i) => <span key={s.key}><i style={{ background: SERIES[i] }} />{s.label}</span>)}
    </div>
  );
}

function TableView({ rows, cols }) {
  return (
    <table className="tbl small">
      <thead><tr>{cols.map((c) => <th key={c.key} className={c.num ? 'num' : ''}>{c.label}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c.key} className={c.num ? 'num' : ''}>{c.fmt ? c.fmt(r[c.key]) : r[c.key]}</td>)}</tr>)}</tbody>
    </table>
  );
}

/** 차트 카드 머리: 표 보기 전환 */
export function ChartFrame({ title, sub, children, table }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="card">
      <div className="card-h">
        <div>
          <h3>{title}</h3>
          {sub && <div className="small muted">{sub}</div>}
        </div>
        {table && <div className="right"><button className="btn sm ghost" onClick={() => setAsTable((x) => !x)}>{asTable ? '차트 보기' : '표로 보기'}</button></div>}
      </div>
      <div className="card-b">{asTable ? <TableView {...table} /> : children}</div>
    </section>
  );
}

/** 월별 묶은 세로 막대 (같은 단위의 1~2개 계열, 단일 축) */
export function MonthlyColumns({ data, series, format = compactWon, height = 220 }) {
  const wrap = useRef(null);
  const [hover, setHover] = useState(null);
  const W = 640;
  const H = height;
  const pad = { l: 46, r: 8, t: 10, b: 26 };
  const max = niceMax(Math.max(1, ...data.flatMap((d) => series.map((s) => d[s.key] || 0))));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const band = iw / Math.max(1, data.length);
  const bw = Math.min(24, (band * 0.7 - (series.length - 1) * 2) / series.length);
  const y = (v) => pad.t + ih - (v / max) * ih;
  const bar = (x, v, w) => {
    const h = Math.max(0, (v / max) * ih);
    if (h <= 0) return '';
    const r = Math.min(4, h, w / 2);
    const top = pad.t + ih - h;
    return `M${x},${pad.t + ih}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${pad.t + ih}Z`;
  };
  const tip = hover !== null ? data[hover] : null;
  if (data.every((d) => series.every((s) => !d[s.key]))) {
    return <div className="muted small c" style={{ padding: '60px 0' }}>기간 내 {series.map((s) => s.label).join('·')} 데이터가 없습니다.</div>;
  }
  return (
    <div ref={wrap} style={{ position: 'relative' }}>
      {series.length > 1 && <Legend series={series} />}
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" className="chart" role="img" aria-label={series.map((s) => s.label).join(', ')} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth="1" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill={INK2}>{format(t)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const gx = pad.l + i * band + (band - (bw * series.length + 2 * (series.length - 1))) / 2;
          return (
            <g key={d.month}>
              {hover === i && <rect x={pad.l + i * band} y={pad.t} width={band} height={ih} fill="#f1f4f2" />}
              {series.map((s, si) => <path key={s.key} d={bar(gx + si * (bw + 2), d[s.key] || 0, bw)} fill={series.length > 1 ? SERIES[si] : SINGLE} />)}
              <text x={pad.l + i * band + band / 2} y={H - 8} textAnchor="middle" fontSize="11" fill={INK2}>{Number(d.month.slice(5))}월</text>
              <rect x={pad.l + i * band} y={pad.t} width={band} height={ih + pad.b} fill="transparent" onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0} />
            </g>
          );
        })}
      </svg>
      {tip && (
        <div className="chart-tip" style={{ left: `${((pad.l + hover * band + band / 2) / W) * 100}%` }}>
          <div className="muted">{tip.month.replace('-', '년 ')}월</div>
          {series.map((s, si) => (
            <div key={s.key} className="row" style={{ gap: 6 }}>
              <i className="sw" style={{ background: series.length > 1 ? SERIES[si] : SINGLE }} /><b>{s.money === false ? (tip[s.key] || 0).toLocaleString('ko-KR') : `${formatWon(tip[s.key] || 0)}원`}</b> <span className="muted">{s.label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** 가로 막대 목록 (단일 계열, 값은 막대 끝) */
export function BarList({ rows, format = (v) => `${formatWon(v)}원`, empty = '데이터가 없습니다.', onClick }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(1, ...rows.map((r) => r.value || 0));
  if (!rows.length) return <div className="muted small c" style={{ padding: 18 }}>{empty}</div>;
  return (
    <div className="barlist">
      {rows.map((r, i) => (
        <div key={r.label} className={`bl-row ${onClick ? 'click' : ''}`} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => onClick?.(r)}>
          <div className="bl-label" title={r.label}>{r.label}</div>
          <div className="bl-track">
            <div className="bl-bar" style={{ width: `${Math.max(0.5, ((r.value || 0) / max) * 100)}%`, background: SINGLE }} />
            <span className="bl-val">{format(r.value)}</span>
          </div>
          {hover === i && r.sub && <div className="bl-sub small muted">{r.sub}</div>}
        </div>
      ))}
    </div>
  );
}

/** 지표 타일 */
export function StatTile({ label, value, sub, accent, testid }) {
  return (
    <div className={`card kpi ${accent ? 'accent' : ''}`} data-testid={testid}>
      <div className="k">{label}</div>
      <div className="v">{value}</div>
      {sub && <div className="s">{sub}</div>}
    </div>
  );
}
