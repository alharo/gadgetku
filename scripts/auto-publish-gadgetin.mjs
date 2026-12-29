import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { GoogleGenAI } from '@google/genai';
import {
  extractYouTubeId,
  parseCsv,
  sanitizeSlug,
  validateProductCompliance,
  wrapShopeeAffiliateUrl,
} from './sync.mjs';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const CSV_PATH = path.join(DATA_DIR, 'articles.csv');
const QUEUE_PATH = path.join(DATA_DIR, 'channel-queue.json');
const IMG_DIR = path.join(ROOT_DIR, 'src', 'assets', 'images');
const FB_CFG_PATH = path.join(ROOT_DIR, 'firebase-applet-config.json');

const CHANNEL_ID = 'UC1dI4tO13ApuSX0QeX8pHng';
const CHANNEL_URL = 'https://www.youtube.com/@GadgetIn/videos';
const RSS_URL = `https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}`;
const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const HDRS = { 'User-Agent': UA, 'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8' };

const CSV_HEADERS = [
  'slug',
  'title',
  'product_name',
  'brand',
  'category',
  'price_idr',
  'price_label',
  'score',
  'verdict_badge',
  'seller_tier',
  'read_time',
  'video_date',
  'youtube_url',
  'youtube_title',
  'image',
  'image_alt',
  'affiliate_url',
  'sub_id',
  'tldr',
  'highlights',
  'pros',
  'cons',
  'buy_if',
  'skip_if',
  'specs_json',
  'featured',
  'status',
];

const FORBIDDEN_VIDEO_PATTERNS = [
  /\bkw\b/i,
  /\bsupercopy\b/i,
  /\breplika\b/i,
  /\bpalsu\b/i,
  /\brokok\b/i,
  /\bvape\b/i,
  /\bliquid\s+vape\b/i,
  /\bpod\b/i,
  /\btembakau\b/i,
  /\bsusu\s+formula\b/i,
  /\bsufor\b/i,
  /\bsenjata\b/i,
  /\bjudi\b/i,
  /\bslot\b/i,
  /\bjasa\b/i,
];

const NON_REVIEW_PATTERNS = [
  /^soal\s+/i,
  /\bklarifikasi\b/i,
  /\bmaaf\b/i,
  /\bterima\s+kasih\b/i,
  /\bgiveaway\b/i,
  /\bq\s*&\s*a\b/i,
  /\bvlog\b/i,
  /\bbehind\s+the\s+scenes\b/i,
  /\btour\s+(?:studio|kantor|rumah)\b/i,
  /\bsalaam\b/i,
  /\blive\s+stream\b/i,
  /\bpengumuman\b/i,
  /\bpodcast\b/i,
];

const REVIEW_SIGNAL_PATTERNS = [
  /\bunboxing\b/i,
  /\breview\b/i,
  /\bhands[- ]?on\b/i,
  /\btes\b/i,
  /\bvs\b/i,
  /\brekomendasi\b/i,
  /\biphone\b/i,
  /\bsamsung\b/i,
  /\bgalaxy\b/i,
  /\bxiaomi\b/i,
  /\bredmi\b/i,
  /\bpoco\b/i,
  /\boppo\b/i,
  /\bvivo\b/i,
  /\biqoo\b/i,
  /\brealme\b/i,
  /\binfinix\b/i,
  /\btecno\b/i,
  /\bitel\b/i,
  /\basus\b/i,
  /\brog\b/i,
  /\bhuawei\b/i,
  /\bhonor\b/i,
  /\bmacbook\b/i,
  /\bipad\b/i,
  /\blaptop\b/i,
  /\btablet\b/i,
  /\btws\b/i,
  /\bsmartwatch\b/i,
  /\bcharger\b/i,
  /\bpower\s*bank\b/i,
  /\bcamera|kamera\b/i,
  /\bmonitor\b/i,
  /\bmouse\b/i,
  /\bkeyboard\b/i,
  /\bheadphone\b/i,
  /\bplaystation|ps5|nintendo|switch\b/i,
  /\bhp\b/i,
  /\bandroid\b/i,
];

const KNOWN_BRANDS = [
  'Samsung',
  'Apple',
  'iPhone',
  'iPad',
  'MacBook',
  'Xiaomi',
  'Redmi',
  'POCO',
  'OPPO',
  'vivo',
  'iQOO',
  'realme',
  'Infinix',
  'TECNO',
  'itel',
  'ASUS',
  'ROG',
  'Lenovo',
  'Acer',
  'HP',
  'Huawei',
  'HONOR',
  'Google',
  'Pixel',
  'Nothing',
  'CMF',
  'Motorola',
  'Nokia',
  'Sony',
  'Nintendo',
  'Anker',
  'Baseus',
  'Ugreen',
  'Soundcore',
  'JBL',
  'Sennheiser',
  'Edifier',
  'Garmin',
  'Amazfit',
  'DJI',
  'Insta360',
  'Sharp',
  'Nubia',
  'ZTE',
  'Meizu',
  'OnePlus',
];

