import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { cleanShopeeOriginUrl, formatShopeeSubId, validateProductCompliance, wrapShopeeAffiliateUrl } from './sync.mjs';
import {
  extractProductNameFromDescription,
  formatIsoDateWib,
  getGeminiCascade,
  isDailyQuotaError,
  isQuotaOrRateLimitError,
  parseEnglishDateToIso,
  parseJsonFromModelOutput,
  parseRelativeDateWib,
  selectBestShopeeCandidate,
} from './auto-publish-gadgetin.mjs';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DATA_DIR = path.join(ROOT_DIR, 'data');

async function exists(p) {
  try { await fs.access(p); return true; } catch { return false; }
}

function testCompliance() {
  const ok = {
    slug: 'poco-f9-ultra',
    productName: 'POCO F9 Ultra',
    title: 'POCO F9 Ultra Review',
    category: 'flagship',
    brand: 'POCO',
    sellerTier: 'Shopee Mall',
    affiliateUrl: 'https://s.shopee.co.id/test123',
    tldr: 'Speaker mantap dan layar 185Hz.',
    status: 'publish',
  };
  assert.equal(validateProductCompliance(ok).valid, true, 'Produk Mall valid harus lolos');

  const badCases = [
    { ...ok, productName: 'Vape Mod X' },
    { ...ok, productName: 'Rokok Elektrik Pod' },
    { ...ok, productName: 'Susu Formula Bayi' },
    { ...ok, productName: 'iPhone Replika Supercopy' },
    { ...ok, sellerTier: 'Toko Biasa' },
    { ...ok, affiliateUrl: 'http://shopee.co.id/insecure' },
    { ...ok, status: 'draft' },
  ];
  for (const c of badCases) {
    assert.equal(validateProductCompliance(c).valid, false, `Harus menolak "${c.productName}" / "${c.sellerTier}" / "${c.status}"`);
  }
  console.log(`[verify] OK: Unit test kepatuhan Shopee (${badCases.length + 1} skenario)`);
}

function testAffiliateWrapping() {
  const baseSearch = 'https://shopee.co.id/search?keyword=iQOO%2016%205G%20official';
  const wrapped = wrapShopeeAffiliateUrl(baseSearch, '11301234567', 'webapp_gadgetku_flagship_iqoo16');
  const parsed = new URL(wrapped);
  assert.equal(parsed.origin + parsed.pathname, 'https://s.shopee.co.id/an_redir');
  assert.equal(parsed.searchParams.get('affiliate_id'), '11301234567');
  assert.equal(parsed.searchParams.get('sub_id'), 'webapp_gadgetku_flagship_iqoo16');
  assert.equal(parsed.searchParams.get('origin_link'), baseSearch);

  const dirty = 'https://shopee.co.id/search?keyword=POCO&utm_source=fb&utm_medium=cpc&gads_t_sig=xyz&sp_atk=abc&xptdk=123';
  const cleanedWrapped = new URL(wrapShopeeAffiliateUrl(dirty, '11301234567', 'sub_a'));
  const cleanOrigin = new URL(cleanedWrapped.searchParams.get('origin_link'));
  assert.equal(cleanOrigin.searchParams.get('keyword'), 'POCO');
  for (const badKey of ['utm_source', 'utm_medium', 'gads_t_sig', 'sp_atk', 'xptdk']) {
    assert.equal(cleanOrigin.searchParams.has(badKey), false, `Harus hapus param ${badKey}`);
  }

  for (const untouched of ['https://s.shopee.co.id/7pABC123', 'https://shope.ee/xyz', 'https://invol.co/abc']) {
    assert.equal(wrapShopeeAffiliateUrl(untouched, '11301234567', 'sub_a'), untouched, `Harus biarkan utuh: ${untouched}`);
  }

  const rewrapped = wrapShopeeAffiliateUrl(wrapped, '11999888777', 'webapp_gadgetku_flagship_iqoo16');
  const reParsed = new URL(rewrapped);
  assert.equal(reParsed.searchParams.get('affiliate_id'), '11999888777');
  assert.equal(reParsed.searchParams.get('origin_link'), baseSearch, 'Tidak boleh double-encode origin_link');

  assert.equal(wrapShopeeAffiliateUrl(baseSearch, '', 'sub_a'), baseSearch);
  assert.equal(wrapShopeeAffiliateUrl(baseSearch, 'abc123', 'sub_a'), baseSearch);

  assert.equal(formatShopeeSubId('a!-b-c-d-e-f'), 'a-b-c-d-e');
  console.log('[verify] OK: Unit test pembungkusan Shopee an_redir (7 skenario)');
}

