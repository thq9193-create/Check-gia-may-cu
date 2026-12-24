import fs from 'node:fs/promises';
import path from 'node:path';

const PRICES_PATH = path.resolve('prices.json');

const PRICE_BOUNDS = {
  'iphone-16-pro-max-256gb': { min: 19_000_000, max: 32_000_000 },
  'iphone-15-pro-max-256gb': { min: 15_500_000, max: 27_000_000 },
  'iphone-15-128gb': { min: 11_000_000, max: 18_000_000 },
  'iphone-14-pro-max-128gb': { min: 12_500_000, max: 22_000_000 },
  'iphone-13-128gb': { min: 6_500_000, max: 12_500_000 },
  'galaxy-s24-ultra-256gb': { min: 13_500_000, max: 23_000_000 },
  'galaxy-s25-ultra-256gb': { min: 16_000_000, max: 27_000_000 }
};

// Mốc giá thu cũ chuẩn Hoàng Hà Mobile (Sheet Điện Thoại - CPHOANGHA, hiệu lực 16/12/2026)
const HH_TRADE_IN_BASELINE = {
  'iphone-16-pro-max-256gb': { fullbox: 17_325_000, loai_1: 16_500_000, loai_2: 15_500_000, loai_3: 14_500_000, loai_4: 13_500_000 },
  'iphone-15-pro-max-256gb': { fullbox: 14_700_000, loai_1: 14_000_000, loai_2: 13_000_000, loai_3: 12_000_000, loai_4: 11_000_000 },
  'iphone-15-128gb':         { fullbox:  8_925_000, loai_1:  8_500_000, loai_2:  7_700_000, loai_3:  6_900_000, loai_4:  6_100_000 },
  'iphone-14-pro-max-128gb': { fullbox: 11_025_000, loai_1: 10_500_000, loai_2:  9_500_000, loai_3:  8_500_000, loai_4:  7_500_000 },
  'iphone-13-128gb':         { fullbox:  5_250_000, loai_1:  5_000_000, loai_2:  4_400_000, loai_3:  3_400_000, loai_4:  2_400_000 },
  'galaxy-s24-ultra-256gb':  { fullbox: 10_500_000, loai_1: 10_000_000, loai_2:  9_000_000, loai_3:  8_000_000, loai_4:  7_000_000 },
  'galaxy-s25-ultra-256gb':  { fullbox: 13_650_000, loai_1: 13_000_000, loai_2: 12_000_000, loai_3: 11_000_000, loai_4: 10_000_000 }
};

const BLOCK_KEYWORDS = [
  'trả trước', 'thu cũ', 'đổi mới', 'bảng giá thu', 'máy mới', 'nguyên seal', 'đặt cọc'
];

export function classifyGrade(rawText = '') {
  const t = rawText.toLowerCase();
  if (BLOCK_KEYWORDS.some((k) => t.includes(k))) return 'blocked';
  if (t.includes('demo') || t.includes('trưng bày')) return 'demo';
  if (t.includes('tbh') || t.includes('trả bảo hành')) return 'cu_tbh';
  if (t.includes('trầy') || t.includes('xước') || t.includes('cấn')) return 'cu_tray_xuoc';
  if (t.includes('99') || t.includes('likenew') || t.includes('cũ đẹp')) return 'cu_dep_99';
  return 'cu_other';
}

// Cách A: Giữ nguyên giá chính nếu biến động >= 1.500.000đ, đẩy vào pending_review để duyệt
export function applyPricePolicyA(item, retailer, grade, newPrice, url, nowIso) {
  if (!Number.isFinite(newPrice) || newPrice <= 0) return;
  const bounds = PRICE_BOUNDS[item.id];
  if (bounds && (newPrice < bounds.min || newPrice > bounds.max)) return;

  item.retailers ??= {};
  item.retailers[retailer] ??= {};
  item.pending_review ??= [];
  item.history ??= [];

  const currentSlot = item.retailers[retailer][grade];
  const prevPrice = currentSlot?.price;

  if (typeof prevPrice === 'number' && prevPrice > 0) {
    const delta = newPrice - prevPrice;
    if (Math.abs(delta) >= 1_500_000) {
      item.pending_review.push({
        ts: nowIso,
        retailer,
        grade,
        current_price: prevPrice,
        candidate_price: newPrice,
        delta,
        url,
        status: 'pending_approval'
      });
      return;
    }
    if (delta !== 0) {
      item.history.push({
        ts: nowIso,
        retailer,
        grade,
        old_price: prevPrice,
        new_price: newPrice,
        delta,
        flag: 'auto_updated'
      });
    }
  }

  item.retailers[retailer][grade] = {
    price: newPrice,
    grade,
    status: 'verified',
    url,
    fetched_at: nowIso
  };
}

function createInitialItems() {
  const models = [
    { id: 'iphone-16-pro-max-256gb', model: 'iPhone 16 Pro Max', storage: '256GB', segment: 'iphone' },
    { id: 'iphone-15-pro-max-256gb', model: 'iPhone 15 Pro Max', storage: '256GB', segment: 'iphone' },
    { id: 'iphone-15-128gb',         model: 'iPhone 15',         storage: '128GB', segment: 'iphone' },
    { id: 'iphone-14-pro-max-128gb', model: 'iPhone 14 Pro Max', storage: '128GB', segment: 'iphone' },
    { id: 'iphone-13-128gb',         model: 'iPhone 13',         storage: '128GB', segment: 'iphone' },
    { id: 'galaxy-s24-ultra-256gb',  model: 'Galaxy S24 Ultra',  storage: '256GB', segment: 'samsung' },
    { id: 'galaxy-s25-ultra-256gb',  model: 'Galaxy S25 Ultra',  storage: '256GB', segment: 'samsung' }
  ];

  return models.map((m) => ({
    ...m,
    retailers: {},
    pending_review: [],
    trade_in: {
      hoanghamobile: {
        effective_date: '2026-12-16',
        source: 'CPHOANGHA',
        ...HH_TRADE_IN_BASELINE[m.id]
      },
      competitors: {}
    },
    history: []
  }));
}

async function loadExistingPrices() {
  try {
    const raw = await fs.readFile(PRICES_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.items) && parsed.items.length > 0) return parsed;
  } catch {}
  return {
    meta: {
      updated_at_gmt7: new Date().toISOString(),
      schedule: '30 1-14 * * *',
      timezone: 'Asia/Bangkok',
      baseline_retailer: 'hoanghamobile',
      approval_policy: 'policy_A_lock_over_1.5m',
      currency: 'VND'
    },
    items: createInitialItems()
  };
}

async function main() {
  const db = await loadExistingPrices();
  const nowIso = new Date().toISOString();
  db.meta.updated_at_gmt7 = nowIso;
  db.meta.approval_policy = 'policy_A_lock_over_1.5m';

  for (const item of db.items) {
    item.trade_in ??= { hoanghamobile: {}, competitors: {} };
    item.trade_in.hoanghamobile = {
      effective_date: '2026-12-16',
      source: 'CPHOANGHA',
      ...HH_TRADE_IN_BASELINE[item.id]
    };
  }

  // Điểm gắn parser từng chuỗi (Neon cập nhật hàm fetch/parse tại đây và gọi applyPricePolicyA)
  await fs.writeFile(PRICES_PATH, JSON.stringify(db, null, 2) + '\n', 'utf8');
  console.log(`Updated ${PRICES_PATH} (${db.items.length} models, Policy A active).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
