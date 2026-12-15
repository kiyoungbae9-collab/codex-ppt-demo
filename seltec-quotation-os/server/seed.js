// 초기 데이터
// - 지시서 4항: 임의 가격을 회사 공식 단가로 확정하지 않는다 → 시안에 있던 단가도 '승인 대기'로만 등록한다.
// - AS 표준가격은 품목 틀만 만들고 가격은 관리자가 등록·승인한다.
import { one, run, tx } from './db.js';
import { hashPassword } from './security.js';
import { todayIso } from '../shared/calc.js';

export const INITIAL_ADMIN = { username: 'admin', password: 'seltec1234!' };

function item(domain, category, code, name, spec, extra = {}) {
  const found = one('SELECT id FROM price_items WHERE domain = ? AND code = ?', domain, code);
  if (found) return found.id;
  const id = run(
    `INSERT INTO price_items(domain, category, code, name, spec, region, equipment_model, description, default_notes, web_url, sort)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    domain, category, code, name, spec, extra.region ?? null, extra.equipmentModel ?? null,
    extra.description ?? null, extra.defaultNotes ?? null, extra.webUrl ?? null, extra.sort ?? 0,
  ).id;
  for (const pid of extra.productIds || []) run('INSERT OR IGNORE INTO item_products(item_id, product_id) VALUES (?,?)', id, pid);
  return id;
}

function pendingPrice(itemId, price, note, userId) {
  if (one('SELECT id FROM price_versions WHERE item_id = ?', itemId)) return;
  run("INSERT INTO price_versions(item_id, price, effective_from, status, note, requested_by) VALUES (?,?,?,'pending',?,?)", itemId, price, todayIso(), note, userId);
}

export function seedBase() {
  return tx(() => {
    let admin = one('SELECT * FROM users WHERE username = ?', INITIAL_ADMIN.username);
    if (!one('SELECT id FROM users LIMIT 1')) {
      run(
        "INSERT INTO users(username, name, email, dept, role, password_hash, must_change_password) VALUES (?,?,?,?,'admin',?,1)",
        INITIAL_ADMIN.username, '관리부', 'seltec@daum.net', '관리부', hashPassword(INITIAL_ADMIN.password),
      );
      admin = one('SELECT * FROM users WHERE username = ?', INITIAL_ADMIN.username);
    }
    if (one("SELECT value FROM meta WHERE key = 'seed_base'")) return;
    const uid = admin?.id ?? null;
    const note = '견적서 시안에 기재된 단가 — 관리자 확인 후 승인 필요';
    const commonNotes = '배관공사비 별도(필요시 추후 견적)\n기본 전압 - 220V';
    const smp = item('PRODUCT', 'product', 'SMP-PLUS', 'SMP-PLUS', 'SET', {
      description: '절삭유 자동희석 공급장치',
      defaultNotes: `${commonNotes}\n당사 설비 위치 필요 UTILITY: 물배관(20A~15A), 압축공기(10파이~8파이), 희석액 공급배관(25A)`,
      webUrl: 'https://www.selteceng.com',
      sort: 1,
    });
    const cfs = item('PRODUCT', 'product', 'CLEANFIT-FS', 'CLEANFIT-FS', 'SET', { description: '', defaultNotes: commonNotes, webUrl: 'https://www.selteceng.com', sort: 2 });
    const valve = item('PRODUCT', 'option', 'SMP-VALVE-S', '자동정수위 밸브(소형)', 'SET', { productIds: [smp], sort: 1 });
    const instSmp = item('PRODUCT', 'install', 'SMP-INSTALL', '설치시운전', '식', { productIds: [smp], sort: 9 });
    const instCfs = item('PRODUCT', 'install', 'CFS-INSTALL', '설치시운전', '식', { productIds: [cfs], sort: 9 });
    item('PRODUCT', 'freight', 'FREIGHT', '운송비', '식', { sort: 99 });
    pendingPrice(smp, 18500000, note, uid);
    pendingPrice(valve, 55000, note, uid);
    pendingPrice(instSmp, 1500000, note, uid);
    pendingPrice(cfs, 7500000, note, uid);
    pendingPrice(instCfs, 800000, note, uid);

    // AS 표준가격 품목(가격 미등록)
    item('SERVICE', 'labor_hour', 'LABOR-HOUR', '엔지니어 기술지원비 (시간당)', '시간', { sort: 1 });
    item('SERVICE', 'labor_day', 'LABOR-DAY', '엔지니어 기술지원비 (일일)', '일', { sort: 2 });
    for (const [i, region] of ['서울', '경기', '인천', '충청', '강원', '경상', '전라', '제주'].entries()) {
      item('SERVICE', 'travel_region', `TRAVEL-${i + 1}`, `출장비 (${region})`, '회', { region, sort: 10 + i });
    }
    item('SERVICE', 'travel_urgent', 'TRAVEL-URGENT', '긴급 출장비 (당일 출동)', '회', { sort: 30 });
    item('SERVICE', 'inspection', 'INSPECT-SMP', '정기점검 (SMP-PLUS)', '회', { equipmentModel: 'SMP-PLUS', sort: 40 });
    item('SERVICE', 'inspection', 'INSPECT-CFS', '정기점검 (CLEANFIT-FS)', '회', { equipmentModel: 'CLEANFIT-FS', sort: 41 });
    item('SERVICE', 'maintenance', 'MAINT-SMP', '연간 유지보수 (SMP-PLUS)', '년', { equipmentModel: 'SMP-PLUS', sort: 50 });
    item('SERVICE', 'maintenance', 'MAINT-CFS', '연간 유지보수 (CLEANFIT-FS)', '년', { equipmentModel: 'CLEANFIT-FS', sort: 51 });
    item('SERVICE', 'part', 'PART-VALVE-S', '자동정수위 밸브(소형)', 'EA', { equipmentModel: 'SMP-PLUS', sort: 60 });
    item('SERVICE', 'etc', 'ETC-CONSUMABLE', '소모품 (필터·패킹류)', '식', { sort: 90 });
    run("INSERT INTO meta(key, value) VALUES ('seed_base', ?)", new Date().toISOString());
  });
}

/** 데모/테스트용 데이터 (SEED_DEMO=1). 실제 운영 DB 에서는 사용하지 않는다. */
export function seedDemo() {
  return tx(() => {
    if (one("SELECT value FROM meta WHERE key = 'seed_demo'")) return false;
    const pw = hashPassword('demo1234!');
    run("INSERT OR IGNORE INTO users(username, name, email, dept, role, password_hash) VALUES ('manager','김영업','sales@example.com','영업팀','manager',?)", pw);
    run("INSERT OR IGNORE INTO users(username, name, email, dept, role, password_hash) VALUES ('engineer','박기술','tech@example.com','기술지원팀','staff',?)", pw);
    const customers = [
      ['티티에스', '경기도 화성시 (데모)', [['이현우', '생산기술팀', '과장', 'hw.lee@example.com']], ['화성 1공장', '경기도 화성시 (데모)', '경기']],
      ['한빛정밀', '충청남도 아산시 (데모)', [['최지은', '설비보전팀', '대리', 'je.choi@example.com']], ['아산 본사공장', '충청남도 아산시 (데모)', '충청']],
      ['대성메탈', '경상남도 창원시 (데모)', [['정민호', '공무팀', '차장', 'mh.jung@example.com']], ['창원 가공동', '경상남도 창원시 (데모)', '경상']],
    ];
    const ids = {};
    for (const [name, address, contacts, site] of customers) {
      const cid = run('INSERT INTO customers(name, address, industry, memo) VALUES (?,?,?,?)', name, address, '기계가공', '데모 데이터').id;
      ids[name] = { cid };
      for (const [n, dept, title, email] of contacts) {
        ids[name].contactId = run('INSERT INTO contacts(customer_id, name, dept, title, email, is_primary) VALUES (?,?,?,?,?,1)', cid, n, dept, title, email).id;
      }
      ids[name].siteId = run('INSERT INTO sites(customer_id, name, address, region) VALUES (?,?,?,?)', cid, site[0], site[1], site[2]).id;
    }
    const smp = one("SELECT id FROM price_items WHERE code = 'SMP-PLUS'").id;
    const cfs = one("SELECT id FROM price_items WHERE code = 'CLEANFIT-FS'").id;
    const eq1 = run("INSERT INTO equipment(customer_id, site_id, item_id, model, serial_no, install_date, warranty_months, warranty_end) VALUES (?,?,?,'SMP-PLUS','SMP-2024-0117','2024-03-15',24,'2026-03-14')", ids['한빛정밀'].cid, ids['한빛정밀'].siteId, smp).id;
    const eq2 = run("INSERT INTO equipment(customer_id, site_id, item_id, model, serial_no, install_date, warranty_months, warranty_end) VALUES (?,?,?,'CLEANFIT-FS','CFS-2025-0042','2025-06-20',24,'2027-06-19')", ids['대성메탈'].cid, ids['대성메탈'].siteId, cfs).id;
    const t = (no, cust, eq, date, type, symptom, status) =>
      run(
        'INSERT INTO as_tickets(receipt_no, customer_id, contact_id, site_id, equipment_id, received_at, service_type, symptom, status, engineer) VALUES (?,?,?,?,?,?,?,?,?,?)',
        no, ids[cust].cid, ids[cust].contactId, ids[cust].siteId, eq, date, type, symptom, status, '박기술',
      );
    t('AS-20260415-001', '한빛정밀', eq1, '2026-04-15', '보증수리', '희석 농도 편차 발생 (설정 5%, 실측 7~8%)', '완료');
    t('AS-20260902-001', '한빛정밀', eq1, '2026-09-02', '유상 AS', '자동정수위 밸브 작동 불량, 탱크 수위 과다', '완료');
    t('AS-20261120-001', '대성메탈', eq2, '2026-11-20', '정기점검', '정기점검 요청', '작업예정');
    run("INSERT INTO meta(key, value) VALUES ('seed_demo', ?)", new Date().toISOString());
    return true;
  });
}
