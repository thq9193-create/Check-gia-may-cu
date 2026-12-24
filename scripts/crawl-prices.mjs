import fs from 'node:fs/promises';
import path from 'node:path';

const PRICES_PATH = path.resolve('prices.json');

const SOURCES = {
  hoanghamobile: [
    'https://hoanghamobile.com/kho-san-pham-cu',
    'https://hoanghamobile.com/kho-san-pham-cu/dien-thoai/apple'
  ],
  cellphones: [
    'https://cellphones.com.vn/hang-cu/iphone.html',
    'https://cellphones.com.vn/hang-cu/samsung.html'
  ],
  fptshop: [
    'https://fptshop.com.vn/may-doi-tra/dien-thoai-cu-gia-re'
  ],
  tgdd: [
    'https://www.thegioididong.com/may-doi-tra/dien-thoai'
  ],
  minhtuan: [
    'https://minhtuanmobile.com/hang-cu/'
  ],
  clickbuy: [
    'https://clickbuy.com.vn/hang-cu'
  ],
  didongviet: [
    'https://didongviet.vn/may-cu-gia-re.html'
  ],
  oneway: [
    'https://onewaymobile.vn/may-cu'
  ]
};

const MODEL_MATCHERS = [
  { id: 'iphone-16-pro-max-256gb', re: /iphone\s*16\s*pro\s*max.*256\s*gb/i },
  { id: 'iphone-15-pro-max-256gb', re: /iphone\s*15\s*pro\s*max.*256\s*gb/i },
  { id: 'iphone-15-128gb',         re: /iphone\s*15(?!\s*(pro|plus)).*128\s*gb/i },
  { id: 'iphone-14-pro-max-128gb', re: /iphone\s*14\s*pro\s*max.*128\s*gb/i },
  { id: 'iphone-13-128gb',         re: /iphone\s*13(?!\s*(pro|mini)).*128\s*gb/i },
  { id: 'galaxy-s24-ultra-256gb',  re: /(galaxy\s*)?s24\s*ultra.*256\s*gb/i },
  { id: 'galaxy-s25-ultra-256gb',  re: /(galaxy\s*)?s25\s*ultra.*256\s*gb/i }
];

const PRICE_BOUNDS = {
  'iphone-16-pro-max-256gb': { min: 19_000_000, max: 32_000_000 },
  'iphone-15-pro-max-256gb': { min: 15_500_000, max: 27_000_000 },
  'iphone-15-128gb': { min: 11_000_000, max: 18_000_000 },
  'iphone-14-pro-max-128gb': { min: 12_500_000, max: 22_000_000 },
  'iphone-13-128gb': { min: 6_500_000, max: 12_500_000 },
  'galaxy-s24-ultra-256gb': { min: 13_500_000, max: 23_000_000 },
  'galaxy-s25-ultra-256gb': { min: 16_000_000, max: 27_000_000 }
};

const BLOCK_KEYWORDS = [
  'trả trước', 'thu cũ', 'đổi mới', 'bảng giá thu', 'máy mới', 'nguyên seal', 'đặt cọc', 'giá máy mới'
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

function stripTags(html = '') {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseVndCandidates(text = '') {
  const matches = [...text.matchAll(/(\d{1,3}(?:[.,]\d{3}){2})\s*(?:đ|₫|vnd)?/gi)];
  return matches
    .map((m) => Number(m[1].replace(/[.,]/g, '')))
    .filter((n) => Number.isFinite(n) && n >= 5_000_000 && n <= 60_000_000);
}

async function fetchHtml(url, retries = 2) {
  for (let i = 0; i <= retries; i++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8'
        }
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      clearTimeout(timer);
      if (i === retries) {
        console.warn(`[WARN] Fetch failed ${url}: ${err.message}`);
        return '';
      }
      await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    }
  }
  return '';
}

function extractRecordsFromHtml(html, url) {
  if (!html) return [];
  const records = [];

  // 1) Quét các khối thẻ/anchor/article chứa tên model + giá
  const blocks = html.match(/<(?:a|div|li|article)[^>]*>[\s\S]{30,1800}?<\/(?:a|div|li|article)>/gi) || [];
  for (const block of blocks) {
    const text = stripTags(block);
    if (text.length < 15 || text.length > 900) continue;

    const matched = MODEL_MATCHERS.find((m) => m.re.test(text));
    if (!matched) continue;

    const grade = classifyGrade(text);
    if (grade === 'blocked') continue;

    const prices = parseVndCandidates(text);
    if (!prices.length) continue;

    const bounds = PRICE_BOUNDS[matched.id];
    const validPrice = prices.find((p) => !bounds || (p >= bounds.min && p <= bounds.max));
    if (!validPrice) continue;

    records.push({ itemId: matched.id, grade, price: validPrice, url });
  }

  // Khử trùng lặp theo (itemId, grade), giữ mức giá thấp nhất hợp lệ trong trang
  const dedup = new Map();
  for (const r of records) {
    const key = `${r.itemId}::${r.grade}`;
    const prev = dedup.get(key);
    if (!prev || r.price < prev.price) dedup.set(key, r);
  }
  return [...dedup.values()];
}

export function applyPricePolicyA(item, retailer, grade, newPrice, url, nowIso) {
  if (!Number.isFinite(newPrice) || newPrice <= 0) return;
  const bounds = PRICE_BOUNDS[item.id];
  if (bounds && (newPrice < bounds.min || newPrice > bounds.max)) return;

  item.retailers ??= {};
  item.retailers[retailer] ??= {};
  item.pending_review ??= [];
  item.history ??= [];

  const prevPrice = item.retailers[retailer][grade]?.price;

  if (typeof prevPrice === 'number' && prevPrice > 0) {
    const delta = newPrice - prevPrice;
    if (Math.abs(delta) >= 1_500_000) {
      const exists = item.pending_review.some(
        (p) => p.status === 'pending_approval' && p.retailer === retailer && p.grade === grade && p.candidate_price === newPrice
      );
      if (!exists) {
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
      }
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
  return models.map((m) => ({ ...m, retailers: {}, pending_review: [], history: [] }));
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

  const byId = new Map(db.items.map((it) => {
    delete it.trade_in;
    it.retailers ??= {};
    it.pending_review ??= [];
    it.history ??= [];
    return [it.id, it];
  }));

  let totalParsed = 0;

  for (const [retailer, urls] of Object.entries(SOURCES)) {
    for (const url of urls) {
      const html = await fetchHtml(url);
      const records = extractRecordsFromHtml(html, url);
      for (const rec of records) {
        const item = byId.get(rec.itemId);
        if (!item) continue;
        applyPricePolicyA(item, retailer, rec.grade, rec.price, rec.url, nowIso);
        totalParsed++;
      }
      console.log(`[INFO] ${retailer} (${url}): ${records.length} records`);
    }
  }

  await fs.writeFile(PRICES_PATH, JSON.stringify(db, null, 2) + '\n', 'utf8');
  console.log(`Done. Parsed ${totalParsed} candidate records into ${PRICES_PATH}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
