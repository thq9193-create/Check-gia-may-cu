/**
 * ============================================================================
 * SCRIPT TỰ ĐỘNG CÀO GIÁ MÁY CŨ THẬT TỪ 8 CHUỖI BÁN LẺ (GITHUB ACTIONS)
 * ============================================================================
 * - Chạy trên Node.js >= 18/20 (KHÔNG cần cài thêm bất kỳ thư viện npm nào).
 * - Đọc danh mục gốc từ prices.json (hoặc tự khởi tạo từ index.html ở lần chạy đầu).
 * - Quét trực tiếp các trang kho máy cũ / máy đổi trả của 8 chuỗi:
 *   Hoàng Hà Mobile, CellphoneS, Di Động Việt, Oneway, Clickbuy,
 *   Minh Tuấn Mobile, Thế Giới Di Động, FPT Shop.
 * - Đối khớp chính xác Model + Dung lượng + Ưu tiên máy Cũ Đẹp 99% / Likenew.
 * - Kiểm tra ngưỡng an toàn (chống nhầm giá phụ kiện / giá máy mới / giá trả góp).
 * - Tự động ghi nhận lịch sử thay đổi giá vào prices.json để đồng bộ mọi thiết bị.
 * ============================================================================
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';

const ROOT_DIR = process.cwd();
const PRICES_FILE = path.join(ROOT_DIR, 'prices.json');
const INDEX_FILE = path.join(ROOT_DIR, 'index.html');

// Thứ tự 8 chuỗi cố định khớp hoàn toàn với ứng dụng index.html
const CHAINS = [
  { key: 'hhm', name: 'Hoàng Hà Mobile' },
  { key: 'cps', name: 'CellphoneS' },
  { key: 'ddv', name: 'Di Động Việt' },
  { key: 'oneway', name: 'Oneway' },
  { key: 'clickbuy', name: 'Clickbuy' },
  { key: 'mtm', name: 'Minh Tuấn Mobile' },
  { key: 'tgdd', name: 'Thế Giới Di Động' },
  { key: 'fpt', name: 'FPT Shop' }
];

// Danh sách URL các trang danh mục máy cũ công khai của 8 chuỗi
const CRAWL_TARGETS = {
  hhm: [
    'https://hoanghamobile.com/kho-san-pham-cu',
    'https://hoanghamobile.com/kho-san-pham-cu/dien-thoai',
    'https://hoanghamobile.com/kho-san-pham-cu/may-tinh-bang',
    'https://hoanghamobile.com/kho-san-pham-cu/laptop',
    'https://hoanghamobile.com/kho-san-pham-cu/dong-ho-thong-minh',
    'https://hoanghamobile.com/kho-san-pham-cu/man-hinh'
  ],
  cps: [
    'https://cellphones.com.vn/hang-cu.html',
    'https://cellphones.com.vn/hang-cu/iphone.html',
    'https://cellphones.com.vn/hang-cu/dien-thoai.html',
    'https://cellphones.com.vn/hang-cu/samsung.html',
    'https://cellphones.com.vn/hang-cu/ipad.html',
    'https://cellphones.com.vn/hang-cu/mac.html'
  ],
  ddv: [
    'https://didongviet.vn/may-cu-gia-re.html',
    'https://didongviet.vn/dien-thoai-cu.html',
    'https://didongviet.vn/tablet-cu.html'
  ],
  oneway: [
    'https://onewaymobile.vn/may-cu',
    'https://onewaymobile.vn/may-cu/iphone-cu',
    'https://onewaymobile.vn/may-cu/samsung-cu',
    'https://onewaymobile.vn/may-cu/ipad-cu'
  ],
  clickbuy: [
    'https://clickbuy.com.vn/hang-cu',
    'https://clickbuy.com.vn/dien-thoai-iphone-cu',
    'https://clickbuy.com.vn/samsung-cu'
  ],
  mtm: [
    'https://minhtuanmobile.com/hang-cu/'
  ],
  tgdd: [
    'https://www.thegioididong.com/may-doi-tra',
    'https://www.thegioididong.com/may-doi-tra/dien-thoai',
    'https://www.thegioididong.com/may-doi-tra/may-tinh-bang',
    'https://www.thegioididong.com/may-doi-tra/laptop'
  ],
  fpt: [
    'https://fptshop.com.vn/may-doi-tra',
    'https://fptshop.com.vn/may-doi-tra/dien-thoai-cu-gia-re'
  ]
};

// Header giả lập trình duyệt Chrome thực tế tại Việt Nam
const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
  'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
  'Cache-Control': 'no-cache',
  'Pragma': 'no-cache'
};

// ============================================================================
// 1. HÀM TIỆN ÍCH THỜI GIAN (MÚI GIỜ VIỆT NAM GMT+7)
// ============================================================================
function getVietnamTimestamps() {
  const now = new Date();
  const vnTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  const y = vnTime.getUTCFullYear();
  const m = pad(vnTime.getUTCMonth() + 1);
  const d = pad(vnTime.getUTCDate());
  const hh = pad(vnTime.getUTCHours());
  const mm = pad(vnTime.getUTCMinutes());
  const ss = pad(vnTime.getUTCSeconds());

  return {
    full: `${y}-${m}-${d} ${hh}:${mm}:${ss}`,
    short: `${d}/${m}/${y} ${hh}:${mm}`,
    dateKey: `${y}-${m}-${d}`
  };
}

// ============================================================================
// 2. KHỞI TẠO DỮ LIỆU GỐC TỪ prices.json HOẶC BÓC TÁCH TỪ index.html
// ============================================================================
async function loadBaselineData() {
  // Ưu tiên đọc từ prices.json đã tồn tại để giữ nguyên lịch sử các ngày trước
  try {
    const raw = await fs.readFile(PRICES_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.models) && parsed.models.length > 0) {
      console.log(`[Init] Đã tải ${parsed.models.length} dòng máy từ prices.json hiện có.`);
      return {
        models: parsed.models,
        history: Array.isArray(parsed.history) ? parsed.history : []
      };
    }
  } catch {
    console.log('[Init] Chưa có prices.json — tự động bóc tách danh mục chuẩn từ index.html...');
  }

  // Ở lần chạy đầu tiên: đọc mảng RAW_CATALOG trực tiếp từ index.html
  try {
    const html = await fs.readFile(INDEX_FILE, 'utf8');
    const match = html.match(/const\s+RAW_CATALOG\s*=\s*(\[[\s\S]*?\n\s*\]);/);
    if (!match) {
      throw new Error('Không tìm thấy RAW_CATALOG trong index.html');
    }
    const sandbox = {};
    const catalog = vm.runInNewContext(`(${match[1]})`, sandbox);
    const ts = getVietnamTimestamps();

    const models = catalog.map((row) => ({
      id: row[0],
      brand: row[1],
      model: row[2],
      storage: row[3],
      stockNote: row[4],
      prices: {
        hhm: row[5][0],
        cps: row[5][1],
        ddv: row[5][2],
        oneway: row[5][3],
        clickbuy: row[5][4],
        mtm: row[5][5],
        tgdd: row[5][6],
        fpt: row[5][7]
      },
      updatedAt: ts.short
    }));

    // Khởi tạo mốc lịch sử đầu tiên cho các mức giá đang có
    const history = [];
    let stt = 1;
    for (const m of models) {
      for (const c of CHAINS) {
        const p = m.prices[c.key];
        if (p && p > 0) {
          history.push({
            id: stt++,
            timestamp: ts.full,
            date: ts.dateKey,
            modelId: m.id,
            model: m.model,
            storage: m.storage,
            chainKey: c.key,
            chainName: c.name,
            oldPrice: p,
            newPrice: p,
            diff: 0,
            pct: 0,
            trend: 'Giữ nguyên',
            note: 'Khởi tạo mốc gốc trên GitHub Actions'
          });
        }
      }
    }

    console.log(`[Init] Đã khởi tạo ${models.length} dòng máy và ${history.length} mốc giá từ index.html.`);
    return { models, history };
  } catch (err) {
    throw new Error(`Không thể nạp dữ liệu gốc: ${err.message}`);
  }
}

// ============================================================================
// 3. TẢI HTML AN TOÀN (TIMEOUT + RETRY)
// ============================================================================
async function fetchHtmlWithRetry(url, retries = 2) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 22000);
    try {
      const res = await fetch(url, {
        headers: DEFAULT_HEADERS,
        redirect: 'follow',
        signal: controller.signal
      });
      clearTimeout(timer);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const html = await res.text();
      if (html.length < 500) {
        throw new Error('Nội dung HTML quá ngắn (có thể bị chặn bot)');
      }
      return html;
    } catch (err) {
      clearTimeout(timer);
      if (attempt === retries) {
        console.warn(`  [WARN] Lỗi tải ${url}: ${err.message}`);
        return null;
      }
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  return null;
}

// ============================================================================
// 4. BÓC TÁCH DANH SÁCH (TÊN SẢN PHẨM, GIÁ BÁN, TỒN KHO) TỪ HTML & JSON
// ============================================================================
function decodeHtmlEntities(str) {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)));
}

/**
 * Chuyển đổi chuỗi giá VNĐ (hỗ trợ cả dấu chấm 23.490.000đ và dấu phẩy 23,490,000đ)
 */