function decodeXml(str = '') {
  return String(str)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

function csvCell(val) {
  const s = String(val ?? '').replace(/\r?\n/g, ' ').trim();
  if (/[",]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function serializeCsv(headers, rows) {
  const lines = [headers.join(',')];
  for (const r of rows) {
    lines.push(headers.map((h) => csvCell(r[h])).join(','));
  }
  return `${lines.join('\n')}\n`;
}

function parseDurationSec(text = '') {
  const clean = String(text).trim().replace(/\./g, ':');
  if (!/^\d+(?::\d{2}){1,2}$/.test(clean)) return null;
  const parts = clean.split(':').map(Number);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

const MONTH_MAP = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

export function formatIsoDateWib(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function parseEnglishDateToIso(text = '') {
  const m = String(text || '').match(
    /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2}),\s+(\d{4})\b/i
  );
  if (!m) return '';
  const mm = MONTH_MAP[m[1].slice(0, 3).toLowerCase()];
  if (!mm) return '';
  const dd = String(Number(m[2])).padStart(2, '0');
  const yyyy = m[3];
  return `${yyyy}-${mm}-${dd}`;
}

export function parseRelativeDateWib(text = '', nowMs = Date.now()) {
  const t = String(text).toLowerCase();
  const num = Number((t.match(/(\d+)/) || [])[1] || 0);
  let deltaDays = 0;
  if (/(?:detik|dtk|\bsec\b|menit|mnt|\bmin\b|\bjam\b|\bhour|hari ini|today)/i.test(t)) deltaDays = 0;
  else if (/(?:hari|\bhr\b|\bday)/i.test(t)) deltaDays = num || 1;
  else if (/(?:minggu|mgg|\bweek)/i.test(t)) deltaDays = (num || 1) * 7;
  else if (/(?:bulan|bln|\bmonth)/i.test(t)) deltaDays = (num || 1) * 30;
  else if (/(?:tahun|thn|\byear)/i.test(t)) deltaDays = (num || 1) * 365;
  return formatIsoDateWib(new Date(nowMs - deltaDays * 86400000));
}

function extractLockupVideos(obj, out = [], seen = new Set()) {
  if (!obj || typeof obj !== 'object') return out;
  if (Array.isArray(obj)) {
    for (const item of obj) extractLockupVideos(item, out, seen);
    return out;
  }
  if (obj.lockupViewModel && typeof obj.lockupViewModel === 'object') {
    const lm = obj.lockupViewModel;
    const vid = lm.contentId || '';
    if (/^[A-Za-z0-9_-]{11}$/.test(vid) && !seen.has(vid)) {
      const meta = lm.metadata?.lockupMetadataViewModel || {};
      const title = meta.title?.content || '';
      const rows = meta.metadata?.contentMetadataViewModel?.metadataRows || [];
      let publishedText = '';
      for (const row of rows) {
        for (const p of row.metadataParts || []) {
          const txt = p?.text?.content || '';
          if (/lalu|ago|hari|\bhr\b|minggu|mgg|bulan|bln|tahun|thn|jam|menit|mnt/i.test(txt)) publishedText = txt;
        }
      }
      const overlays = lm.contentImage?.thumbnailViewModel?.overlays || [];
      let durationText = '';
      for (const ov of overlays) {
        for (const b of ov.thumbnailBottomOverlayViewModel?.badges || []) {
          const bt = b.thumbnailBadgeViewModel?.text || '';
          if (/^\d+[:.]\d{2}/.test(bt)) durationText = bt;
        }
      }
      if (title) {
        seen.add(vid);
        out.push({
          videoId: vid,
          title,
          publishedAt: parseRelativeDateWib(publishedText),
          publishedText,
          publishedExact: false,
          durationSec: parseDurationSec(durationText),
          description: '',
        });
      }
    }
  }
  if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
    const vr = obj.videoRenderer;
    const vid = vr.videoId || '';
    if (/^[A-Za-z0-9_-]{11}$/.test(vid) && !seen.has(vid)) {
      const title = (vr.title?.runs || []).map((r) => r.text || '').join('') || vr.title?.simpleText || '';
      const publishedText = vr.publishedTimeText?.simpleText || '';
      const durationText = vr.lengthText?.simpleText || '';
      if (title) {
        seen.add(vid);
        out.push({
          videoId: vid,
          title,
          publishedAt: parseRelativeDateWib(publishedText),
          publishedText,
          publishedExact: false,
          durationSec: parseDurationSec(durationText),
          description: '',
        });
      }
    }
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') extractLockupVideos(val, out, seen);
  }
  return out;
}

function findContinuationToken(obj) {
  if (!obj || typeof obj !== 'object') return null;
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const tok = findContinuationToken(item);
      if (tok) return tok;
    }
    return null;
  }
  if (obj.continuationCommand?.token && typeof obj.continuationCommand.token === 'string') {
    return obj.continuationCommand.token;
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      const tok = findContinuationToken(val);
      if (tok) return tok;
    }
  }
  return null;
}

function findInitialData(html) {
  const marker = 'var ytInitialData = ';
  const idx = html.indexOf(marker);
  if (idx === -1) return null;
  let start = html.indexOf('{', idx + marker.length);
  if (start === -1) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < html.length; i += 1) {
    const ch = html[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return JSON.parse(html.slice(start, i + 1));
    }
  }
  return null;
}

async function fetchRssVideos() {
  const res = await fetch(RSS_URL, { headers: HDRS });
  if (!res.ok) throw new Error(`RSS HTTP ${res.status}`);
  const xml = await res.text();
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];
  const videos = [];
  for (const entry of entries) {
    const videoId = (entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1]?.trim() || '';
    const title = decodeXml((entry.match(/<title>([\s\S]*?)<\/title>/) || [])[1]?.trim() || '');
    const published = (entry.match(/<published>([^<]+)<\/published>/) || [])[1]?.trim() || '';
    const wibDate = formatIsoDateWib(published);
    const description = decodeXml(
      (entry.match(/<media:description>([\s\S]*?)<\/media:description>/) || [])[1]?.trim() || ''
    );
    if (/^[A-Za-z0-9_-]{11}$/.test(videoId) && title) {
      videos.push({
        videoId,
        title,
        publishedAt: wibDate || parseRelativeDateWib(''),
        publishedText: '',
        publishedExact: Boolean(wibDate),
        durationSec: null,
        description: description.slice(0, 2000),
      });
    }
  }
  return videos;
}

async function fetchInnertubeApiKey() {
  const htmlRes = await fetch(CHANNEL_URL, { headers: HDRS });
  if (!htmlRes.ok) throw new Error(`Channel page HTTP ${htmlRes.status}`);
  const html = await htmlRes.text();
  const apiKey = (html.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1] || '';
  if (!apiKey) throw new Error('INNERTUBE_API_KEY tidak ditemukan di halaman channel');
  return apiKey;
}

