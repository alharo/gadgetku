(() => {
  const STORE_KEY = 'gadgetku_cmp_v1';
  const MAX_CMP = 3;
  const FMT = new Intl.NumberFormat('id-ID');
  const PROD_HOSTS = new Set(['gadgetku.web.app', 'gadgetku-id.web.app', 'gadgetku-id.firebaseapp.com']);

  let articles = [];
  let picked = loadPicked();
  let activeCat = 'all';
  let applyFilterFn = null;
  let activeShopeeAffId = '';
  let activeDefaultSubId = 'webapp_gadgetku';

  function loadPicked() {
    try {
      const raw = sessionStorage.getItem(STORE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter((s) => typeof s === 'string').slice(0, MAX_CMP) : [];
    } catch { return []; }
  }
  function savePicked() {
    try { sessionStorage.setItem(STORE_KEY, JSON.stringify(picked)); } catch {}
  }
  function esc(v) {
    return String(v ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function cssEsc(v) {
    return String(v ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }
  function rupiah(n) { return `Rp ${FMT.format(Number(n) || 0)}`; }
  function safeUrl(u) {
    return typeof u === 'string' && /^https:\/\//i.test(u.trim()) ? u.trim() : '';
  }
  const STRIP_QS = new Set(['sp_atk', 'xptdk', 'uls_trackid', 'c', 'pid', 'affiliate_id', 'sub_id', 'mmp_pid', 'd_id', 'smtt', 'deep_and_web', 'exp_group', 'extraparams']);
  const cleanSlot = (v) => String(v ?? '').trim().replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 45);
  function formatShopeeSubId(subId, meta = {}) {
    const raw = String(subId ?? '').trim();
    if (raw) {
      const parts = raw.split('-').map(cleanSlot).filter(Boolean).slice(0, 5);
      if (parts.length) return parts.join('-');
    }
    return [cleanSlot(meta.defaultSubId || activeDefaultSubId), cleanSlot(meta.category), cleanSlot(meta.slug)].filter(Boolean).slice(0, 5).join('-') || 'webapp_gadgetku';
  }
  function cleanShopeeOrigin(c) {
    try {
      const u = new URL(String(c ?? '').trim());
      if (u.protocol !== 'https:') return '';
      const h = u.hostname.toLowerCase();
      if (h !== 'shopee.co.id' && h !== 'www.shopee.co.id' && h !== 'm.shopee.co.id') return '';
      if (/^\/universal-link\/product\//i.test(u.pathname)) u.pathname = u.pathname.replace(/^\/universal-link/i, '');
      for (const k of Array.from(u.searchParams.keys())) {
        const lk = k.toLowerCase();
        if (lk.startsWith('utm_') || lk.startsWith('gads_') || lk.startsWith('af_') || STRIP_QS.has(lk) || ((k === '/' || k === '') && !u.searchParams.get(k))) u.searchParams.delete(k);
      }
      if (u.search === '?/' || u.search === '?') u.search = '';
      return u.toString();
    } catch { return ''; }
  }
  function wrapShopeeAffiliateUrl(rawUrl, affId, subId = '', meta = {}) {
    const s = String(rawUrl ?? '').trim();
    const id = String(affId ?? '').trim();
    if (!/^[0-9]{4,24}$/.test(id)) return s;
    try {
      const p = new URL(s);
      if (p.protocol !== 'https:') return s;
      const h = p.hostname.toLowerCase();
      let cleaned = '';
      let subIn = subId;
      if (h === 's.shopee.co.id' && p.pathname === '/an_redir') {
        cleaned = cleanShopeeOrigin(p.searchParams.get('origin_link') || '');
        if (!subIn) subIn = p.searchParams.get('sub_id') || '';
      } else if (h === 'shopee.co.id' || h === 'www.shopee.co.id' || h === 'm.shopee.co.id') {
        cleaned = cleanShopeeOrigin(p.toString());
      }
      if (!cleaned) return s;
      const finalSub = formatShopeeSubId(subIn, meta);
      return `https://s.shopee.co.id/an_redir?origin_link=${encodeURIComponent(cleaned)}&affiliate_id=${encodeURIComponent(id)}&sub_id=${encodeURIComponent(finalSub)}`;
    } catch { return s; }
  }
  function resolveAffUrl(url, subId = '', category = '', slug = '') {
    const clean = safeUrl(url);
    return clean ? wrapShopeeAffiliateUrl(clean, activeShopeeAffId, subId, { defaultSubId: activeDefaultSubId, category, slug }) : '#';
  }
  function applyAffiliateLinks() {
    if (!/^[0-9]{4,24}$/.test(activeShopeeAffId)) return;
    document.querySelectorAll('a[data-affiliate-link="true"]').forEach((a) => {
      const next = resolveAffUrl(a.href, a.getAttribute('data-sub-id') || '', a.getAttribute('data-category') || '', a.getAttribute('data-slug') || '');
      if (next && next !== '#') a.href = next;
    });
    articles = articles.map((x) => ({ ...x, affiliateUrl: resolveAffUrl(x.affiliateUrl, x.subId, x.category, x.slug) }));
  }
  function imgPath(img) {
    if (!img) return '/assets/images/iqoo-16.webp';
    return /^https?:\/\//i.test(img) ? img : `/assets/images/${img}`;
  }
  function formatDateId(iso) {
    try {
      const d = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
      if (Number.isNaN(d.getTime())) return String(iso || '');
      return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' });
    } catch { return String(iso || ''); }
  }
  function getFsConfig() {
    const meta = document.querySelector('meta[name="gk-telemetry"]');
    if (!meta) return null;
    try {
      const cfg = JSON.parse(meta.content);
      return cfg?.projectId && cfg?.apiKey && cfg?.databaseId ? cfg : null;
    } catch { return null; }
  }
  function decodeFsVal(v) {
    if (!v || typeof v !== 'object') return undefined;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('booleanValue' in v) return Boolean(v.booleanValue);
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeFsVal);
    return undefined;
  }
  function decodeFsDoc(doc) {
    const out = {};
    for (const [k, v] of Object.entries(doc?.fields || {})) out[k] = decodeFsVal(v);
    return out;
  }

  function toast(msg) {
    const el = document.getElementById('app-toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.hidden = true; }, 2200);
  }

  function initFilters() {
    const grid = document.getElementById('feed-grid');
    if (!grid) return;

    const search = document.getElementById('filter-search');
    const sort = document.getElementById('filter-sort');
    const chips = Array.from(document.querySelectorAll('[data-cat-chip]'));
    const countEl = document.getElementById('results-count');
    const emptyEl = document.getElementById('empty-state');

    function apply() {
      const cards = Array.from(grid.querySelectorAll('[data-article-card]'));
      const q = (search?.value ?? '').trim().toLowerCase();
      const s = sort?.value ?? 'latest';
      const indexed = cards.map((card, i) => ({ card, i }));
      const liveCards = indexed.filter(({ card }) => card.dataset.hiddenByAdmin !== '1');

      const shown = liveCards.filter(({ card }) => {
        if (activeCat !== 'all' && card.dataset.category !== activeCat) return false;
        if (!q) return true;
        const hay = `${card.dataset.name} ${card.dataset.brand} ${card.dataset.title} ${card.dataset.tldr}`.toLowerCase();
        return hay.includes(q);
      });

      if (s === 'score-desc') shown.sort((a, b) => Number(b.card.dataset.score) - Number(a.card.dataset.score));
      else if (s === 'price-asc') shown.sort((a, b) => Number(a.card.dataset.price) - Number(b.card.dataset.price));
      else if (s === 'price-desc') shown.sort((a, b) => Number(b.card.dataset.price) - Number(a.card.dataset.price));
      else shown.sort((a, b) => String(b.card.dataset.date || '').localeCompare(String(a.card.dataset.date || '')) || a.i - b.i);

      const visibleSet = new Set(shown.map((x) => x.card));
      for (const { card } of indexed) card.hidden = !visibleSet.has(card);
      const frag = document.createDocumentFragment();
      for (const { card } of shown) frag.appendChild(card);
      grid.appendChild(frag);

      if (countEl) countEl.textContent = `${shown.length} dari ${liveCards.length} review`;
      if (emptyEl) emptyEl.hidden = shown.length > 0;
    }

    applyFilterFn = apply;
    chips.forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCat = btn.dataset.catChip || 'all';
        chips.forEach((c) => c.setAttribute('aria-pressed', String(c === btn)));
        apply();
      });
    });
    let stT;
    search?.addEventListener('input', () => {
      apply();
      clearTimeout(stT);
      if ((search.value || '').trim().length >= 2) {
        stT = setTimeout(() => sendTelemetry('search', { category: activeCat === 'all' ? '' : activeCat }), 900);
      }
    });
    sort?.addEventListener('change', apply);
    document.getElementById('filter-reset')?.addEventListener('click', () => {
      activeCat = 'all';
      chips.forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.catChip === 'all')));
      if (search) search.value = '';
      if (sort) sort.value = 'latest';
      apply();
    });
  }

  function updateCompareUI() {
    document.querySelectorAll('[data-compare-toggle]').forEach((btn) => {
      const slug = btn.dataset.compareToggle;
      const on = picked.includes(slug);
      btn.setAttribute('aria-pressed', String(on));
      btn.textContent = on ? 'Dipilih' : 'Bandingkan';
      btn.closest('.card')?.classList.toggle('card-selected', on);
    });

    const tray = document.getElementById('compare-tray');
    const chips = document.getElementById('compare-chips');
    const openBtn = document.getElementById('open-compare-btn');
    if (!tray || !chips || !openBtn) return;

    if (picked.length === 0) {
      tray.hidden = true;
      chips.innerHTML = '';
      return;
    }

    tray.hidden = false;
    chips.innerHTML = picked
      .map((slug) => {
        const a = articles.find((x) => x.slug === slug);
        const label = a ? a.productName : slug;
        return `<span class="compare-chip">${esc(label)} <button type="button" data-rm-cmp="${esc(slug)}" aria-label="Hapus ${esc(label)}">×</button></span>`;
      })
      .join('');
    chips.querySelectorAll('[data-rm-cmp]').forEach((b) =>
      b.addEventListener('click', () => toggle(b.dataset.rmCmp))
    );
    openBtn.textContent = `Bandingkan (${picked.length})`;
  }

  function toggle(slug) {
    if (!slug) return;
    if (picked.includes(slug)) {
      picked = picked.filter((s) => s !== slug);
    } else {
      if (picked.length >= MAX_CMP) {
        toast(`Maksimal ${MAX_CMP} gadget sekaligus.`);
        return;
      }
      picked = [...picked, slug];
    }
    savePicked();
    updateCompareUI();
  }

  function renderDialog() {
    const body = document.getElementById('compare-dialog-body');
    if (!body) return;
    const items = picked.map((s) => articles.find((a) => a.slug === s)).filter(Boolean);
    if (!items.length) {
      body.innerHTML = '<p>Pilih minimal 1 review gadget untuk dibandingkan.</p>';
      return;
    }

    const minPrice = Math.min(...items.map((a) => Number(a.priceIdr) || 0));
    const maxScore = Math.max(...items.map((a) => Number(a.score) || 0));
    const keys = Array.from(new Set(items.flatMap((a) => Object.keys(a.specs || {})))).slice(0, 6);
    const styleVars = items.map((a, i) => `--label-${i + 2}: "${cssEsc(a.productName)}";`).join(' ');

    body.innerHTML = `
      <div tabindex="0" role="region" aria-label="Tabel perbandingan pilihan" class="table-wrapper">
        <table class="compare-table" style="${esc(styleVars)}">
          <caption class="sr-only">Perbandingan ${items.length} gadget pilihan</caption>
          <thead>
            <tr>
              <th scope="col">Aspek</th>
              ${items.map((a) => `<th scope="col">${esc(a.productName)}<span class="col-sub">${esc(a.priceLabel)}</span></th>`).join('')}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Skor Ringkas</th>
              ${items.map((a) => `<td class="${items.length > 1 && Number(a.score) === maxScore ? 'cell-winner' : ''} mono">${Number(a.score).toFixed(1)}/10</td>`).join('')}
            </tr>
            <tr>
              <th scope="row">Estimasi Harga</th>
              ${items.map((a) => `<td class="${items.length > 1 && Number(a.priceIdr) === minPrice ? 'cell-winner' : ''} mono">${rupiah(a.priceIdr)}${items.length > 1 && Number(a.priceIdr) === minPrice ? ' (Termurah)' : ''}</td>`).join('')}
            </tr>
            ${keys.map((k) => `<tr><th scope="row">${esc(k)}</th>${items.map((a) => `<td>${esc(a.specs?.[k] ?? '—')}</td>`).join('')}</tr>`).join('')}
            <tr>
              <th scope="row">Toko Resmi</th>
              ${items.map((a) => `<td><a class="btn btn-primary btn-sm" href="${esc(resolveAffUrl(a.affiliateUrl, a.subId, a.category, a.slug))}" target="_blank" rel="sponsored nofollow noopener noreferrer" data-affiliate-link="true" data-slug="${esc(a.slug)}" data-sub-id="${esc(a.subId || '')}" data-category="${esc(a.category || '')}">Cek Shopee</a></td>`).join('')}
            </tr>
          </tbody>
        </table>
      </div>
      <p class="disclaimer-inline">Harga estimasi dapat berubah sewaktu-waktu sesuai promo resmi Shopee. Tautan mengandung tautan afiliasi tanpa biaya tambahan.</p>
    `;
  }

  function initCompare() {
    document.addEventListener('click', (e) => {
      const btn = e.target?.closest?.('[data-compare-toggle]');
      if (btn) toggle(btn.dataset.compareToggle);
    });
    document.getElementById('reset-compare-btn')?.addEventListener('click', () => {
      picked = []; savePicked(); updateCompareUI();
    });

    const dialog = document.getElementById('compare-dialog');
    const openBtn = document.getElementById('open-compare-btn');
    if (dialog && openBtn) {
      openBtn.addEventListener('click', () => {
        renderDialog();
        dialog.showModal();
        sendTelemetry('compare_open', { slug: picked.join(',').slice(0, 80).replace(/[^a-z0-9-]/g, '') });
      });
      dialog.addEventListener('close', () => { dialog.returnValue = ''; });

      if (!('closedBy' in HTMLDialogElement.prototype)) {
        const outside = (e, el) => {
          const r = el.getBoundingClientRect();
          return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        };
        let downOut = false;
        dialog.addEventListener('pointerdown', (e) => { downOut = outside(e, dialog); });
        dialog.addEventListener('pointerup', (e) => { if (downOut && outside(e, dialog)) dialog.close(); });
      }
    }
    updateCompareUI();
  }

  function rndId(n) {
    const cs = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const b = new Uint8Array(n);
    crypto.getRandomValues(b);
    let s = '';
    for (let i = 0; i < n; i += 1) s += cs[b[i] % cs.length];
    return s;
  }
  function getSid() {
    try {
      let s = sessionStorage.getItem('gk_sid_v1');
      if (!s || !/^[a-zA-Z0-9]{8,16}$/.test(s)) { s = rndId(12); sessionStorage.setItem('gk_sid_v1', s); }
      return s;
    } catch { return rndId(12); }
  }
  function cleanRefHost() {
    try {
      if (!document.referrer) return 'direct';
      const h = new URL(document.referrer).hostname.replace(/[^a-zA-Z0-9.-]/g, '').slice(0, 100).replace(/^[.-]+|[.-]+$/g, '');
      if (!h || h === location.hostname) return 'direct';
      return h;
    } catch { return 'direct'; }
  }
  const TZ_RAW = 'ID:Jakarta=WIB (Jawa/Sumatra),Pontianak=WIB (Kalimantan),Makassar=WITA,Jayapura=WIT|SG:Singapore|MY:Kuala_Lumpur,Kuching=Sarawak|TH:Bangkok|PH:Manila|VN:Ho_Chi_Minh|JP:Tokyo|KR:Seoul|HK:Hong_Kong|TW:Taipei|CN:Shanghai|IN:Kolkata=India|AE:Dubai|AU:Sydney,Melbourne,Perth,Brisbane|GB:London|DE:Berlin|FR:Paris|NL:Amsterdam|US:New_York=Eastern,Chicago=Central,Denver=Mountain,Los_Angeles=Pacific,Phoenix=Arizona|CA:Toronto,Vancouver';
  const cleanReg = (v) => String(v ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9 .,'()/_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const normGeo = (c, r) => ({ country: /^[A-Z]{2}$/.test(c || '') ? c : '', region: cleanReg(r) });
  const getTz = () => { try { return String(Intl.DateTimeFormat().resolvedOptions().timeZone || '').replace(/[^A-Za-z0-9_/+.-]/g, '').slice(0, 60); } catch { return ''; } };
  const getLang = () => { const l = String(navigator.language || '').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 16); return /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?$/.test(l) ? l : ''; };
  function geoFromTz(tz, lang) {
    const city = String(tz || '').split('/').pop();
    if (city) {
      for (const grp of TZ_RAW.split('|')) {
        const [cc, rest] = grp.split(':');
        for (const item of rest.split(',')) {
          const [k, v] = item.split('=');
          if (k === city) return { country: cc, region: v || k.replace(/_/g, ' ') };
        }
      }
    }
    const m = String(lang || '').match(/-([A-Za-z]{2})\b/);
    return { country: m ? m[1].toUpperCase() : '', region: '' };
  }
  function readGeoCache() {
    try {
      const g = JSON.parse(sessionStorage.getItem('gk_geo_v1') || 'null');
      return g && typeof g === 'object' ? normGeo(g.country, g.region) : null;
    } catch { return null; }
  }
  const pickFirst = (src, list, fb) => (list.find(([, re]) => re.test(src)) || [fb])[0];
  function detectDevice() {
    const w = window.innerWidth || 0;
    return w < 768 ? 'mobile' : w <= 1024 && (navigator.maxTouchPoints > 1 || /iPad|Tablet|PlayBook|Silk|Android(?!.*Mobile)/i.test(navigator.userAgent || '')) ? 'tablet' : 'desktop';
  }
  function detectOs() {
    const s = `${navigator.userAgentData?.platform || ''} ${navigator.userAgent || ''}`;
    return /iPhone|iPad|iPod/i.test(s) || (/Mac/i.test(s) && navigator.maxTouchPoints > 1) ? 'iOS'
      : pickFirst(s, [['Android', /Android/i], ['ChromeOS', /CrOS|Chrome OS/i], ['Windows', /Win/i], ['macOS', /Mac/i], ['Linux', /Linux|X11/i]], 'Other');
  }
  const detectBrowser = () => pickFirst(navigator.userAgent || '', [
    ['In-App', /Instagram|FBAN|FBAV|Line\/|musical_ly|Bytedance|TikTok|MicroMessenger|WhatsApp|;\s*wv\)/i],
    ['Samsung Internet', /SamsungBrowser/i], ['Edge', /Edg(?:A|iOS)?\//i], ['Opera', /OPR\/|Opera/i],
    ['Firefox', /Firefox\/|FxiOS\//i], ['Chrome', /Chrome\/|CriOS\//i], ['Safari', /Safari\//i],
  ], 'Other');
  const getScreen = () => { const s = `${Math.round(screen.width || 0)}x${Math.round(screen.height || 0)}`; return /^[0-9]{2,4}x[0-9]{2,4}$/.test(s) ? s : ''; };
  let geoPromise = null;
  function resolveGeo() {
    const hit = readGeoCache();
    if (hit) return Promise.resolve(hit);
    if (geoPromise) return geoPromise;
    const fb = geoFromTz(getTz(), getLang());
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const t = ctrl ? setTimeout(() => ctrl.abort(), 1400) : null;
    const save = (o) => { try { sessionStorage.setItem('gk_geo_v1', JSON.stringify(o)); } catch {} return o; };
    geoPromise = fetch('https://get.geojs.io/v1/ip/geo.json', ctrl ? { signal: ctrl.signal } : {})
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { const g = normGeo(String(d?.country_code || '').toUpperCase(), d?.region || d?.city); return save({ country: g.country || fb.country, region: g.region || fb.region }); })
      .catch(() => save(fb))
      .finally(() => t && clearTimeout(t));
    return geoPromise;
  }
  function sendTelemetry(type, extra = {}) {
    if (!PROD_HOSTS.has(location.hostname) || location.pathname.startsWith('/dashboard')) return;
    const cfg = getFsConfig();
    if (!cfg) return;
    const p = (location.pathname.replace(/[^a-zA-Z0-9/_-]/g, '').replace(/\/{2,}/g, '/') || '/').slice(0, 120);
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const docName = `projects/${cfg.projectId}/databases/${cfg.databaseId}/documents/telemetry_events/${rndId(20)}`;
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${encodeURIComponent(cfg.databaseId)}/documents:commit?key=${encodeURIComponent(cfg.apiKey)}`;
    const g0 = extra.geo || readGeoCache() || geoFromTz(getTz(), getLang());
    const geo = normGeo(g0?.country, g0?.region);
    const sv = (v) => ({ stringValue: String(v ?? '') });
    const body = JSON.stringify({
      writes: [{
        update: {
          name: docName,
          fields: {
            type: sv(type),
            path: sv(p),
            slug: sv(String(extra.slug || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 80)),
            subId: sv(String(extra.subId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80)),
            category: sv(String(extra.category || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40)),
            device: sv(detectDevice()),
            os: sv(detectOs()),
            browser: sv(detectBrowser()),
            country: sv(geo.country),
            region: sv(geo.region),
            tz: sv(getTz()),
            lang: sv(getLang()),
            screen: sv(getScreen()),
            referrerHost: sv(cleanRefHost()),
            day: sv(day),
            sessionHash: sv(getSid()),
          },
        },
        currentDocument: { exists: false },
        updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      }],
    });
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
  }
  function initTelemetry() {
    const dyn = document.getElementById('dynamic-article');
    if (!dyn) {
      const pvEl = document.querySelector('[data-page-slug]');
      const pKey = `gk_pv_${location.pathname}`;
      let seen = false;
      try { seen = sessionStorage.getItem(pKey) === '1'; if (!seen) sessionStorage.setItem(pKey, '1'); } catch {}
      if (!seen) {
        const slug = pvEl?.getAttribute('data-page-slug') || '';
        const category = pvEl?.getAttribute('data-page-category') || '';
        resolveGeo().then((geo) => sendTelemetry('page_view', { slug, category, geo }));
      }
    }
    document.addEventListener('click', (e) => {
      const a = e.target?.closest?.('[data-affiliate-link="true"]');
      if (!a) return;
      sendTelemetry('affiliate_click', {
        slug: a.getAttribute('data-slug') || '',
        subId: a.getAttribute('data-sub-id') || '',
        category: a.getAttribute('data-category') || '',
      });
    });
  }

  const affAttrs = (a) => `target="_blank" rel="sponsored nofollow noopener noreferrer" data-affiliate-link="true" data-slug="${esc(a.slug)}" data-sub-id="${esc(a.subId || '')}" data-category="${esc(a.category || '')}"`;

  function buildCardHtml(a) {
    const aff = resolveAffUrl(a.affiliateUrl, a.subId, a.category, a.slug);
    return `<article class="card" data-article-card data-slug="${esc(a.slug)}" data-category="${esc(a.category)}" data-name="${esc(a.productName)}" data-brand="${esc(a.brand || '')}" data-title="${esc(a.title)}" data-tldr="${esc(a.tldr || '')}" data-date="${esc(a.videoDate || '')}" data-price="${Number(a.priceIdr) || 0}" data-score="${Number(a.score) || 0}"><img src="${esc(imgPath(a.image))}" alt="${esc(a.imageAlt || a.productName)}" width="800" height="450" loading="lazy"><header><div class="badges"><span class="badge badge-score">${Number(a.score || 0).toFixed(1)}/10</span>${a.verdictBadge ? `<span class="badge badge-verdict">${esc(a.verdictBadge)}</span>` : ''}</div><h2><a class="card-link" href="/review/${esc(a.slug)}">${esc(a.title)}</a></h2></header><div class="card-content"><p class="card-tldr">${esc(a.tldr || '')}</p><div class="card-price-row"><span class="price-tag">${esc(a.priceLabel || rupiah(a.priceIdr))}</span><span>${esc(a.readTime || '2 mnt baca')} &middot; ${esc(formatDateId(a.videoDate))}</span></div></div><footer><a class="btn btn-primary btn-sm" href="${esc(aff)}" ${affAttrs(a)}>Cek Shopee</a><button type="button" class="btn btn-compare" data-compare-toggle="${esc(a.slug)}" aria-pressed="false" aria-label="Bandingkan ${esc(a.productName)}">Bandingkan</button></footer></article>`;
  }

  function renderDynamicArticle(a, target) {
    const aff = resolveAffUrl(a.affiliateUrl, a.subId, a.category, a.slug);
    const yt = safeUrl(a.youtubeUrl);
    const attrs = affAttrs(a);
    document.title = `${a.productName}: Review Ringkas, Harga & Plus-Minus — GadgetKu`;
    target.dataset.pageSlug = a.slug;
    target.dataset.pageCategory = a.category || '';
    target.innerHTML = `<header class="article-head"><div class="badges"><span class="badge">${esc(a.category)}</span><span class="badge badge-score">${Number(a.score || 0).toFixed(1)}/10</span>${a.verdictBadge ? `<span class="badge badge-verdict">${esc(a.verdictBadge)}</span>` : ''}</div><h1>${esc(a.title)}</h1><p class="article-meta">${esc(a.readTime || '2 mnt baca')} &middot; ${esc(formatDateId(a.videoDate))} &middot; Estimasi ${esc(a.priceLabel || rupiah(a.priceIdr))}</p></header><figure class="article-hero"><img src="${esc(imgPath(a.image))}" alt="${esc(a.imageAlt || a.productName)}" width="800" height="450" fetchpriority="high">${yt ? `<figcaption class="article-hero-caption">Thumbnail video referensi: <a href="${esc(yt)}" target="_blank" rel="noopener noreferrer">YouTube GadgetIn</a></figcaption>` : ''}</figure><section class="verdict-card"><div class="verdict-top"><span class="verdict-title">Ringkasnya: Worth It Nggak?</span><span class="price-tag">${rupiah(a.priceIdr)}</span></div><p class="verdict-tldr">${esc(a.tldr)}</p><div class="verdict-cta"><a class="btn btn-primary" href="${esc(aff)}" ${attrs}>Cek Harga di Shopee &rarr;</a><a class="btn btn-secondary btn-sm" href="/">Semua Review</a></div><p class="disclaimer-inline">Harga &amp; stok dapat berubah sewaktu-waktu di ${esc(a.sellerTier || 'Shopee Mall')}. Tautan mengandung afiliasi tanpa biaya tambahan.</p></section>${(a.highlights || []).length ? `<section class="block"><h2>Poin Inti Review</h2><ol class="highlight-list">${a.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ol></section>` : ''}<div class="two-col"><section class="panel panel-pros"><h2>Kelebihan</h2><ul>${(a.pros || []).map((p) => `<li>${esc(p)}</li>`).join('')}</ul></section><section class="panel panel-cons"><h2>Kekurangan</h2><ul>${(a.cons || []).map((c) => `<li>${esc(c)}</li>`).join('')}</ul></section></div><div class="two-col"><section class="panel panel-buy"><h3>Cocok Buat Kamu Jika</h3><p>${esc(a.buyIf || '—')}</p></section><section class="panel panel-skip"><h3>Mending Skip Jika</h3><p>${esc(a.skipIf || '—')}</p></section></div><section class="closing-cta"><div><strong>Tertarik dengan ${esc(a.productName)}?</strong><p style="font-size:0.84rem; color:var(--ink-2);">Cek ketersediaan garansi resmi dan promo voucher aktif hari ini.</p></div><a class="btn btn-primary" href="${esc(aff)}" ${attrs}>Buka di Shopee &rarr;</a></section>${yt ? `<aside class="source-box">Dirangkum dari referensi video publik: <a href="${esc(yt)}" target="_blank" rel="noopener noreferrer">&ldquo;${esc(a.youtubeTitle || a.productName)}&rdquo;</a>.</aside>` : ''}`;
    const bar = document.createElement('div');
    bar.className = 'mobile-buy-bar';
    bar.innerHTML = `<div class="mobile-buy-info"><span class="mobile-buy-name">${esc(a.productName)}</span><span class="mobile-buy-price">${esc(a.priceLabel || rupiah(a.priceIdr))}</span></div><a class="btn btn-primary btn-sm" href="${esc(aff)}" ${attrs}>Cek Shopee &rarr;</a>`;
    document.body.appendChild(bar);
    resolveGeo().then((geo) => sendTelemetry('page_view', { slug: a.slug, category: a.category || '', geo }));
  }

  function applySiteSettings(st) {
    if (!st) return;
    if (typeof st.shopeeAffiliateId === 'string') activeShopeeAffId = st.shopeeAffiliateId.trim();
    if (typeof st.defaultSubId === 'string' && st.defaultSubId.trim()) activeDefaultSubId = st.defaultSubId.trim();
    const noticeEl = document.querySelector('.notice-bar');
    if (noticeEl && st.noticeText) noticeEl.textContent = st.noticeText;
    const isHome = location.pathname === '/' || location.pathname === '/index.html';
    if (isHome && typeof st.siteTitle === 'string' && st.siteTitle.trim()) {
      const t = st.siteTitle.trim();
      const heroTitle = document.getElementById('hero-title') || document.querySelector('.hero h1');
      if (heroTitle) heroTitle.textContent = t;
      document.title = /gadgetku/i.test(t) ? t : `${t} | GadgetKu`;
    }
    const heroSub = document.querySelector('.hero-sub');
    if (heroSub && isHome && st.tagline) heroSub.textContent = st.tagline;
    const footerTag = document.querySelector('.footer-tagline');
    if (footerTag && typeof st.footerText === 'string') {
      footerTag.textContent = st.footerText;
      footerTag.hidden = !st.footerText;
    }
    const footerNote = document.querySelector('.footer-note');
    if (footerNote && st.disclosureText) footerNote.textContent = st.disclosureText;
    const bannerEl = document.getElementById('site-banner');
    if (bannerEl && st.bannerEnabled && st.bannerText) {
      const bUrl = safeUrl(st.bannerUrl);
      const wrappedBanner = bUrl ? resolveAffUrl(bUrl, `${activeDefaultSubId}-banner`, '', '') : '';
      bannerEl.innerHTML = wrappedBanner && wrappedBanner !== '#'
        ? `<a href="${esc(wrappedBanner)}" target="_blank" rel="sponsored nofollow noopener noreferrer">${esc(st.bannerText)}</a>`
        : esc(st.bannerText);
      bannerEl.hidden = false;
    }
  }

  async function hydrateFromFirestore() {
    const cfg = getFsConfig();
    if (!cfg) return;
    const dbId = encodeURIComponent(cfg.databaseId);
    const base = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${dbId}/documents`;
    const keyQ = `?key=${encodeURIComponent(cfg.apiKey)}`;
    const dynEl = document.getElementById('dynamic-article');

    const loadSettings = fetch(`${base}/site_settings/general${keyQ}`)
      .then((sr) => (sr.ok ? sr.json() : null))
      .then((sd) => (sd ? decodeFsDoc(sd) : null))
      .catch(() => null);

    // 1. Dynamic article fallback page (/review-view.html): load settings + article together
    if (dynEl) {
      const m = location.pathname.match(/^\/review\/([a-z0-9-]+)\/?$/i);
      if (!m) {
        dynEl.innerHTML = '<div class="prose" style="margin-inline:auto; text-align:center;"><h1>Artikel Tidak Ditemukan</h1><a class="btn btn-primary" href="/">Kembali ke Review</a></div>';
        return;
      }
      try {
        const [st, res] = await Promise.all([
          loadSettings,
          fetch(`${base}/articles/${encodeURIComponent(m[1].toLowerCase())}${keyQ}`),
        ]);
        applySiteSettings(st);
        if (!res.ok) throw new Error('not found');
        const docData = decodeFsDoc(await res.json());
        if (docData.status !== 'publish') throw new Error('draft');
        renderDynamicArticle(docData, dynEl);
      } catch {
        dynEl.innerHTML = '<div class="prose" style="margin-inline:auto; text-align:center;"><h1>Artikel Tidak Ditemukan</h1><p>Artikel ini belum dipublikasikan atau telah dihapus.</p><a class="btn btn-primary" href="/">Kembali ke Review</a></div>';
      }
      return;
    }

    // 2. Site settings (notice, tagline, disclosure, banner, shopeeAffiliateId, hiddenSlugs)
    let hiddenSet = new Set();
    const st = await loadSettings;
    if (st) {
      applySiteSettings(st);
      if (Array.isArray(st.hiddenSlugs)) hiddenSet = new Set(st.hiddenSlugs);
      applyAffiliateLinks();
    }

    const grid = document.getElementById('feed-grid');
    if (grid && hiddenSet.size) {
      grid.querySelectorAll('[data-article-card]').forEach((card) => {
        if (hiddenSet.has(card.dataset.slug)) card.dataset.hiddenByAdmin = '1';
      });
    }

    // 3. Published Firestore articles overlay (live updates & manual posts before rebuild)
    try {
      const ar = await fetch(`${base}:runQuery${keyQ}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'articles' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'status' },
                op: 'EQUAL',
                value: { stringValue: 'publish' },
              },
            },
            limit: 300,
          },
        }),
      });
      if (ar.ok) {
        const rows = await ar.json();
        const bySlug = new Map(articles.map((x) => [x.slug, x]));
        for (const row of rows) {
          if (!row?.document?.fields) continue;
          const item = decodeFsDoc(row.document);
          if (!item.slug || hiddenSet.has(item.slug)) continue;
          bySlug.set(item.slug, { ...(bySlug.get(item.slug) || {}), ...item });
          if (grid) {
            const existing = grid.querySelector(`[data-article-card][data-slug="${CSS.escape(item.slug)}"]`);
            const tmp = document.createElement('div');
            tmp.innerHTML = buildCardHtml(item);
            const cardEl = tmp.firstElementChild;
            if (existing) existing.replaceWith(cardEl);
            else grid.prepend(cardEl);
          }
          // Live update affiliate URL on static review page if edited in Dashboard
          const pageSlug = document.querySelector('[data-page-slug]')?.getAttribute('data-page-slug');
          if (pageSlug === item.slug && safeUrl(item.affiliateUrl)) {
            const nextAff = resolveAffUrl(item.affiliateUrl, item.subId, item.category, item.slug);
            document.querySelectorAll(`[data-affiliate-link="true"][data-slug="${CSS.escape(item.slug)}"]`).forEach((a) => {
              a.href = nextAff;
              if (item.subId) a.setAttribute('data-sub-id', item.subId);
            });
          }
        }
        articles = Array.from(bySlug.values());
        applyAffiliateLinks();
      }
    } catch {}

    if (applyFilterFn) applyFilterFn();
  }

  async function init() {
    initTelemetry();
    initFilters();
    try {
      const res = await fetch('/data/articles.json');
      if (res.ok) {
        const data = await res.json();
        articles = Array.isArray(data.articles) ? data.articles : [];
        const valid = new Set(articles.map((a) => a.slug));
        picked = picked.filter((s) => valid.has(s));
        savePicked();
      }
    } catch {}
    initCompare();
    hydrateFromFirestore().catch(() => {});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