function testVideoDateParsing() {
  assert.equal(formatIsoDateWib('2026-12-26T18:30:00+00:00'), '2026-12-27', 'Harus konversi UTC ke tanggal WIB (+7)');
  assert.equal(parseEnglishDateToIso('Sep 15, 2026'), '2026-09-15');
  assert.equal(parseEnglishDateToIso('Premiered Oct 3, 2026'), '2026-10-03');
  assert.equal(parseEnglishDateToIso('Streamed live on Aug 18, 2026'), '2026-08-18');
  const fixedNow = Date.parse('2026-12-29T00:00:00Z');
  assert.equal(parseRelativeDateWib('2 bln lalu', fixedNow), '2026-10-30');
  assert.notEqual(parseRelativeDateWib('3 bln lalu', fixedNow), '2026-12-29');
  assert.notEqual(parseRelativeDateWib('1 thn lalu', fixedNow), '2026-12-29');
  assert.notEqual(parseRelativeDateWib('2 mgg lalu', fixedNow), '2026-12-29');
  console.log('[verify] OK: Unit test parsing tanggal YouTube WIB (8 skenario)');
}

function testShopeeCleaningAndExtraction() {
  // cleanShopeeOriginUrl: strip creator tracking params + normalize universal-link & stray ?/
  const dirtyUniv = 'https://shopee.co.id/universal-link/product/1568183210/49272345069?mmp_pid=an_999&d_id=abc&smtt=0.1&deep_and_web=1&extraParams=%7B%7D&utm_source=yt&gads_t_sig=xyz';
  assert.equal(cleanShopeeOriginUrl(dirtyUniv), 'https://shopee.co.id/product/1568183210/49272345069', 'Harus bersihkan param pelacak & universal-link');
  assert.equal(cleanShopeeOriginUrl('https://shopee.co.id/studioponsel?/'), 'https://shopee.co.id/studioponsel', 'Harus bersihkan akhiran ?/');

  // selectBestShopeeCandidate: prefer iQOO 16 over iQOO 16s
  const iqooDesc = 'Beli iQOO 16 di sini:\niQOO 16: https://id.shp.ee/6PSQNCx1\niQOO 16s: https://id.shp.ee/zTigEMMg\n\nBarang bekas review: https://shopee.co.id/bekas';
  const iqooLinks = [
    { url: 'https://id.shp.ee/6PSQNCx1', line: 'iQOO 16: https://id.shp.ee/6PSQNCx1', start: 21 },
    { url: 'https://id.shp.ee/zTigEMMg', line: 'iQOO 16s: https://id.shp.ee/zTigEMMg', start: 57 },
    { url: 'https://shopee.co.id/bekas', line: 'Barang bekas review: https://shopee.co.id/bekas', start: 95 },
  ];
  assert.equal(
    selectBestShopeeCandidate(iqooDesc, iqooLinks, { productName: 'iQOO 16', videoTitle: 'Android paling KENCENG', category: 'flagship' }),
    'https://id.shp.ee/6PSQNCx1',
    'Harus pilih link iQOO 16 daripada iQOO 16s atau barang bekas review'
  );

  // selectBestShopeeCandidate: skip sponsored Spigen/Sharge/UniTAG links, pick studioponsel
  const ipDesc = 'Pinjaman unit: https://shopee.co.id/studioponsel?/\nCase Spigen: https://id.shp.ee/spigen1\nCharger Sharge: https://id.shp.ee/sharge1\nUniTAG stand: https://id.shp.ee/unitag1\n\nBarang bekas review: https://shopee.co.id/oldshop';
  const ipLinks = [
    { url: 'https://shopee.co.id/studioponsel?/', line: 'Pinjaman unit: https://shopee.co.id/studioponsel?/', start: 0 },
    { url: 'https://id.shp.ee/spigen1', line: 'Case Spigen: https://id.shp.ee/spigen1', start: 52 },
    { url: 'https://id.shp.ee/sharge1', line: 'Charger Sharge: https://id.shp.ee/sharge1', start: 90 },
    { url: 'https://id.shp.ee/unitag1', line: 'UniTAG stand: https://id.shp.ee/unitag1', start: 130 },
    { url: 'https://shopee.co.id/oldshop', line: 'Barang bekas review: https://shopee.co.id/oldshop', start: 171 },
  ];
  assert.equal(
    selectBestShopeeCandidate(ipDesc, ipLinks, { productName: 'iPhone 18 Pro Max', videoTitle: 'Unboxing + tes fitur baru iPhone 18 Pro & Pro Max!', category: 'flagship' }),
    'https://shopee.co.id/studioponsel?/',
    'Harus lewati link aksesoris sponsor dan pilih studioponsel'
  );

  // selectBestShopeeCandidate: ignore links after Barang bekas review
  const onlyBoiler = 'Cuma cerita biasa\n\nBarang bekas review:\nhttps://shopee.co.id/bekasreview';
  assert.equal(
    selectBestShopeeCandidate(onlyBoiler, [{ url: 'https://shopee.co.id/bekasreview', line: 'https://shopee.co.id/bekasreview', start: 40 }], { productName: 'HP Tes', category: 'midrange' }),
    '',
    'Harus abaikan link Shopee setelah Barang bekas review'
  );

  // extractProductNameFromDescription
  assert.equal(
    extractProductNameFromDescription('GA PERNAH COBAIN TABLET SEPECAH INI!!!', '00:00 Intro\n08:15 Kesimpulan Lenovo Tab Plus Gen 2\n\nBarang bekas review:'),
    'Lenovo Tab Plus Gen 2'
  );
  assert.equal(
    extractProductNameFromDescription('Berasa kolab iPhone & Xiaomi...', '00:00 Unboxing\n02:10 Fitur Itel A300+\n06:40 Tes gaming'),
    'Itel A300+'
  );
  assert.equal(
    extractProductNameFromDescription('HP SPECIAL EDITION HARRY POTTER!!!', '00:00 Intro\n01:30 Unboxing realme 16 Pro Harry Potter Edition\n09:00 Kesimpulan'),
    'realme 16 Pro Harry Potter Edition'
  );

  console.log('[verify] OK: Unit test pembersihan Shopee, seleksi kandidat & ekstraksi produk (8 skenario)');
}