function parseVietnamesePrice(text) {
  const m = text.match(/(\d{1,3}(?:[.,]\d{3}){1,3})\s*(?:đ|₫|vnđ|vnd)/i);
  if (!m) return null;
  const num = Number(m[1].replace(/[.,]/g, ''));
  if (!Number.isFinite(num) || num < 150000 || num > 150000000) return null;
  return num;
}

/**
 * Bóc tách dữ liệu từ thẻ JSON-LD / __NEXT_DATA__ (Next.js) nếu trang có nhúng sẵn
 */
function extractFromEmbeddedJson(html, chainKey) {
  const items = [];

  // 1) Quét JSON-LD (Schema.org Product / ItemList)
  const ldMatches = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of ldMatches) {
    try {
      const json = JSON.parse(m[1].trim());
      const stack = Array.isArray(json) ? [...json] : [json];
      while (stack.length) {
        const node = stack.pop();
        if (!node || typeof node !== 'object') continue;
        if (node['@type'] === 'Product' && node.name && node.offers) {
          const offer = Array.isArray(node.offers) ? node.offers[0] : node.offers;
          const price = Number(offer?.price || offer?.lowPrice);
          if (price >= 150000 && price <= 150000000) {
            items.push({ title: String(node.name), price, stockCount: null, source: `${chainKey}:jsonld` });
          }
        }
        if (Array.isArray(node.itemListElement)) {
          for (const el of node.itemListElement) stack.push(el.item || el);
        }
        if (Array.isArray(node['@graph'])) {
          for (const el of node['@graph']) stack.push(el);
        }
      }
    } catch {
      // Bỏ qua khối JSON-LD không hợp lệ
    }
  }

  // 2) Quét __NEXT_DATA__ (FPT Shop / Di Động Việt)
  const nextMatch = html.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (nextMatch) {
    try {
      const nextJson = JSON.parse(nextMatch[1]);
      const seen = new Set();
      const walk = (obj, depth = 0) => {
        if (!obj || typeof obj !== 'object' || depth > 14) return;
        if (Array.isArray(obj)) {
          for (const item of obj) walk(item, depth + 1);
          return;
        }
        const name = obj.name || obj.productName || obj.title;
        const priceCandidate =
          obj.salePrice ??
          obj.minPrice ??
          obj.currentPrice ??
          obj.priceFinal ??
          obj.price_final ??
          obj.price;
        if (typeof name === 'string' && name.length >= 6 && priceCandidate) {
          const p = Number(String(priceCandidate).replace(/[^\d]/g, ''));
          if (p >= 150000 && p <= 150000000) {
            const sig = `${name}|${p}`;
            if (!seen.has(sig)) {
              seen.add(sig);
              const stock = Number(obj.totalStock || obj.stockCount || obj.count || 0) || null;
              items.push({ title: name, price: p, stockCount: stock, source: `${chainKey}:next` });
            }
          }
        }
        for (const key of Object.keys(obj)) {
          if (key === 'menu' || key === 'banners' || key === 'footer') continue;
          walk(obj[key], depth + 1);
        }
      };
      walk(nextJson);
    } catch {
      // Bỏ qua nếu __NEXT_DATA__ cấu trúc lạ
    }
  }

  return items;
}