async function fetchExactVideoMeta(videoId, apiKey) {
  const url = `https://www.youtube.com/youtubei/v1/next?key=${encodeURIComponent(apiKey)}`;
  const body = JSON.stringify({
    context: {
      client: {
        clientName: 'WEB',
        clientVersion: '2.20261201.00.00',
        hl: 'en',
        gl: 'ID',
        timeZone: 'Asia/Jakarta',
        utcOffsetMinutes: 420,
      },
    },
    videoId,
  });

  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          'Accept-Language': 'en-US,en;q=0.9',
          'Content-Type': 'application/json',
        },
        body,
      });
      if (!res.ok) throw new Error(`InnerTube /next HTTP ${res.status}`);
      const json = await res.json();

      let panelDateText = '';
      let description = '';
      for (const p of json?.engagementPanels || []) {
        const items =
          p?.engagementPanelSectionListRenderer?.content?.structuredDescriptionContentRenderer?.items || [];
        for (const item of items) {
          if (item?.videoDescriptionHeaderRenderer?.publishDate?.simpleText && !panelDateText) {
            panelDateText = item.videoDescriptionHeaderRenderer.publishDate.simpleText;
          }
          const descBody = item?.expandableVideoDescriptionBodyRenderer?.attributedDescriptionBodyText?.content;
          if (descBody && !description) description = String(descBody).slice(0, 2000);
        }
      }

      let primaryDateText = '';
      const contents = json?.contents?.twoColumnWatchNextResults?.results?.results?.contents || [];
      for (const c of contents) {
        if (c?.videoPrimaryInfoRenderer?.dateText?.simpleText && !primaryDateText) {
          primaryDateText = c.videoPrimaryInfoRenderer.dateText.simpleText;
        }
        const secDesc = c?.videoSecondaryInfoRenderer?.attributedDescription?.content;
        if (secDesc && !description) description = String(secDesc).slice(0, 2000);
      }

      const rawDateText = panelDateText || primaryDateText;
      const exactIso = parseEnglishDateToIso(panelDateText) || parseEnglishDateToIso(primaryDateText);
      const publishedAt = exactIso || (rawDateText ? parseRelativeDateWib(rawDateText) : '');
      return {
        publishedAt,
        publishedExact: Boolean(exactIso),
        rawDateText,
        description,
      };
    } catch (err) {
      lastErr = err;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw lastErr || new Error(`Gagal mengambil tanggal video ${videoId}`);
}

async function fetchAllChannelVideos(maxPages = 45) {
  const htmlRes = await fetch(CHANNEL_URL, { headers: HDRS });
  if (!htmlRes.ok) throw new Error(`Channel page HTTP ${htmlRes.status}`);
  const html = await htmlRes.text();
  const apiKey = (html.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1] || '';
  const initialData = findInitialData(html);
  if (!initialData) throw new Error('ytInitialData tidak ditemukan di halaman channel');

  const seen = new Set();
  const videos = [];
  extractLockupVideos(initialData, videos, seen);
  let token = findContinuationToken(initialData);
  let page = 1;
  let backfillComplete = !token;

  while (token && apiKey && page < maxPages) {
    page += 1;
    const payload = {
      context: {
        client: {
          clientName: 'WEB',
          clientVersion: '2.20261201.00.00',
          hl: 'id',
          gl: 'ID',
        },
      },
      continuation: token,
    };
    const res = await fetch(`https://www.youtube.com/youtubei/v1/browse?key=${apiKey}`, {
      method: 'POST',
      headers: { ...HDRS, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      console.warn(`[auto] Paginasi berhenti di halaman ${page} (HTTP ${res.status})`);
      break;
    }
    const json = await res.json();
    const before = videos.length;
    extractLockupVideos(json, videos, seen);
    const nextToken = findContinuationToken(json);
    if (!nextToken || nextToken === token || videos.length === before) {
      backfillComplete = !nextToken || videos.length === before;
      token = null;
      break;
    }
    token = nextToken;
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!token) backfillComplete = true;
  return { videos, backfillComplete, pagesFetched: page, apiKey };
}

export function classifyVideoEligibility(video, { skipNonReview = true } = {}) {
  const title = String(video.title || '');
  const hay = `${title} ${video.description || ''}`;
  for (const rx of FORBIDDEN_VIDEO_PATTERNS) {
    if (rx.test(title)) {
      return { eligible: false, reason: `forbidden:${rx.source}` };
    }
  }
  if (video.durationSec !== null && video.durationSec !== undefined && video.durationSec > 0 && video.durationSec < 120) {
    if (skipNonReview) return { eligible: false, reason: `short_video:${video.durationSec}s` };
  }
  if (skipNonReview) {
    const looksNonReview = NON_REVIEW_PATTERNS.some((rx) => rx.test(title));
    const hasReviewSignal = REVIEW_SIGNAL_PATTERNS.some((rx) => rx.test(hay));
    if (looksNonReview && !/\bunboxing|review|tes\s+kamera|vs\b/i.test(title)) {
      return { eligible: false, reason: 'non_review_title' };
    }
    if (!hasReviewSignal) {
      return { eligible: false, reason: 'no_gadget_review_signal' };
    }
  }
  return { eligible: true, reason: 'ok' };
}

async function fetchRemoteSiteSettings() {
  try {
    const cfg = JSON.parse(await fs.readFile(FB_CFG_PATH, 'utf8'));
    const dbId = encodeURIComponent(cfg.firestoreDatabaseId || '(default)');
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${dbId}/documents/site_settings/general?key=${encodeURIComponent(cfg.apiKey)}`;
    const res = await fetch(url);
    if (!res.ok) {
      return {
        autoPublishEnabled: true,
        autoSkipNonReview: true,
        defaultSubId: 'webapp_gadgetku',
        shopeeAffiliateId: '',
        autoBatchSize: DEFAULT_BATCH_SIZE,
      };
    }
    const doc = await res.json();
    const f = doc.fields || {};
    const rawBatch = Number.parseInt(String(f.autoBatchSize?.integerValue ?? ''), 10);
    const autoBatchSize = Number.isFinite(rawBatch) && rawBatch >= 1 ? Math.min(MAX_BATCH_SIZE, rawBatch) : DEFAULT_BATCH_SIZE;
    return {
      autoPublishEnabled: f.autoPublishEnabled?.booleanValue !== false,
      autoSkipNonReview: f.autoSkipNonReview?.booleanValue !== false,
      defaultSubId: f.defaultSubId?.stringValue || 'webapp_gadgetku',
      shopeeAffiliateId: f.shopeeAffiliateId?.stringValue || '',
      autoBatchSize,
    };
  } catch {
    return {
      autoPublishEnabled: true,
      autoSkipNonReview: true,
      defaultSubId: 'webapp_gadgetku',
      shopeeAffiliateId: '',
      autoBatchSize: DEFAULT_BATCH_SIZE,
    };
  }
}

async function fetchPublishedFirestoreVideoIds() {
  const ids = new Set();
  try {
    const cfg = JSON.parse(await fs.readFile(FB_CFG_PATH, 'utf8'));
    const dbId = encodeURIComponent(cfg.firestoreDatabaseId || '(default)');
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${dbId}/documents:runQuery?key=${encodeURIComponent(cfg.apiKey)}`;
    const res = await fetch(url, {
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
          limit: 500,
        },
      }),
    });
    if (!res.ok) return ids;
    const rows = await res.json();
    for (const row of rows) {
      const ytUrl = row?.document?.fields?.youtubeUrl?.stringValue || '';
      const ytId = extractYouTubeId(ytUrl);
      if (ytId) ids.add(ytId);
    }
  } catch {}
  return ids;
}