function testAiCascadeHelpers() {
  const def = getGeminiCascade('');
  assert.equal(def[0]?.model, 'gemini-3.5-flash-lite', 'Model utama cascade wajib gemini-3.5-flash-lite');
  assert.equal(def[0]?.supportsVideo, true);
  assert.equal(def[1]?.model, 'gemini-3.1-flash-lite', 'Cadangan #2 wajib gemini-3.1-flash-lite');
  assert.ok(def.some((e) => e.model === 'gemini-helium'), 'Cascade wajib menyertakan gemini-helium');
  const gemma = def.find((e) => e.model === 'gemma-4-31b-it');
  assert.ok(gemma && gemma.supportsVideo === false, 'gemma-4-31b-it wajib masuk fallback teks (supportsVideo=false)');

  const custom = getGeminiCascade('gemini-3.1-flash-lite, gemma-4-31b-it');
  assert.equal(custom.length, 2);
  assert.equal(custom[0].model, 'gemini-3.1-flash-lite');
  assert.equal(custom[0].supportsVideo, true);
  assert.equal(custom[1].model, 'gemma-4-31b-it');
  assert.equal(custom[1].supportsVideo, false);

  const dailyErr = new Error('429 Rate limit exceeded for model gemini-helium (limit: 20 requests per day on Free Tier). Please retry in 6h15m55s');
  assert.equal(isQuotaOrRateLimitError(dailyErr), true);
  assert.equal(isDailyQuotaError(dailyErr), true);

  const rpmErr = new Error('429 Too many requests per minute');
  assert.equal(isQuotaOrRateLimitError(rpmErr), true);
  assert.equal(isDailyQuotaError(rpmErr), false);

  assert.deepEqual(parseJsonFromModelOutput('{"product_name":"Test"}'), { product_name: 'Test' });
  assert.deepEqual(parseJsonFromModelOutput('```json\n{"product_name":"Test"}\n```'), { product_name: 'Test' });

  console.log('[verify] OK: Unit test cascade AI, deteksi limit 429 & parser JSON (8 skenario)');
}