/**
 * Bóc tách danh sách (Tên máy, Giá bán thật, Số lượng tồn kho) trực tiếp từ HTML sạch.
 * Tự động loại trừ giá niêm yết máy mới, tiền tiết kiệm, tiền trả trước và ưu đãi thành viên.
 */
function extractFromHtmlLines(html, chainKey) {
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '\n')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '\n')
    .replace(/<!--[\s\S]*?-->/g, '\n')
    .replace(/<\/?(?:div|p|li|tr|td|th|h1|h2|h3|h4|h5|h6|a|span|strong|b|br|section|article)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const lines = decodeHtmlEntities(cleaned)
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);

  const items = [];
  const IGNORE_PRICE_CONTEXT = /(giá\s*(?:sản phẩm|máy)\s*mới|tiết kiệm|giảm\s+(?:thêm|đến|\d)|trả trước|smember|s-student|ưu đãi edu|khách hàng thân thiết|voucher|thu cũ|trợ giá|chỉ còn\s+\d)/i;
  const PRODUCT_KEYWORD = /(iphone|ipad|macbook|imac|apple watch|samsung|galaxy|xiaomi|redmi|poco|oppo|vivo|honor|nubia|tcl|viettel|itel|redmagic|realme|huawei|matepad|asus|dell|hp\s|lenovo|msi|acer|màn hình|tivi|máy chiếu|boox|singpc|m-smart|tammi)/i;

  let currentTitle = '';
  let currentStock = null;
  let capturedPriceForTitle = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Bắt số lượng máy cũ tồn kho (HHM, TGDĐ, FPT)
    const stockMatch =
      line.match(/Số máy đang có\s*(\d+)\s*máy/i) ||
      line.match(/^(\d+)\s*(?:máy cũ|sản phẩm)$/i);
    if (stockMatch) {
      currentStock = Number(stockMatch[1]);
      continue;
    }

    // Kiểm tra dòng chứa giá bán
    const price = parseVietnamesePrice(line);
    if (price && currentTitle) {
      // Bỏ qua các dòng không phải giá bán chính (giá máy mới, tiền giảm, trả góp...)
      const prevLine = i > 0 ? lines[i - 1] : '';
      if (IGNORE_PRICE_CONTEXT.test(line) || IGNORE_PRICE_CONTEXT.test(prevLine)) {
        continue;
      }

      // Ở mỗi thẻ sản phẩm, giá bán thật luôn xuất hiện ĐẦU TIÊN trước giá gạch ngang máy mới
      if (!capturedPriceForTitle) {
        // Đặc thù FPT Shop: hay có giá gốc cũ (36.093.600đ-22%) rồi ngay dòng sau là "Từ: 28.153.008đ"
        if (chainKey === 'fpt' && !/^Từ:/i.test(line)) {
          const nextLine = i + 1 < lines.length ? lines[i + 1] : '';
          const nextPrice = parseVietnamesePrice(nextLine);
          if (/^Từ:/i.test(nextLine) && nextPrice) {
            items.push({
              title: currentTitle,
              price: nextPrice,
              stockCount: currentStock,
              source: `${chainKey}:html`
            });
            capturedPriceForTitle = true;
            i++; // Đã xử lý dòng sau
            continue;
          }
        }

        items.push({
          title: currentTitle,
          price,
          stockCount: currentStock,
          source: `${chainKey}:html`
        });
        capturedPriceForTitle = true;
      }
      continue;
    }

    // Nhận diện dòng tiêu đề sản phẩm mới
    if (
      line.length >= 8 &&
      line.length <= 160 &&
      PRODUCT_KEYWORD.test(line) &&
      !/(xem tất cả|chọn theo|tìm kiếm|so sánh|trả góp|chính sách|bảo hành|hướng dẫn|tin tức|câu hỏi|lợi ích|tiêu chí)/i.test(line)
    ) {
      // Một số trang (Minh Tuấn, Oneway) đặt tiêu đề + giá trên cùng 1 dòng
      const inlinePrice = parseVietnamesePrice(line);
      if (inlinePrice && !IGNORE_PRICE_CONTEXT.test(line)) {
        const cleanTitle = line.replace(/(?:Từ:?\s*)?\d{1,3}(?:[.,]\d{3}){1,3}\s*(?:đ|₫|vnđ|vnd).*$/i, '').trim();
        if (cleanTitle.length >= 6) {
          items.push({
            title: cleanTitle,
            price: inlinePrice,
            stockCount: currentStock,
            source: `${chainKey}:inline`
          });
          currentTitle = cleanTitle;
          capturedPriceForTitle = true;
          currentStock = null;
          continue;
        }
      }

      currentTitle = line;
      capturedPriceForTitle = false;
      currentStock = null;
    }
  }

  return items;
}

