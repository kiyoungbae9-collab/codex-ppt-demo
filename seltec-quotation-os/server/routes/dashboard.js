// 통합 대시보드: 제품 도입 / AS 기술지원 / 통합 통계
import { Router } from 'express';
import { all } from '../db.js';
import { todayIso } from '../../shared/calc.js';
import { FREE_SERVICE_TYPES } from '../../shared/constants.js';

const r = Router();

function period(q) {
  const now = new Date();
  const to = q.to || todayIso(now);
  const from = q.from || `${now.getFullYear()}-01-01`;
  return { from, to };
}

function months(from, to) {
  const out = [];
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) (m = 1), (y += 1);
    if (out.length > 36) break;
  }
  return out;
}

/** 견적별: 최초 발행일, 최신 발행 버전 금액/데이터 */
function issuedQuotes(type) {
  return all(
    `SELECT q.id, q.quote_no, q.status, q.won_amount, q.won_at, q.customer_id, q.service_type, q.as_ticket_id, c.name AS customer_name,
       (SELECT MIN(issued_at) FROM quote_versions WHERE quote_id = q.id AND status = 'issued') AS first_issued_at,
       li.supply_amount AS issued_supply, li.data_json
     FROM quotes q LEFT JOIN customers c ON c.id = q.customer_id
     JOIN quote_versions li ON li.id = (SELECT id FROM quote_versions WHERE quote_id = q.id AND status = 'issued' ORDER BY version_no DESC LIMIT 1)
     WHERE q.business_type = ?`,
    type,
  );
}

const inRange = (d, p) => d && d.slice(0, 10) >= p.from && d.slice(0, 10) <= p.to;
const sum = (arr, f) => arr.reduce((s, x) => s + (Number(f(x)) || 0), 0);

function productStats(p) {
  const qs = issuedQuotes('PRODUCT');
  const issued = qs.filter((q) => inRange(q.first_issued_at, p));
  const won = qs.filter((q) => q.status === 'won' && inRange(q.won_at, p));
  const pipeline = qs.filter((q) => ['issued', 'sent', 'negotiating'].includes(q.status));
  const issuedWon = issued.filter((q) => q.status === 'won');
  const sales = {};
  for (const q of won) {
    const data = JSON.parse(q.data_json);
    for (const g of data.groups || []) {
      const lineSum = Math.round(Number(g.qty || 0) * Number(g.unitPrice || 0)) + (g.children || []).reduce((s, c) => s + Math.round(Number(c.qty || 0) * Number(c.unitPrice || 0)) * (c.kind === 'discount' ? -1 : 1), 0);
      sales[g.name] ||= { name: g.name, qty: 0, amount: 0, quotes: 0 };
      sales[g.name].qty += Number(g.qty || 0);
      sales[g.name].amount += lineSum;
      sales[g.name].quotes += 1;
    }
  }
  const trend = months(p.from, p.to).map((m) => ({
    month: m,
    issued: sum(qs.filter((q) => q.first_issued_at?.startsWith(m)), (q) => q.issued_supply),
    won: sum(qs.filter((q) => q.status === 'won' && q.won_at?.startsWith(m)), (q) => q.won_amount),
  }));
  const status = all("SELECT status, COUNT(*) AS n FROM quotes WHERE business_type = 'PRODUCT' GROUP BY status");
  return {
    newAmount: sum(issued, (q) => q.issued_supply),
    newCount: issued.length,
    negotiatingAmount: sum(pipeline, (q) => q.issued_supply),
    negotiatingCount: pipeline.length,
    wonAmount: sum(won, (q) => q.won_amount),
    wonCount: won.length,
    winRateCount: issued.length ? issuedWon.length / issued.length : null,
    winRateAmount: sum(issued, (q) => q.issued_supply) ? sum(issuedWon, (q) => q.won_amount) / sum(issued, (q) => q.issued_supply) : null,
    productSales: Object.values(sales).sort((a, b) => b.amount - a.amount),
    trend,
    status,
    recent: qs.sort((a, b) => b.id - a.id).slice(0, 8).map(({ data_json, ...q }) => q),
  };
}

