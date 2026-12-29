import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { formatShopeeSubId, validateProductCompliance, wrapShopeeAffiliateUrl } from './sync.mjs';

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

  const pages = [
    'index.html',
    'bandingkan/index.html',
    'tentang/index.html',
    '404.html',
    'dashboard/index.html',
    ...data.articles.map((a) => `review/${a.slug}/index.html`),
  ];

  for (const f of [...pages, 'review-view.html', 'sitemap.xml', 'robots.txt', 'data/articles.json', 'data/scheduler-status.json', 'assets/css/dashboard.css', 'assets/js/dashboard.js']) {
    assert.equal(await exists(path.join(DIST_DIR, f)), true, `Hilang di dist/: ${f}`);
  }

  const titles = new Set();
  const canonSet = new Set();
  let affCount = 0;
  let assetCount = 0;

  for (const rel of pages) {
    const html = await fs.readFile(path.join(DIST_DIR, rel), 'utf8');
    assert.equal(html.includes('fonts.googleapis.com'), false, `${rel}: jangan muat font eksternal agar ringan di HP`);

    const t = html.match(/<title>([^<]+)<\/title>/i)?.[1]?.trim();
    assert.ok(t && !titles.has(t), `${rel}: title kosong atau duplikat`);
    titles.add(t);

    const d = html.match(/<meta\s+name="description"\s+content="([^"]+)"/i)?.[1]?.trim();
    assert.ok(d && d.length >= 30, `${rel}: meta description kurang`);
    if (rel === 'index.html' || rel === 'bandingkan/index.html' || rel === 'tentang/index.html') {
      assert.equal(/\b10\s+(?:review|gadget|hp)\b|\b2026\b/i.test(t), false, `${rel}: title masih menyebut 10/2026 (${t})`);
      assert.equal(/\b10\s+(?:review|gadget|hp)\b|\b2026\b/i.test(d), false, `${rel}: description masih menyebut 10/2026 (${d})`);
    }

    const c = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i)?.[1];
    assert.ok(c && c.startsWith(config.siteUrl) && !canonSet.has(c), `${rel}: canonical tidak valid/duplikat`);
    canonSet.add(c);

    assert.equal((html.match(/<h1\b[^>]*>/gi) ?? []).length, 1, `${rel}: wajib tepat 1 <h1>`);
    if (rel === 'dashboard/index.html') {
      assert.match(html, /noindex,\s*nofollow/i, 'dashboard wajib noindex, nofollow');
      assert.equal(html.includes('gk-telemetry'), false, 'dashboard tidak boleh melacak dirinya sendiri');
    } else if (rel !== '404.html') {
      assert.equal(html.includes('dashboard.js'), false, `${rel}: tidak boleh memuat dashboard.js`);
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

  const sitemap = await fs.readFile(path.join(DIST_DIR, 'sitemap.xml'), 'utf8');
  assert.equal(sitemap.includes('/404'), false, '404 tidak boleh masuk sitemap.xml');
  assert.equal(sitemap.includes('/dashboard'), false, '/dashboard tidak boleh masuk sitemap.xml');
  assert.equal(sitemap.includes('/review-view'), false, '/review-view tidak boleh masuk sitemap.xml');
  const locs = (sitemap.match(/<loc>/g) ?? []).length;
  assert.equal(locs, pages.length - 2, `Jumlah URL sitemap (${locs}) != halaman publik (${pages.length - 2})`);

  console.log(`[verify] OK: ${pages.length} halaman HTML valid (unik, 1 <h1>, 0 external font)`);
  console.log(`[verify] OK: ${affCount} tautan afiliasi valid & ${assetCount} aset lokal terverifikasi`);
  console.log(`[verify] OK: sitemap.xml (${locs} URL) & robots.txt valid`);
}

async function main() {
  testCompliance();
  testAffiliateWrapping();
  await checkWeightBudget();
  await checkPages();
}

main().catch((err) => {
  console.error(`[verify] GAGAL: ${err.message}`);
  process.exit(1);
});