// ============================================================================
// 5. CHUẨN HÓA & ĐỐI KHỚP CHÍNH XÁC MODEL + DUNG LƯỢNG + TÌNH TRẠNG
// ============================================================================
function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/(\d+)\s*(gb|tb)/gi, '$1$2')
    .replace(/[^a-z0-9+]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Chấm điểm ưu tiên chất lượng/tình trạng máy cũ khi 1 chuỗi có nhiều SKU cùng model
 * (Ưu tiên Cũ Đẹp 99% / Likenew cao hơn Cũ Trầy Xước / Xước Cấn / Lock)
 */
function getConditionPriority(title) {
  const t = normalizeText(title);
  if (/(lock|khoa mang|xac|vo kinh|loi man|mat face)/.test(t)) return -100;
  if (/(xuoc can|tray xuoc|cu 95|cu 97)/.test(t)) return 10;
  if (/(da kich hoat|trung bay|demo)/.test(t)) return 25;
  if (/(cu dep|dep 99|likenew|like new|99%|fullbox|vn a|vna)/.test(t)) return 50;
  return 30; // Mặc định (như HHM / TGDĐ / ĐDV ghi "Cũ" hoặc "Máy cũ, TBH")
}

/**
 * Kiểm tra xem 1 dòng sản phẩm cào được từ web có khớp CHÍNH XÁC với model trong danh mục không.
 * Chống nhầm lẫn tuyệt đối giữa Pro / Pro Max / Plus / Ultra / FE / Lite / dung lượng khác nhau.
 */
function isStrictModelMatch(crawledTitle, catalogModel) {
  const titleNorm = normalizeText(crawledTitle);
  const modelNorm = normalizeText(catalogModel.model);
  const storageNorm = normalizeText(catalogModel.storage);

  // 1) Loại bỏ phụ kiện (ốp lưng, cáp, củ sạc, kính cường lực, bao da) khi đang tìm máy
  if (
    catalogModel.brand !== 'Watch' &&
    /(op lung|bao da|kinh cuong luc|cu sac|cap sac|dan man hinh|tai nghe|pin du phong|ban phim)/.test(titleNorm)
  ) {
    return false;
  }

  // 2) Tách từ khóa cốt lõi của tên model (bỏ các từ chung chung như "apple", "dien thoai")
  const STOP_WORDS = new Set(['apple', 'dien', 'thoai', 'may', 'tinh', 'bang', 'laptop', 'dong', 'ho', 'thong', 'minh', '5g', '4g', 'wi', 'fi', 'wifi', 'gps']);
  const coreTokens = modelNorm
    .split(' ')
    .filter((tok) => tok.length > 0 && !STOP_WORDS.has(tok));

  if (coreTokens.length === 0) return false;

  // Mọi token cốt lõi phải xuất hiện dưới dạng từ độc lập trong tiêu đề cào được
  for (const tok of coreTokens) {
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?:^| )${escaped}(?: |$)`);
    if (!regex.test(titleNorm)) return false;
  }

  // 3) Khóa chặt hậu tố phân biệt dòng máy (Pro / Max / Plus / Ultra / Mini / FE / Lite / Air / Neo)
  const VARIANT_GUARD = ['pro', 'max', 'plus', 'ultra', 'mini', 'fe', 'lite', 'air', 'neo', 'classic', 'se'];
  for (const variant of VARIANT_GUARD) {
    const inModel = new RegExp(`(?:^| )${variant}(?: |$)`).test(modelNorm);
    const inTitle = new RegExp(`(?:^| )${variant}(?: |$)`).test(titleNorm);
    // Cho phép "fe+" khớp "fe plus"
    if (variant === 'plus' && modelNorm.includes('fe+') && titleNorm.includes('fe plus')) continue;
    if (variant === 'plus' && modelNorm.includes('fe plus') && titleNorm.includes('fe+')) continue;
    if (inModel !== inTitle) {
      // Ngoại lệ: Apple iPhone 15 Plus không nhầm sang iPhone 15; S25 Ultra không nhầm sang S25
      return false;
    }
  }

  // 4) Kiểm tra dung lượng (64GB / 128GB / 256GB / 512GB / 1TB / 2TB) nếu model có dung lượng cụ thể
  const storageCaps = storageNorm.match(/\b(32gb|64gb|128gb|256gb|512gb|1tb|2tb)\b/g);
  if (storageCaps && storageCaps.length > 0) {
    // Lấy dung lượng ROM (thường là số lớn nhất hoặc số cuối cùng trong 12GB/256GB)
    const targetRom = storageCaps[storageCaps.length - 1];
    const titleCaps = titleNorm.match(/\b(32gb|64gb|128gb|256gb|512gb|1tb|2tb)\b/g);
    if (titleCaps && titleCaps.length > 0) {
      if (!titleCaps.includes(targetRom)) return false;
    } else if (catalogModel.brand === 'Apple') {
      // Với iPhone/iPad bắt buộc tiêu đề web phải ghi rõ đúng dung lượng
      return false;
    }
  }

  // 5) Kiểm tra bản 5G/LTE với iPad/Tablet nếu catalog phân tách rõ
  if (catalogModel.brand === 'Tablet') {
    const modelIs5G = /\b(5g|4g|lte)\b/.test(modelNorm);
    const titleIs5G = /\b(5g|4g|lte)\b/.test(titleNorm);
    if (modelIs5G !== titleIs5G) return false;
  }

  return true;
}

/**
 * Kiểm tra ngưỡng an toàn chống ghi đè giá bất thường
 * (Tránh trường hợp parse nhầm giá phụ kiện hoặc giá máy lỗi nặng làm sai lệch bảng)
 */
function isPriceSane(newPrice, oldPrice, model) {
  if (!newPrice || newPrice < 150000 || newPrice > 150000000) return false;

  // Lấy giá tham chiếu từ chính chuỗi đó trước đây hoặc từ trung vị các chuỗi khác
  const refPrices = [];
  if (oldPrice && oldPrice > 0) refPrices.push(oldPrice);
  for (const c of CHAINS) {
    const p = model.prices[c.key];
    if (p && p > 0) refPrices.push(p);
  }
  if (refPrices.length === 0) return true;

  refPrices.sort((a, b) => a - b);
  const median = refPrices[Math.floor(refPrices.length / 2)];
  const ratio = newPrice / median;

  // Chấp nhận biến động hợp lý trong khoảng 55% – 155% giá thị trường hiện tại
  return ratio >= 0.55 && ratio <= 1.55;
}

// ============================================================================
// 6. QUY TRÌNH CHÍNH: QUÉT 8 CHUỖI -> ĐỐI CHIẾU -> GHI LỊCH SỬ -> LƯU prices.json
// ============================================================================
async function runCrawler() {
  const startedAt = Date.now();
  const ts = getVietnamTimestamps();
  console.log(`\n========================================================`);
  console.log(`[Start] Quét giá máy cũ thật 8 chuỗi lúc ${ts.full} (GMT+7)`);
  console.log(`========================================================`);

  const state = await loadBaselineData();
  const crawlReport = {
    ranAt: ts.full,
    durationMs: 0,
    totalPriceChanges: 0,
    chains: {}
  };

  // Quét tuần tự từng chuỗi để tránh quá tải mạng và log rõ ràng
  for (const chain of CHAINS) {
    const urls = CRAWL_TARGETS[chain.key] || [];
    console.log(`\n[${chain.name}] Đang quét ${urls.length} trang danh mục...`);

    const rawItems = [];
    let okPages = 0;

    for (const url of urls) {
      const html = await fetchHtmlWithRetry(url);
      if (!html) continue;
      okPages++;

      const fromJson = extractFromEmbeddedJson(html, chain.key);
      const fromHtml = extractFromHtmlLines(html, chain.key);
      rawItems.push(...fromJson, ...fromHtml);

      // Nghỉ nhẹ 400ms giữa các trang cùng domain
      await new Promise((r) => setTimeout(r, 400));
    }

    // Khử trùng lặp theo title + price
    const uniqueMap = new Map();
    for (const it of rawItems) {
      const key = `${normalizeText(it.title)}|${it.price}`;
      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, it);
      }
    }
    const candidates = Array.from(uniqueMap.values());
    console.log(`  -> Thành công ${okPages}/${urls.length} trang | Thu được ${candidates.length} mục giá ứng viên.`);

    let matchedModels = 0;
    let updatedPrices = 0;

    for (const model of state.models) {
      // Tìm tất cả ứng viên khớp chính xác model & dung lượng
      const matches = candidates.filter((cand) => isStrictModelMatch(cand.title, model));
      if (matches.length === 0) continue;

      // Sắp xếp: Ưu tiên tình trạng Cũ Đẹp 99% trước, cùng mức ưu tiên thì lấy giá bán thấp nhất
      matches.sort((a, b) => {
        const prioDiff = getConditionPriority(b.title) - getConditionPriority(a.title);
        if (prioDiff !== 0) return prioDiff;
        return a.price - b.price;
      });

      const best = matches[0];
      if (getConditionPriority(best.title) < 0) continue;

      const oldPrice = model.prices[chain.key] || 0;
      if (!isPriceSane(best.price, oldPrice, model)) {
        console.log(
          `  [SKIP-ANOMALY] ${chain.name} | ${model.model} (${model.storage}): bỏ qua giá bất thường ${best.price.toLocaleString('vi-VN')}đ (nguồn: "${best.title}")`
        );
        continue;
      }

      matchedModels++;

      // Cập nhật số lượng tồn kho HHM nếu có
      if (chain.key === 'hhm' && best.stockCount && best.stockCount > 0) {
        model.stockNote = `HHM tồn ${best.stockCount} máy • Cập nhật web ${ts.short}`;
      }

      // Chỉ cập nhật và ghi lịch sử khi giá THỰC SỰ thay đổi
      if (best.price !== oldPrice) {
        model.prices[chain.key] = best.price;
        model.updatedAt = ts.short;

        const diff = oldPrice > 0 ? best.price - oldPrice : 0;
        const pct = oldPrice > 0 ? Number(((diff / oldPrice) * 100).toFixed(2)) : 0;
        const trend = diff < 0 ? 'Giảm giá' : diff > 0 ? 'Tăng giá' : 'Giữ nguyên';

        state.history.push({
          id: state.history.length + 1,
          timestamp: ts.full,
          date: ts.dateKey,
          modelId: model.id,
          model: model.model,
          storage: model.storage,
          chainKey: chain.key,
          chainName: chain.name,
          oldPrice: oldPrice,
          newPrice: best.price,
          diff: diff,
          pct: pct,
          trend: trend,
          note:
            oldPrice === 0
              ? `Mới phát hiện trên web ${chain.name} (${best.title.slice(0, 55)})`
              : `Quét tự động 09:00 web ${chain.name}`
        });

        updatedPrices++;
        crawlReport.totalPriceChanges++;
        console.log(
          `  [CHANGE] ${model.model} (${model.storage}): ${oldPrice.toLocaleString('vi-VN')}đ -> ${best.price.toLocaleString('vi-VN')}đ (${trend})`
        );
      }
    }

    crawlReport.chains[chain.key] = {
      name: chain.name,
      okPages,
      totalPages: urls.length,
      parsedCandidates: candidates.length,
      matchedModels,
      updatedPrices
    };
  }

  // Giới hạn lịch sử tối đa 5.000 dòng gần nhất để giữ file prices.json nhẹ và tải nhanh
  if (state.history.length > 5000) {
    state.history = state.history.slice(-5000);
  }

  crawlReport.durationMs = Date.now() - startedAt;

  const output = {
    updatedAt: ts.full,
    source: 'GitHub Actions Auto-Crawl (8 Websites)',
    crawlReport,
    models: state.models,
    history: state.history
  };

  await fs.writeFile(PRICES_FILE, JSON.stringify(output, null, 2) + '\n', 'utf8');

  console.log(`\n========================================================`);
  console.log(`[Done] Hoàn tất sau ${(crawlReport.durationMs / 1000).toFixed(1)}s!`);
  console.log(`[Done] Tổng thay đổi giá thật ghi nhận: ${crawlReport.totalPriceChanges}`);
  console.log(`[Done] Đã ghi kết quả vào: ${PRICES_FILE}`);
  console.log(`========================================================\n`);
}

runCrawler().catch((err) => {
  console.error('[FATAL] Lỗi chạy crawler:', err);
  process.exit(1);
});