async function checkWeightBudget() {
  const cssSize = (await fs.stat(path.join(DIST_DIR, 'assets', 'css', 'main.css'))).size;
  const jsSize = (await fs.stat(path.join(DIST_DIR, 'assets', 'js', 'app.js'))).size;
  assert.ok(cssSize <= 25 * 1024, `CSS melebihi batas 25 KB (${(cssSize / 1024).toFixed(1)} KB)`);
  assert.ok(jsSize <= 24 * 1024, `JS melebihi batas 24 KB (${(jsSize / 1024).toFixed(1)} KB)`);

  const imgDir = path.join(DIST_DIR, 'assets', 'images');
  const imgs = await fs.readdir(imgDir);
  let totalImg = 0;
  for (const f of imgs) {
    assert.ok(f.endsWith('.webp'), `Semua gambar wajib .webp: ${f}`);
    const sz = (await fs.stat(path.join(imgDir, f))).size;
    totalImg += sz;
    assert.ok(sz <= 90 * 1024, `Gambar ${f} melebihi batas 90 KB (${(sz / 1024).toFixed(1)} KB)`);
  }
  console.log(`[verify] OK: Mobile budget — CSS ${(cssSize / 1024).toFixed(1)} KB, JS ${(jsSize / 1024).toFixed(1)} KB, ${imgs.length} WebP (total ${(totalImg / 1024).toFixed(1)} KB)`);
}

