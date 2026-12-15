import { api } from '../api.js';
import { navigate } from '../router.js';
import { Card, ErrorBox, fmtDate, Spinner, StatusBadge, useLoad, won } from '../components/ui.jsx';

const COLS = [
  { key: 'issued', title: '발행 완료 (발송 대기)', statuses: ['issued'] },
  { key: 'sent', title: '발송 완료', statuses: ['sent'] },
  { key: 'negotiating', title: '협상 중', statuses: ['negotiating'] },
  { key: 'won', title: '수주 확정', statuses: ['won'] },
  { key: 'lost', title: '실주 / 취소', statuses: ['lost', 'cancelled'] },
];

/** 협상 및 계약 관리 — 제품 도입 견적의 발행 이후 단계 */
export default function Negotiations() {
  const { data, loading, error } = useLoad(() => api.get('/api/quotes?type=PRODUCT'), []);
  if (error) return <ErrorBox error={error} />;
  if (loading && !data) return <Spinner />;
  const rows = data.filter((q) => !['draft', 'review'].includes(q.status));
  const amount = (q) => (q.status === 'won' && q.won_amount != null ? q.won_amount : q.issued_supply ?? q.supply_amount ?? 0);
  return (
    <div>
      <div className="page-head">
        <h1>협상 및 계약 관리</h1>
        <span className="muted small">견적 상세의 [견적 진행상태]에서 협상·수주(수주일·금액)·실주를 처리하고, [협상/코멘트]에 협상 내용을 기록합니다. 가격 조정은 [새 버전 만들기 → 가격 협상]으로 버전을 남깁니다.</span>
      </div>
      <div className="kanban">
        {COLS.map((c) => {
          const list = rows.filter((q) => c.statuses.includes(q.status));
          return (
            <Card key={c.key} title={`${c.title} (${list.length})`} right={<span className="small muted">{won(list.reduce((s, q) => s + amount(q), 0))}원</span>} bodyClass="kan-body">
              {list.map((q) => (
                <div key={q.id} className="kan-card" onClick={() => navigate(`/quotes/${q.id}`)}>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <b>{q.customer_name}</b>
                    <StatusBadge status={q.status} />
                  </div>
                  <div className="small">{q.project_name || q.title}</div>
                  <div className="row small muted" style={{ justifyContent: 'space-between', marginTop: 4 }}>
                    <span>{q.quote_no} · {q.issued_label || q.latest_label}{q.version_count > 1 ? ` (${q.latest_revision})` : ''}</span>
                    <b style={{ color: 'var(--text)' }}>{won(amount(q))}</b>
                  </div>
                  <div className="small muted">{q.status === 'won' && q.won_at ? `수주일 ${fmtDate(q.won_at)}` : fmtDate(q.issued_at || q.created_at)}</div>
                </div>
              ))}
              {!list.length && <div className="muted small c" style={{ padding: 16 }}>없음</div>}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
