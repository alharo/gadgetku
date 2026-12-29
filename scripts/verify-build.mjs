import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { formatShopeeSubId, validateProductCompliance, wrapShopeeAffiliateUrl } from './sync.mjs';
import { formatIsoDateWib, parseEnglishDateToIso, parseRelativeDateWib } from './auto-publish-gadgetin.mjs';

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
  for (const art of data.articles) {
    assert.match(String(art.videoDate || ''), /^\d{4}-\d{2}-\d{2}$/, `Artikel ${art.slug}: videoDate tidak valid (${art.videoDate})`);
  }

  const catPages = config.categories.map((c) => `kategori/${c.slug}/index.html`);
  const pages = [
    'index.html',
    'bandingkan/index.html',
    'tentang/index.html',
    ...catPages,
    '404.html',
    'dashboard/index.html',
    ...data.articles.map((a) => `review/${a.slug}/index.html`),
  ];

  for (const f of [...pages, 'review-view.html', 'sitemap.xml', 'robots.txt', 'rss.xml', 'llms.txt', 'llms-full.txt', 'data/articles.json', 'data/scheduler-status.json', 'assets/css/dashboard.css', 'assets/js/dashboard.js']) {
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
      rel === 'index.html' || rel === 'bandingkan/index.html' || rel === 'tentang/index.html' || rel.startsWith('kategori/');
    if (isEvergreenPage) {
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
  await checkWeightBudget();
  await checkPages();
}

main().catch((err) => {
  console.error(`[verify] GAGAL: ${err.message}`);
  process.exit(1);
});