async function checkPages() {
  const config = JSON.parse(await fs.readFile(path.join(ROOT_DIR, 'site.config.json'), 'utf8'));
  const data = JSON.parse(await fs.readFile(path.join(DATA_DIR, 'articles.json'), 'utf8'));
  assert.ok(data.articles.length >= 1, 'Wajib minimal 1 artikel review');
  const forbiddenBrands = new Set(['Tidak Disebutkan', 'Edisi Kolaborasi', 'Kustom / Butik']);
  for (const art of data.articles) {
    assert.match(String(art.videoDate || ''), /^\d{4}-\d{2}-\d{2}$/, `Artikel ${art.slug}: videoDate tidak valid (${art.videoDate})`);
    assert.equal(forbiddenBrands.has(String(art.brand || '').trim()), false, `Artikel ${art.slug}: brand placeholder terlarang (${art.brand})`);
    assert.equal(
      /Ringkasan cepat .* berdasarkan video publik GadgetIn|video reupload/i.test(String(art.tldr || '')),
      false,
      `Artikel ${art.slug}: tldr masih memakai fallback/reupload placeholder`
    );
    const highlightsText = Array.isArray(art.highlights) ? art.highlights.join(' ') : String(art.highlights || '');
    assert.equal(
      highlightsText.includes('Pembahasan utama mengacu pada video publik GadgetIn'),
      false,
      `Artikel ${art.slug}: highlights masih memakai teks fallback deterministik`
    );
    const specsText = typeof art.specs === 'object' && art.specs !== null ? JSON.stringify(art.specs) : String(art.specs || '');
    assert.equal(
      /hapus klausa/i.test(specsText),
      false,
      `Artikel ${art.slug}: specs mengandung catatan prompt yang bocor ("hapus klausa")`
    );
  }

  const catPages = config.categories.map((c) => `kategori/${c.slug}/index.html`);
  const pageSize = 12;
  const totalPages = Math.max(1, Math.ceil(data.articles.length / pageSize));
  const archivePages = Array.from({ length: Math.max(0, totalPages - 1) }, (_, i) => `halaman/${i + 2}/index.html`);
  const pages = [
    'index.html',
    'bandingkan/index.html',
    'tentang/index.html',
    ...catPages,
    ...archivePages,
    '404.html',
    'dashboard/index.html',
    ...data.articles.map((a) => `review/${a.slug}/index.html`),
  ];

  for (const f of [...pages, 'review-view.html', 'sitemap.xml', 'robots.txt', 'rss.xml', 'llms.txt', 'llms-full.txt', 'data/articles.json', 'data/scheduler-status.json', 'assets/css/dashboard.css', 'assets/js/dashboard.js', 'assets/js/review-view.js']) {
    assert.equal(await exists(path.join(DIST_DIR, f)), true, `Hilang di dist/: ${f}`);
  }

  const titles = new Set();
  const canonSet = new Set();
  let affCount = 0;
  let assetCount = 0;
  let ldBlockCount = 0;

  for (const rel of pages) {
    const html = await fs.readFile(path.join(DIST_DIR, rel), 'utf8');
    assert.equal(html.includes('fonts.googleapis.com'), false, `${rel}: jangan muat font eksternal agar ringan di HP`);

    const t = html.match(/<title>([^<]+)<\/title>/i)?.[1]?.trim();
    assert.ok(t && !titles.has(t), `${rel}: title kosong atau duplikat`);
    titles.add(t);

    const d = html.match(/<meta\s+name="description"\s+content="([^"]+)"/i)?.[1]?.trim();
    assert.ok(d && d.length >= 30, `${rel}: meta description kurang`);
    const isEvergreenPage =
      rel === 'index.html' || rel === 'bandingkan/index.html' || rel === 'tentang/index.html' || rel.startsWith('kategori/') || rel.startsWith('halaman/');
    if (isEvergreenPage) {
      assert.equal(/\b10\s+(?:review|gadget|hp)\b|\b2026\b/i.test(t), false, `${rel}: title masih menyebut 10/2026 (${t})`);
      assert.equal(/\b10\s+(?:review|gadget|hp)\b|\b2026\b/i.test(d), false, `${rel}: description masih menyebut 10/2026 (${d})`);
    }

    const c = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i)?.[1];
    assert.ok(c && c.startsWith(config.siteUrl) && !canonSet.has(c), `${rel}: canonical tidak valid/duplikat`);
    canonSet.add(c);

    assert.equal((html.match(/<h1\b[^>]*>/gi) ?? []).length, 1, `${rel}: wajib tepat 1 <h1>`);
    if (rel === 'index.html') {
      assert.ok(html.includes('<h1 id="hero-title">'), 'index.html wajib memuat <h1 id="hero-title">');
      assert.ok(html.includes('class="footer-tagline"'), 'index.html wajib memuat .footer-tagline');
      assert.ok(html.includes('class="yt-channel-head"'), 'index.html wajib memuat .yt-channel-head');
      assert.ok(html.includes('yt-tabs'), 'index.html wajib memuat tab channel .yt-tabs');
      assert.ok(html.includes('id="channel-spotlight"'), 'index.html wajib memuat #channel-spotlight');
      assert.ok(html.includes('id="channel-about-dialog"'), 'index.html wajib memuat #channel-about-dialog');
      assert.ok(html.includes('id="worth-shelf"') && html.includes('aria-roledescription="carousel"'), 'index.html wajib memuat carousel #worth-shelf');
      assert.ok(html.includes('id="load-more-btn"'), 'index.html wajib memuat #load-more-btn');
      assert.ok(html.includes('class="cat-explore"'), 'index.html wajib memuat .cat-explore');
      assert.match(html, /id="feed-grid"[^>]*data-paged="1"/, 'index.html #feed-grid wajib data-paged="1"');
      const feedBlock = html.match(/<div id="feed-grid"[\s\S]*?<\/div>\s*<div id="empty-state"/i)?.[0] || '';
      const feedCardCount = (feedBlock.match(/<article\b[^>]*data-article-card/gi) ?? []).length;
      assert.ok(feedCardCount >= 1 && feedCardCount <= pageSize, `index.html #feed-grid wajib 1..${pageSize} kartu awal (aktual: ${feedCardCount})`);
      if (totalPages > 1) assert.ok(html.includes('href="/halaman/2"'), 'index.html wajib memuat tautan /halaman/2');
    }
    if (rel === 'dashboard/index.html') {
      assert.match(html, /noindex,\s*nofollow/i, 'dashboard wajib noindex, nofollow');
      assert.equal(html.includes('gk-telemetry'), false, 'dashboard tidak boleh melacak dirinya sendiri');
      for (const reqId of ['open-articles-stats-btn', 'open-devices-stats-btn', 'stats-articles-detail', 'articles-stats-table', 'stats-devices-detail', 'site-title', 'site-footer-text']) {
        assert.ok(html.includes(`id="${reqId}"`), `dashboard/index.html wajib memuat #${reqId}`);
      }
    } else if (rel !== '404.html') {
      assert.equal(html.includes('dashboard.js'), false, `${rel}: tidak boleh memuat dashboard.js`);
      assert.match(html, /max-image-preview:large/i, `${rel}: robots meta wajib max-image-preview:large`);
      assert.match(html, /hreflang="id"/i, `${rel}: wajib hreflang="id"`);
      assert.match(html, /application\/rss\+xml/i, `${rel}: wajib link alternate RSS`);
      assert.match(html, /property="og:image:width"\s+content="\d+"/i, `${rel}: wajib og:image:width`);
    }

    // Parse and validate every JSON-LD script block
    const ldObjects = [];
    for (const m of html.matchAll(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/gi)) {
      let parsed;
      try {
        parsed = JSON.parse(m[1]);
      } catch (err) {
        throw new Error(`${rel}: JSON-LD tidak valid (${err.message})`);
      }
      ldBlockCount += 1;
      ldObjects.push(parsed);
    }

    if (rel.startsWith('review/')) {
      const slug = rel.slice('review/'.length, -'/index.html'.length);
      const art = data.articles.find((a) => a.slug === slug);
      assert.ok(html.includes('<time datetime="'), `${rel}: wajib <time datetime="...">`);
      const artLd = ldObjects.find((o) => o['@type'] === 'Article');
      const prodLd = ldObjects.find((o) => o['@type'] === 'Product');
      const faqLd = ldObjects.find((o) => o['@type'] === 'FAQPage');
      const bcLd = ldObjects.find((o) => o['@type'] === 'BreadcrumbList');
      assert.ok(artLd && artLd.mainEntityOfPage, `${rel}: Article JSON-LD / mainEntityOfPage hilang`);
      assert.equal(artLd.datePublished, art?.videoDate, `${rel}: datePublished (${artLd.datePublished}) != videoDate (${art?.videoDate})`);
      assert.equal(artLd.dateModified, art?.videoDate, `${rel}: dateModified (${artLd.dateModified}) != videoDate (${art?.videoDate})`);
      assert.ok(prodLd && prodLd.review && prodLd.review.reviewRating?.worstRating === 1, `${rel}: Product.reviewRating.worstRating wajib 1`);
      const prosCount = (art?.pros || []).filter((x) => String(x || '').trim()).length;
      const consCount = (art?.cons || []).filter((x) => String(x || '').trim()).length;
      if (prosCount + consCount >= 2) {
        if (prosCount > 0) assert.ok(prodLd.review.positiveNotes?.itemListElement?.length >= 1, `${rel}: positiveNotes hilang`);
        if (consCount > 0) assert.ok(prodLd.review.negativeNotes?.itemListElement?.length >= 1, `${rel}: negativeNotes hilang`);
      }
      assert.ok(faqLd && faqLd.mainEntity?.length === 3, `${rel}: FAQPage wajib 3 pertanyaan`);
      assert.ok(bcLd && bcLd.itemListElement?.length === 3, `${rel}: BreadcrumbList review wajib 3 level`);
    }

    if (rel.startsWith('kategori/')) {
      assert.ok(ldObjects.some((o) => o['@type'] === 'CollectionPage'), `${rel}: kategori wajib CollectionPage JSON-LD`);
      assert.ok(ldObjects.some((o) => o['@type'] === 'BreadcrumbList'), `${rel}: kategori wajib BreadcrumbList JSON-LD`);
    }

    if (rel.startsWith('halaman/')) {
      assert.ok(ldObjects.some((o) => o['@type'] === 'CollectionPage'), `${rel}: halaman arsip wajib CollectionPage JSON-LD`);
      assert.ok(ldObjects.some((o) => o['@type'] === 'BreadcrumbList'), `${rel}: halaman arsip wajib BreadcrumbList JSON-LD`);
      assert.ok(html.includes('rel="prev"'), `${rel}: halaman arsip wajib link rel="prev"`);
    }

    for (const tag of html.match(/<a\b[^>]*data-affiliate-link="true"[^>]*>/gi) ?? []) {
      affCount += 1;
      assert.match(tag, /rel="sponsored nofollow noopener noreferrer"/, `${rel}: rel afiliasi salah`);
      assert.match(tag, /target="_blank"/, `${rel}: target="_blank" wajib ada`);
    }

    for (const m of html.matchAll(/<table[^>]*class="compare-table"[^>]*style="([^"]*)"/gi)) {
      assert.match(m[1], /--label-2:\s*&quot;(?:(?!&quot;).)+&quot;/, `${rel}: CSS var --label-2 wajib di-escape`);
    }

    for (const m of html.matchAll(/(?:src|href)="(\/assets\/[^"#?]+)(?:[?#][^"]*)?"/gi)) {
      assetCount += 1;
      assert.equal(await exists(path.join(DIST_DIR, m[1].slice(1))), true, `${rel}: aset hilang ${m[1]}`);
    }

    for (const img of html.match(/<img\b[^>]*>/gi) ?? []) {
      if (img.includes('fetchpriority="high"')) {
        assert.equal(img.includes('loading="lazy"'), false, `${rel}: fetchpriority="high" tak boleh gabung loading="lazy"`);
      }
      assert.match(img, /\bwidth="\d+"/, `${rel}: img tanpa width`);
      assert.match(img, /\bheight="\d+"/, `${rel}: img tanpa height`);
    }
  }

  const robots = await fs.readFile(path.join(DIST_DIR, 'robots.txt'), 'utf8');
  for (const token of ['Disallow: /dashboard', 'Disallow: /review-view', 'OAI-SearchBot', 'PerplexityBot', 'Claude-SearchBot', 'Google-Extended', `Sitemap: ${config.siteUrl}/sitemap.xml`]) {
    assert.ok(robots.includes(token), `robots.txt wajib memuat "${token}"`);
  }

  const sitemap = await fs.readFile(path.join(DIST_DIR, 'sitemap.xml'), 'utf8');
  assert.ok(sitemap.includes('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"'), 'sitemap.xml wajib namespace image');
  assert.ok(sitemap.includes('<image:image>'), 'sitemap.xml wajib memuat <image:image>');
  assert.equal(sitemap.includes('/404'), false, '404 tidak boleh masuk sitemap.xml');
  assert.equal(sitemap.includes('/dashboard'), false, '/dashboard tidak boleh masuk sitemap.xml');
  assert.equal(sitemap.includes('/review-view'), false, '/review-view tidak boleh masuk sitemap.xml');
  for (const c of config.categories) {
    assert.ok(sitemap.includes(`${config.siteUrl}/kategori/${c.slug}`), `sitemap.xml wajib memuat /kategori/${c.slug}`);
  }
  if (totalPages > 1) {
    assert.ok(sitemap.includes(`${config.siteUrl}/halaman/2`), 'sitemap.xml wajib memuat /halaman/2');
  }
  const locs = (sitemap.match(/<loc>/g) ?? []).length;
  assert.equal(locs, pages.length - 2, `Jumlah URL sitemap (${locs}) != halaman publik (${pages.length - 2})`);

  const rss = await fs.readFile(path.join(DIST_DIR, 'rss.xml'), 'utf8');
  assert.ok(rss.includes('<rss version="2.0"') && rss.includes('<channel>') && rss.includes('<item>'), 'rss.xml tidak valid');

  const llms = await fs.readFile(path.join(DIST_DIR, 'llms.txt'), 'utf8');
  const llmsFull = await fs.readFile(path.join(DIST_DIR, 'llms-full.txt'), 'utf8');
  assert.ok(llms.length > 100 && llms.includes(`${config.siteUrl}/review/`), 'llms.txt tidak valid');
  assert.ok(llmsFull.length > 200 && llmsFull.includes(`${config.siteUrl}/review/`), 'llms-full.txt tidak valid');

  console.log(`[verify] OK: ${pages.length} halaman HTML valid (${ldBlockCount} blok JSON-LD, 1 <h1>, 0 external font)`);
  console.log(`[verify] OK: ${affCount} tautan afiliasi valid & ${assetCount} aset lokal terverifikasi`);
  console.log(`[verify] OK: sitemap.xml (${locs} URL + image), robots.txt (AI bots), rss.xml, llms.txt & llms-full.txt valid`);
}

async function main() {
  testCompliance();
  testAffiliateWrapping();
  testVideoDateParsing();
  testShopeeCleaningAndExtraction();
  testAiCascadeHelpers();
  await checkWeightBudget();
  await checkPages();
}

main().catch((err) => {
  console.error(`[verify] GAGAL: ${err.message}`);
  process.exit(1);
});