async function loadQueue() {
  try {
    return JSON.parse(await fs.readFile(QUEUE_PATH, 'utf8'));
  } catch {
    return {
      channelId: CHANNEL_ID,
      channelHandle: '@GadgetIn',
      backfillComplete: false,
      lastCatalogSyncAt: '',
      lastRunAt: '',
      lastResult: 'initialized',
      processedIds: [],
      skipped: [],
      videos: [],
    };
  }
}

async function downloadThumbnailWebp(videoId, slug) {
  await fs.mkdir(IMG_DIR, { recursive: true });
  const candidates = [
    `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
    `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  ];
  let rawBuf = null;
  for (const url of candidates) {
    try {
      const res = await fetch(url, { headers: HDRS });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 4000) continue;
      const meta = await sharp(buf).metadata();
      if ((meta.width || 0) >= 320) {
        rawBuf = buf;
        break;
      }
    } catch {}
  }
  if (!rawBuf) throw new Error(`Gagal mengunduh thumbnail untuk video ${videoId}`);

  const outFile = `${slug}.webp`;
  const outPath = path.join(IMG_DIR, outFile);
  let quality = 80;
  let webpBuf = await sharp(rawBuf)
    .resize(800, 450, { fit: 'cover', position: 'center' })
    .webp({ quality })
    .toBuffer();
  while (webpBuf.length > 88 * 1024 && quality > 45) {
    quality -= 8;
    webpBuf = await sharp(rawBuf)
      .resize(800, 450, { fit: 'cover', position: 'center' })
      .webp({ quality })
      .toBuffer();
  }
  await fs.writeFile(outPath, webpBuf);
  return { filename: outFile, bytes: webpBuf.length };
}