function serviceStats(p) {
  const tickets = all(
    `SELECT t.*, c.name AS customer_name, e.model, e.serial_no FROM as_tickets t JOIN customers c ON c.id = t.customer_id
     LEFT JOIN equipment e ON e.id = t.equipment_id`,
  );
  const inP = tickets.filter((t) => inRange(t.received_at, p));
  const qs = issuedQuotes('SERVICE');
  const issued = qs.filter((q) => inRange(q.first_issued_at, p));
  const won = qs.filter((q) => q.status === 'won' && inRange(q.won_at, p));
  const typeCounts = {};
  for (const t of inP) typeCounts[t.service_type] = (typeCounts[t.service_type] || 0) + 1;
  const byCustomer = {};
  for (const t of inP) {
    byCustomer[t.customer_id] ||= { customerId: t.customer_id, name: t.customer_name, tickets: 0, revenue: 0, last: '' };
    byCustomer[t.customer_id].tickets += 1;
    if (t.received_at > byCustomer[t.customer_id].last) byCustomer[t.customer_id].last = t.received_at;
  }
  for (const q of won) if (byCustomer[q.customer_id]) byCustomer[q.customer_id].revenue += q.won_amount || 0;
  const byEquipment = {};
  for (const t of tickets.filter((x) => x.equipment_id && !['정기점검'].includes(x.service_type) && x.status !== '취소')) {
    byEquipment[t.equipment_id] ||= { equipmentId: t.equipment_id, model: t.model, serialNo: t.serial_no, customer: t.customer_name, count: 0, last: '', symptoms: [] };
    const e = byEquipment[t.equipment_id];
    e.count += 1;
    if (t.received_at > e.last) e.last = t.received_at;
    if (t.symptom) e.symptoms.push(`${t.received_at} ${t.symptom}`);
  }
  const open = tickets.filter((t) => !['완료', '취소'].includes(t.status));
  const trend = months(p.from, p.to).map((m) => ({
    month: m,
    tickets: tickets.filter((t) => t.received_at?.startsWith(m)).length,
    revenue: sum(qs.filter((q) => q.status === 'won' && q.won_at?.startsWith(m)), (q) => q.won_amount),
    quoted: sum(qs.filter((q) => q.first_issued_at?.startsWith(m)), (q) => q.issued_supply),
  }));
  return {
    ticketCount: inP.length,
    paidCount: inP.filter((t) => t.service_type === '유상 AS').length,
    freeCount: inP.filter((t) => FREE_SERVICE_TYPES.includes(t.service_type)).length,
    otherCount: inP.filter((t) => t.service_type !== '유상 AS' && !FREE_SERVICE_TYPES.includes(t.service_type)).length,
    typeCounts,
    quoteAmount: sum(issued, (q) => q.issued_supply),
    quoteCount: issued.length,
    revenue: sum(won, (q) => q.won_amount),
    wonCount: won.length,
    byCustomer: Object.values(byCustomer).sort((a, b) => b.tickets - a.tickets),
    repeatFailures: Object.values(byEquipment).filter((e) => e.count >= 2).sort((a, b) => b.count - a.count),
    openCount: open.length,
    open: open.sort((a, b) => (a.visit_date || '9999').localeCompare(b.visit_date || '9999')).slice(0, 12),
    trend,
  };
}

r.get('/dashboard', (req, res) => {
  const p = period(req.query);
  const product = productStats(p);
  const service = serviceStats(p);
  res.json({
    period: p,
    product,
    service,
    combined: {
      quotedAmount: product.newAmount + service.quoteAmount,
      wonAmount: product.wonAmount + service.revenue,
      pipelineAmount: product.negotiatingAmount,
      trend: product.trend.map((t, i) => ({ month: t.month, product: t.won, service: service.trend[i]?.revenue || 0, productQuoted: t.issued, serviceQuoted: service.trend[i]?.quoted || 0 })),
    },
  });
});

export default r;