function guessBrand(title) {
  for (const b of KNOWN_BRANDS) {
    if (b === 'HP' && !/\bHP\s+(?:Laptop|Pavilion|Victus|Omen|Envy|EliteBook|ProBook|Spectre|OmniBook)\b/i.test(title)) continue;
    const rx = new RegExp(`\\b${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (rx.test(title)) {
      if (/^iphone$/i.test(b) || /^ipad$/i.test(b) || /^macbook$/i.test(b)) return 'Apple';
      if (/^pixel$/i.test(b)) return 'Google';
      if (/^rog$/i.test(b)) return 'ASUS';
      if (/^soundcore$/i.test(b)) return 'Anker';
      return b;
    }
  }
  return 'Gadget';
}

function guessPriceIdr(text) {
  const clean = String(text || '');
  const jt = clean.match(/rp\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:jt|juta)/i) || clean.match(/(\d{1,2}(?:[.,]\d{1,2})?)\s*jutaan/i);
  if (jt) {
    const n = Number(jt[1].replace(',', '.'));
    if (Number.isFinite(n) && n >= 0.3 && n <= 200) return Math.round(n * 1_000_000);
  }
  const rb = clean.match(/rp\s*(\d{2,3})\s*(?:rb|ribu)/i);
  if (rb) {
    const n = Number(rb[1]);
    if (Number.isFinite(n) && n >= 20 && n <= 999) return n * 1000;
  }
  return 3999000;
}

function formatPriceLabel(priceIdr) {
  if (!priceIdr) return 'Cek Harga';
  if (priceIdr >= 1_000_000) {
    const jt = priceIdr / 1_000_000;
    const str = Number.isInteger(jt) ? String(jt) : jt.toFixed(1).replace('.', ',').replace(/,0$/, '');
    return `~Rp ${str} jt`;
  }
  return `~Rp ${Math.round(priceIdr / 1000)} rb`;
}

function guessCategory(title, priceIdr) {
  if (/\btws|earbud|headphone|speaker|laptop|macbook|notebook|ipad|tablet|smartwatch|watch|charger|power\s*bank|mouse|keyboard|monitor|kamera|drone|console|ps5|switch\b/i.test(title)) {
    return 'aksesoris';
  }
  if (/\bfold|flip|lipat|robot|duo|tri[- ]?fold|unik\b/i.test(title)) {
    return 'lipat-unik';
  }
  if (priceIdr > 0 && priceIdr <= 2_900_000) return 'budget';
  if (priceIdr >= 8_000_000) return 'flagship';
  return 'midrange';
}

function cleanProductName(title) {
  let s = String(title || '')
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '')
    .replace(/\s*[-–|—]\s*unboxing.*$/i, '')
    .replace(/^unboxing\s+(?:&\s*review\s+|singkat\s+)?/i, '')
    .replace(/^review\s+(?:singkat\s+|lengkap\s+)?/i, '')
    .replace(/\s*indonesia!*\s*$/i, '')
    .replace(/^[+\-–—|:,./\s]+/, '')
    .replace(/[!?.]+$/g, '').replace(/[!?.]{2,}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const dashSplit = s.split(/\s+[-–|—]\s+/);
  if (dashSplit.length > 1) {
    const candidate = dashSplit[dashSplit.length - 1].trim();
    if (candidate.length >= 4 && candidate.length <= 60) s = candidate;
    else s = dashSplit[0].trim();
  }
  s = s.replace(/^[+\-–—|:,./\s]+/, '').replace(/\s+/g, ' ').trim();
  return s.slice(0, 65).trim() || 'Gadget Pilihan';
}

const DEFAULT_BATCH_SIZE = 10;
const MAX_BATCH_SIZE = 25;

function parseBatchSize(argv, remoteBatchSize = DEFAULT_BATCH_SIZE) {
  let raw = '';
  for (const arg of argv) {
    if (arg.startsWith('--count=')) raw = arg.slice('--count='.length).trim();
    else if (arg.startsWith('--limit=')) raw = arg.slice('--limit='.length).trim();
  }
  if (!raw && process.env.AUTO_PUBLISH_COUNT) {
    raw = String(process.env.AUTO_PUBLISH_COUNT).trim();
  }
  if (!raw && Number.isFinite(remoteBatchSize) && remoteBatchSize >= 1) {
    return Math.min(MAX_BATCH_SIZE, Math.max(1, Math.round(remoteBatchSize)));
  }
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_BATCH_SIZE;
  return Math.min(MAX_BATCH_SIZE, Math.max(1, n));
}

function ensureUniqueSlug(baseName, videoId, existingSlugs) {
  let slug = sanitizeSlug(baseName);
  if (!slug || slug.length < 2) slug = sanitizeSlug(`gadget-${videoId.toLowerCase()}`);
  if (!existingSlugs.has(slug)) return slug;
  const withShortId = sanitizeSlug(`${slug}-${videoId.slice(0, 4).toLowerCase()}`);
  if (!existingSlugs.has(withShortId)) return withShortId;
  return sanitizeSlug(`${slug}-${videoId.toLowerCase()}`);
}

function sanitizeUniqueProductName(rawName, videoId, publishedAt, existingProductNames) {
  const base = String(rawName ?? '')
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '')
    .replace(/"/g, '')
    .replace(/^[+\-–—|:,./\s]+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 65)
    .trim() || 'Gadget Pilihan';
  if (!existingProductNames.has(base.toLowerCase())) return base;
  const dateSuffix = String(publishedAt || '').slice(0, 7) || videoId.slice(0, 4);
  const candidate = `${base.slice(0, 52).trim()} (${dateSuffix})`;
  if (!existingProductNames.has(candidate.toLowerCase())) return candidate;
  return `${base.slice(0, 52).trim()} (${videoId.slice(0, 4)})`;
}

function ensureTldr(rawTldr, productName) {
  const clean = String(rawTldr ?? '').replace(/\s+/g, ' ').trim().slice(0, 380);
  if (clean.length >= 30) return clean;
  return `Ringkasan cepat ${productName} berdasarkan video publik GadgetIn: cek poin utama, kelebihan, dan link toko resmi sebelum membeli.`.slice(0, 380);
}

function buildDeterministicArticle(video, existingSlugs, existingProductNames, defaultSubId, shopeeAffiliateId = '') {
  const ytTitle = video.title.trim();
  const productName = sanitizeUniqueProductName(cleanProductName(ytTitle), video.videoId, video.publishedAt, existingProductNames);
  const brand = guessBrand(`${ytTitle} ${video.description || ''}`);
  const priceIdr = guessPriceIdr(`${ytTitle} ${video.description || ''}`);
  const category = guessCategory(ytTitle, priceIdr);
  const slug = ensureUniqueSlug(productName, video.videoId, existingSlugs);

  const shortDesc = (video.description || '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 20 && !/https?:\/\//i.test(l) && !/^#/.test(l))
    .slice(0, 2)
    .join(' ')
    .slice(0, 260);

  const subId = `${defaultSubId}_${category.replace(/-/g, '')}_${slug.replace(/-/g, '').slice(0, 12)}`;
  const kw = encodeURIComponent(`${productName} official`);
  const baseShopeeUrl = `https://shopee.co.id/search?keyword=${kw}`;
  const catLabel =
    category === 'flagship'
      ? 'Flagship & Performa'
      : category === 'lipat-unik'
        ? 'Lipat & Unik'
        : category === 'budget'
          ? '2 Jutaan'
          : category === 'aksesoris'
            ? 'Aksesoris & Lainnya'
            : 'Midrange';

  return {
    slug,
    title: `${productName}: Ringkasan Review, Harga & Plus-Minus`,
    product_name: productName,
    brand,
    category,
    price_idr: String(priceIdr),
    price_label: formatPriceLabel(priceIdr),
    score: '8.4',
    verdict_badge: 'Review Terbaru',
    seller_tier: 'Shopee Mall',
    read_time: '2 mnt baca',
    video_date: video.publishedAt || parseRelativeDateWib(''),
    youtube_url: `https://www.youtube.com/watch?v=${video.videoId}`,
    youtube_title: ytTitle,
    image: `${slug}.webp`,
    image_alt: `Thumbnail video YouTube GadgetIn: ${productName}`,
    affiliate_url: wrapShopeeAffiliateUrl(baseShopeeUrl, shopeeAffiliateId, subId, { defaultSubId, category, slug }),
    sub_id: subId,
    tldr: ensureTldr(shortDesc, productName),
    highlights: [
      `Pembahasan utama mengacu pada video publik GadgetIn berjudul "${ytTitle}"`,
      `Masuk segmen ${catLabel} dengan estimasi harga ${formatPriceLabel(priceIdr)}`,
      'Perhatikan promo voucher toko resmi untuk mendapatkan harga terbaik',
      'Bandingkan varian memori dan garansi resmi sebelum checkout',
      'Cek ulasan pembeli terbaru di tautan resmi Shopee',
    ].join('|'),
    pros: [
      `Menarik di kelas ${catLabel}`,
      'Banyak dibahas dalam video ulasan GadgetIn',
      'Opsi produk resmi tersedia di Shopee Mall / Star+',
    ].join('|'),
    cons: [
      'Harga dan stok dapat berubah cepat mengikuti promo',
      'Tonton video lengkap referensi untuk detail pengujian lapangan',
    ].join('|'),
    buy_if: `Kamu sedang mencari ${productName} atau pembanding sekelas ${catLabel}`,
    skip_if: 'Kamu sudah memakai unit serupa atau menunggu penyesuaian harga promo',
    specs_json: JSON.stringify({
      Brand: brand,
      Kategori: catLabel,
      Estimasi: formatPriceLabel(priceIdr),
      Sumber: 'Ringkasan Video GadgetIn',
    }),
    featured: 'false',
    status: 'publish',
  };
}

async function generateArticleWithGemini(video, existingSlugs, existingProductNames, defaultSubId, shopeeAffiliateId = '') {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const ai = new GoogleGenAI({ apiKey });
  const schema = {
    type: 'object',
    properties: {
      title: { type: 'string' },
      product_name: { type: 'string' },
      brand: { type: 'string' },
      category: { type: 'string', enum: ['flagship', 'lipat-unik', 'midrange', 'budget', 'aksesoris'] },
      price_idr: { type: 'integer' },
      score: { type: 'number' },
      verdict_badge: { type: 'string' },
      tldr: { type: 'string' },
      highlights: { type: 'array', items: { type: 'string' } },
      pros: { type: 'array', items: { type: 'string' } },
      cons: { type: 'array', items: { type: 'string' } },
      buy_if: { type: 'string' },
      skip_if: { type: 'string' },
      specs: {
        type: 'object',
        additionalProperties: { type: 'string' },
      },
    },
    required: [
      'title',
      'product_name',
      'brand',
      'category',
      'price_idr',
      'score',
      'verdict_badge',
      'tldr',
      'highlights',
      'pros',
      'cons',
      'buy_if',
      'skip_if',
      'specs',
    ],
  };

  const prompt = [
    'Tulis ringkasan artikel review gadget berbahasa Indonesia yang padat, objektif, orisinal, dan ramah pembaca HP berdasarkan metadata video publik YouTube GadgetIn berikut.',
    'Aturan ketat: JANGAN menyalin link afiliasi siapa pun, JANGAN menyebut tahun secara kaku (evergreen), JANGAN mengarang fakta spesifik yang tidak masuk akal.',
    'Aturan SEO & AI Search:',
    '- product_name: nama produk bersih yang mudah dicari di Google, TANPA emoji, TANPA tanda baca aneh, dan TANPA huruf kapital berlebihan (ALL CAPS clickbait).',
    '- title: 50-65 karakter, natural dan informatif, memuat nama produk serta nilai jual utama (tanpa clickbait berlebihan).',
    '- tldr: 120-160 karakter, jawaban langsung (direct answer) apakah gadget ini worth it, estimasi harga, dan siapa target pembeli yang cocok.',
    `Judul video: ${video.title}`,
    `Tanggal: ${video.publishedAt}`,
    `Deskripsi: ${(video.description || '(tidak ada deskripsi)').slice(0, 1400)}`,
    'Format: highlights (5 poin), pros (3 poin), cons (2-3 poin), score (7.0-9.5), price_idr (estimasi realistis Rupiah bulat), verdict_badge (maks 3 kata tanpa tahun).',
  ].join('\n');

  const res = await ai.interactions.create({
    model: 'gemini-helium',
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema,
    },
  });

  const rawText = res?.output_text || '';
  const data = JSON.parse(rawText);
  const productName = sanitizeUniqueProductName(data.product_name || cleanProductName(video.title), video.videoId, video.publishedAt, existingProductNames);
  const slug = ensureUniqueSlug(productName, video.videoId, existingSlugs);
  const priceIdr = Math.max(50000, Math.min(200000000, Math.round(Number(data.price_idr) || guessPriceIdr(video.title))));
  const category = ['flagship', 'lipat-unik', 'midrange', 'budget', 'aksesoris'].includes(data.category)
    ? data.category
    : guessCategory(video.title, priceIdr);
  const score = Math.min(9.8, Math.max(6.0, Number(data.score) || 8.4)).toFixed(1);
  const subId = `${defaultSubId}_${category.replace(/-/g, '')}_${slug.replace(/-/g, '').slice(0, 12)}`;
  const baseShopeeUrl = `https://shopee.co.id/search?keyword=${encodeURIComponent(`${productName} official`)}`;

  return {
    slug,
    title: String(data.title || `${productName}: Ringkasan Review & Harga`).slice(0, 140),
    product_name: productName,
    brand: String(data.brand || guessBrand(video.title)).slice(0, 40),
    category,
    price_idr: String(priceIdr),
    price_label: formatPriceLabel(priceIdr),
    score,
    verdict_badge: String(data.verdict_badge || 'Review Terbaru').replace(/\b20\d{2}\b/g, '').trim().slice(0, 30),
    seller_tier: 'Shopee Mall',
    read_time: '2 mnt baca',
    video_date: video.publishedAt || parseRelativeDateWib(''),
    youtube_url: `https://www.youtube.com/watch?v=${video.videoId}`,
    youtube_title: video.title.trim(),
    image: `${slug}.webp`,
    image_alt: `Thumbnail video YouTube GadgetIn: ${productName}`,
    affiliate_url: wrapShopeeAffiliateUrl(baseShopeeUrl, shopeeAffiliateId, subId, { defaultSubId, category, slug }),
    sub_id: subId,
    tldr: ensureTldr(data.tldr, productName),
    highlights: (Array.isArray(data.highlights) ? data.highlights : []).slice(0, 5).map((x) => String(x).replace(/\|/g, '/').trim()).filter(Boolean).join('|'),
    pros: (Array.isArray(data.pros) ? data.pros : []).slice(0, 4).map((x) => String(x).replace(/\|/g, '/').trim()).filter(Boolean).join('|'),
    cons: (Array.isArray(data.cons) ? data.cons : []).slice(0, 4).map((x) => String(x).replace(/\|/g, '/').trim()).filter(Boolean).join('|'),
    buy_if: String(data.buy_if || '').slice(0, 220),
    skip_if: String(data.skip_if || '').slice(0, 220),
    specs_json: JSON.stringify(data.specs && typeof data.specs === 'object' ? data.specs : { Brand: guessBrand(video.title) }),
    featured: 'false',
    status: 'publish',
  };
}

function mergeVideos(existing, incoming, prepend = false) {
  const byId = new Map(existing.map((v) => [v.videoId, v]));
  const added = [];
  for (const v of incoming) {
    if (!v?.videoId) continue;
    const prev = byId.get(v.videoId);
    if (prev) {
      if (!prev.description && v.description) prev.description = v.description;
      if (v.publishedExact && v.publishedAt) {
        prev.publishedAt = v.publishedAt;
        prev.publishedExact = true;
        prev.publishedText = '';
      } else if (!prev.publishedExact) {
        if (v.publishedText) {
          prev.publishedText = v.publishedText;
          prev.publishedAt = parseRelativeDateWib(v.publishedText);
        } else if (v.publishedAt && !prev.publishedAt) {
          prev.publishedAt = v.publishedAt;
        }
      }
      if (!prev.durationSec && v.durationSec) prev.durationSec = v.durationSec;
    } else {
      byId.set(v.videoId, v);
      added.push(v);
    }
  }
  return prepend ? [...added, ...existing] : [...existing, ...added];
}

function sortRowsByVideoDateDesc(rows) {
  return [...rows].sort((a, b) => String(b.video_date || '').localeCompare(String(a.video_date || '')));
}

async function runSyncDates(csvRows, queue) {
  const rssMap = new Map();
  try {
    const rssVideos = await fetchRssVideos();
    queue.videos = mergeVideos(queue.videos || [], rssVideos, true);
    for (const v of rssVideos) {
      if (v.publishedExact && v.publishedAt) rssMap.set(v.videoId, v);
    }
    console.log(`[sync-dates] RSS feed diperiksa: ${rssVideos.length} video terbaru.`);
  } catch (err) {
    console.warn(`[sync-dates] Gagal fetch RSS: ${err.message}`);
  }

  let cachedApiKey = '';
  const getApiKey = async () => {
    if (!cachedApiKey) cachedApiKey = await fetchInnertubeApiKey();
    return cachedApiKey;
  };

  const queueById = new Map((queue.videos || []).map((v) => [v.videoId, v]));
  let checked = 0;
  let updated = 0;
  let unchanged = 0;
  let failed = 0;

  for (const row of csvRows) {
    const vid = extractYouTubeId(row.youtube_url);
    if (!vid) {
      console.warn(`[sync-dates] SKIP ${row.slug}: tidak ada URL YouTube valid.`);
      continue;
    }
    checked += 1;
    const oldDate = String(row.video_date || '').trim();

    let exactDate = '';
    let source = '';
    let desc = '';

    const rssHit = rssMap.get(vid);
    if (rssHit) {
      exactDate = rssHit.publishedAt;
      source = 'rss';
      desc = rssHit.description || '';
    } else {
      try {
        const apiKey = await getApiKey();
        const meta = await fetchExactVideoMeta(vid, apiKey);
        if (meta.publishedExact && meta.publishedAt) {
          exactDate = meta.publishedAt;
          source = 'innertube';
          desc = meta.description || '';
        } else {
          console.warn(`[sync-dates] WARN ${row.slug} (${vid}): tanggal eksak tidak ditemukan (raw="${meta.rawDateText}")`);
          failed += 1;
        }
        await new Promise((r) => setTimeout(r, 150));
      } catch (err) {
        console.warn(`[sync-dates] ERROR ${row.slug} (${vid}): ${err.message}`);
        failed += 1;
      }
    }

    if (!exactDate) continue;

    if (oldDate !== exactDate) {
      row.video_date = exactDate;
      updated += 1;
      console.log(`[sync-dates] UPDATE ${row.slug} (${vid}, ${source}): ${oldDate || '(kosong)'} -> ${exactDate}`);
    } else {
      unchanged += 1;
      console.log(`[sync-dates] OK ${row.slug} (${vid}, ${source}): ${exactDate}`);
    }

    const qEntry = queueById.get(vid);
    if (qEntry) {
      qEntry.publishedAt = exactDate;
      qEntry.publishedExact = true;
      qEntry.publishedText = '';
      if (!qEntry.description && desc) qEntry.description = desc;
    }
  }

  const baseMs = Date.parse(queue.lastCatalogSyncAt) || Date.now();
  let queueRecomputed = 0;
  for (const v of queue.videos || []) {
    if (!v.publishedExact && v.publishedText) {
      const nextDate = parseRelativeDateWib(v.publishedText, baseMs);
      if (nextDate && nextDate !== v.publishedAt) {
        v.publishedAt = nextDate;
        queueRecomputed += 1;
      }
    }
  }

  const sortedRows = sortRowsByVideoDateDesc(csvRows);
  await fs.writeFile(CSV_PATH, serializeCsv(CSV_HEADERS, sortedRows), 'utf8');
  await fs.writeFile(QUEUE_PATH, `${JSON.stringify(queue, null, 2)}\n`, 'utf8');
  console.log(
    `[sync-dates] Selesai: checked=${checked}, updated=${updated}, unchanged=${unchanged}, failed=${failed}, queueRecomputed=${queueRecomputed}.`
  );
  if (failed > 0) {
    process.exitCode = 1;
  }
}

async function main() {
  const rawArgs = process.argv.slice(2);
  const args = new Set(rawArgs);
  const initOnly = args.has('--init-queue');
  const syncDatesOnly = args.has('--sync-dates');
  const dryRun = args.has('--dry-run');
  const forceRun = args.has('--force') || process.env.GITHUB_EVENT_NAME === 'workflow_dispatch';

  const csvRaw = await fs.readFile(CSV_PATH, 'utf8');
  const csvRows = parseCsv(csvRaw);
  const queue = await loadQueue();

  if (syncDatesOnly) {
    await runSyncDates(csvRows, queue);
    return;
  }

  const settings = await fetchRemoteSiteSettings();
  if (!initOnly && !dryRun && !settings.autoPublishEnabled) {
    if (!forceRun) {
      console.log('[auto] Auto-poster sedang dijeda (autoPublishEnabled=false). Keluar.');
      return;
    }
    console.log('[auto] Eksekusi manual — tetap berjalan meski jadwal otomatis sedang dijeda.');
  }
  const batchSize = parseBatchSize(rawArgs, settings.autoBatchSize);

  const existingSlugs = new Set(csvRows.map((r) => sanitizeSlug(r.slug)));
  const existingProductNames = new Set(
    csvRows.map((r) => String(r.product_name || '').trim().toLowerCase()).filter(Boolean)
  );
  const existingVideoIds = new Set(
    csvRows.map((r) => extractYouTubeId(r.youtube_url)).filter(Boolean)
  );
  const remoteVideoIds = await fetchPublishedFirestoreVideoIds();
  const processedSet = new Set([...(queue.processedIds || []), ...existingVideoIds, ...remoteVideoIds]);
  const skippedMap = new Map((queue.skipped || []).map((s) => [s.videoId, s]));

  // 1. Always check RSS feed first for brand-new uploads
  try {
    const rssVideos = await fetchRssVideos();
    queue.videos = mergeVideos(queue.videos || [], rssVideos, true);
    console.log(`[auto] RSS feed diperiksa: ${rssVideos.length} video terbaru.`);
  } catch (err) {
    console.warn(`[auto] Gagal fetch RSS: ${err.message}`);
  }

  let cachedApiKey = '';
  const getApiKey = async () => {
    if (!cachedApiKey) cachedApiKey = await fetchInnertubeApiKey();
    return cachedApiKey;
  };

  // 2. Full catalog backfill when initializing, empty, or stale (> 24h while incomplete)
  const lastSyncMs = queue.lastCatalogSyncAt ? Date.parse(queue.lastCatalogSyncAt) : 0;
  const needCatalog =
    initOnly ||
    !queue.videos?.length ||
    (!queue.backfillComplete && Date.now() - lastSyncMs > 24 * 3600 * 1000);

  if (needCatalog) {
    try {
      const cat = await fetchAllChannelVideos(65);
      if (cat.apiKey) cachedApiKey = cat.apiKey;
      queue.videos = mergeVideos(queue.videos || [], cat.videos, false);
      queue.backfillComplete = cat.backfillComplete;
      queue.lastCatalogSyncAt = new Date().toISOString();
      console.log(
        `[auto] Katalog channel diindeks: ${cat.videos.length} video (${cat.pagesFetched} halaman, backfillComplete=${cat.backfillComplete}).`
      );
    } catch (err) {
      console.warn(`[auto] Gagal indeks penuh channel: ${err.message}`);
    }
  }

  queue.processedIds = Array.from(processedSet);

  if (initOnly) {
    queue.lastRunAt = new Date().toISOString();
    queue.lastResult = `queue_initialized:${queue.videos.length}`;
    await fs.writeFile(QUEUE_PATH, `${JSON.stringify(queue, null, 2)}\n`, 'utf8');
    console.log(
      `[auto] Antrean disimpan: total=${queue.videos.length}, sudah_diposting=${queue.processedIds.length}.`
    );
    return;
  }

  const shopeeAffiliateId =
    settings.shopeeAffiliateId || String(process.env.SHOPEE_AFFILIATE_ID || '').trim();
  console.log(
    `[auto] Target batch: hingga ${batchSize} artikel · Shopee Affiliate auto-wrap: ${/^[0-9]{4,24}$/.test(shopeeAffiliateId) ? 'aktif' : 'belum diatur'}.`
  );

  // 3. Process up to batchSize eligible videos
  const publishedArticles = [];
  let newlySkipped = 0;
  let geminiCalls = 0;

  for (const video of queue.videos || []) {
    if (publishedArticles.length >= batchSize) break;
    if (processedSet.has(video.videoId) || skippedMap.has(video.videoId)) continue;

    const verdict = classifyVideoEligibility(video, { skipNonReview: settings.autoSkipNonReview });
    if (!verdict.eligible) {
      skippedMap.set(video.videoId, {
        videoId: video.videoId,
        title: video.title,
        reason: verdict.reason,
        at: new Date().toISOString(),
      });
      newlySkipped += 1;
      console.log(`[auto] SKIP ${video.videoId} (${verdict.reason}): ${video.title}`);
      continue;
    }

    if (!video.publishedExact) {
      try {
        const meta = await fetchExactVideoMeta(video.videoId, await getApiKey());
        if (meta.publishedAt) {
          video.publishedAt = meta.publishedAt;
          video.publishedExact = meta.publishedExact;
          video.publishedText = '';
          console.log(`[auto] Tanggal YouTube disamakan: ${video.videoId} -> ${video.publishedAt} (exact=${video.publishedExact})`);
        }
        if (!video.description && meta.description) {
          video.description = meta.description;
        }
      } catch (err) {
        console.warn(`[auto] Gagal ambil tanggal eksak ${video.videoId} (${err.message}), memakai ${video.publishedAt}.`);
      }
    }

    console.log(
      `[auto] [${publishedArticles.length + 1}/${batchSize}] TERPILIH: ${video.videoId} — "${video.title}" (${video.publishedAt})`
    );

    let article = null;
    if (process.env.GEMINI_API_KEY) {
      if (geminiCalls > 0) await new Promise((r) => setTimeout(r, 400));
      geminiCalls += 1;
      try {
        article = await generateArticleWithGemini(
          video,
          existingSlugs,
          existingProductNames,
          settings.defaultSubId,
          shopeeAffiliateId
        );
        console.log('[auto] Artikel diringkas dengan Gemini API (gemini-helium).');
      } catch (err) {
        console.warn(`[auto] Gemini API gagal (${err.message}), memakai fallback terstruktur.`);
      }
    }
    if (!article) {
      article = buildDeterministicArticle(
        video,
        existingSlugs,
        existingProductNames,
        settings.defaultSubId,
        shopeeAffiliateId
      );
      console.log('[auto] Artikel dibuat dengan generator fallback deterministik.');
    }

    const check = validateProductCompliance({
      ...article,
      productName: article.product_name,
      sellerTier: article.seller_tier,
      affiliateUrl: article.affiliate_url,
    });
    if (!check.valid) {
      console.warn(`[auto] Artikel gagal kepatuhan Shopee (${check.reasons.join('; ')}) -> tandai skip.`);
      skippedMap.set(video.videoId, {
        videoId: video.videoId,
        title: video.title,
        reason: `compliance:${check.reasons.join(',')}`,
        at: new Date().toISOString(),
      });
      newlySkipped += 1;
      continue;
    }

    if (!dryRun) {
      try {
        const thumb = await downloadThumbnailWebp(video.videoId, article.slug);
        article.image = thumb.filename;
        console.log(`[auto] Thumbnail tersimpan: ${thumb.filename} (${(thumb.bytes / 1024).toFixed(1)} KB)`);
      } catch (err) {
        console.warn(`[auto] Gagal thumbnail ${video.videoId} (${err.message}) -> tandai skip.`);
        skippedMap.set(video.videoId, {
          videoId: video.videoId,
          title: video.title,
          reason: `thumbnail_failed:${err.message}`,
          at: new Date().toISOString(),
        });
        newlySkipped += 1;
        continue;
      }
    }

    existingSlugs.add(article.slug);
    existingProductNames.add(article.product_name.toLowerCase());
    processedSet.add(video.videoId);
    publishedArticles.push(article);
  }

  queue.skipped = Array.from(skippedMap.values());
  queue.processedIds = Array.from(processedSet);
  queue.lastRunAt = new Date().toISOString();

  if (dryRun) {
    console.log('[auto] DRY-RUN hasil batch:', JSON.stringify({
      batchTarget: batchSize,
      publishedCount: publishedArticles.length,
      newlySkipped,
      articles: publishedArticles.map((a) => ({
        slug: a.slug,
        product_name: a.product_name,
        video_date: a.video_date,
        category: a.category,
        price_label: a.price_label,
        affiliate_url: a.affiliate_url,
        sub_id: a.sub_id,
        youtube_url: a.youtube_url,
      })),
    }, null, 2));
    return;
  }

  if (publishedArticles.length > 0) {
    const updatedRows = sortRowsByVideoDateDesc([...publishedArticles, ...csvRows]);
    await fs.writeFile(CSV_PATH, serializeCsv(CSV_HEADERS, updatedRows), 'utf8');
    queue.lastResult =
      publishedArticles.length === 1
        ? `published:${publishedArticles[0].slug}`
        : `published:${publishedArticles.length} (${publishedArticles[0].slug}...)`;
    await fs.writeFile(QUEUE_PATH, `${JSON.stringify(queue, null, 2)}\n`, 'utf8');
    console.log(`[auto] Selesai! ${publishedArticles.length} artikel baru ditambahkan ke data/articles.csv (skip baru: ${newlySkipped}).`);
  } else {
    queue.lastResult = 'idle: menunggu video baru';
    await fs.writeFile(QUEUE_PATH, `${JSON.stringify(queue, null, 2)}\n`, 'utf8');
    console.log(`[auto] Tidak ada video baru yang memenuhi syarat (baru dilewati: ${newlySkipped}).`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    console.error(`[auto] ERROR: ${err.message}`);
    process.exit(1);
  });
}
