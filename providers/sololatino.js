const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';
const BASE = 'https://sololatino.net';
const PSH_BASE = 'https://player.pelisserieshoy.com';
const TMDB_KEY = '439c478a771f35c05022f9feabcca01c';
const SHIELD_SECRET = 'sololatino_render_shield_2026';
const TIMEOUT_MS = 35000;
const TELE = typeof __plugin_sleep !== 'function' && typeof __cheerio_load === 'function';

// --- HTTP adapter (Nuvio __native_fetch + standard fetch) ---

async function httpFetch(url, opts = {}) {
  const headers = Object.assign({
    'User-Agent': UA,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'es-MX,es;q=0.9,en;q=0.8'
  }, opts.headers || {});
  const method = String(opts.method || 'GET').toUpperCase();
  const body = opts.body === undefined || opts.body === null ? null : String(opts.body);

  if (typeof __native_fetch !== 'function') {
    return fetch(url, { method, headers, body, redirect: opts.redirect || 'follow' });
  }
  const raw = await __native_fetch(url, method, JSON.stringify(headers), body === null ? 'none' : 'text', body || '', opts.redirect !== 'manual');
  const d = JSON.parse(raw);
  const h = d.headers || {};
  return {
    ok: !!d.ok,
    status: d.status,
    url: d.url || url,
    headers: { get: (n) => h[String(n).toLowerCase()] || null },
    text: () => Promise.resolve(d.body || ''),
    json: () => {
      try { return Promise.resolve(d.body ? JSON.parse(d.body) : null); } catch { return Promise.resolve(null); }
    }
  };
}

async function fetchText(url, opts) {
  try {
    const r = await httpFetch(url, opts);
    return r && r.ok ? await r.text() : '';
  } catch {
    return '';
  }
}

async function fetchJson(url, opts) {
  try {
    const r = await httpFetch(url, opts);
    return r && r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

function extractCookies(res) {
  if (!res || !res.headers) return '';
  if (typeof res.headers.getSetCookie === 'function') {
    return res.headers.getSetCookie().map((c) => c.split(';')[0].trim()).filter(Boolean).join('; ');
  }
  const raw = res.headers.get('set-cookie');
  if (!raw) return '';
  return raw.split(/,(?=\s*[A-Za-z0-9_.\-]+=)|\n/).map((c) => c.split(';')[0].trim()).filter((c) => c.includes('=')).join('; ');
}

// --- Pure-JS hashes (zero external dependencies) ---

function sha256Hex(str) {
  const bytes = unescape(encodeURIComponent(str));
  const K = sha256Hex.K || (sha256Hex.K = (() => {
    const k = [];
    const h = [];
    const isPrime = (n) => { for (let i = 2; i * i <= n; i++) if (n % i === 0) return false; return true; };
    for (let n = 2; k.length < 64; n++) {
      if (!isPrime(n)) continue;
      if (h.length < 8) h.push(((Math.pow(n, 0.5) % 1) * 4294967296) | 0);
      k.push(((Math.pow(n, 1 / 3) % 1) * 4294967296) | 0);
    }
    sha256Hex.H = h;
    return k;
  })());
  const H = sha256Hex.H.slice();
  const bitLen = bytes.length * 8;
  const totalWords = (((bitLen + 64) >> 9) + 1) << 4;
  const w = new Array(totalWords).fill(0);
  for (let i = 0; i < bytes.length; i++) w[i >> 2] |= bytes.charCodeAt(i) << ((3 - (i % 4)) * 8);
  w[bitLen >> 5] |= 0x80 << (24 - (bitLen % 32));
  w[totalWords - 1] = bitLen;

  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let i = 0; i < w.length; i += 16) {
    const W = w.slice(i, i + 16);
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      if (t >= 16) {
        const s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3);
        const s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10);
        W[t] = (W[t - 16] + s0 + W[t - 7] + s1) | 0;
      }
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[t] + W[t]) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0;
      d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    const next = [a, b, c, d, e, f, g, h];
    for (let j = 0; j < 8; j++) H[j] = (H[j] + next[j]) | 0;
  }
  return H.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

function fnv1aHex(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h >>> 0).toString(16);
}

// --- Text & matching helpers ---

function decodeHtml(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'")
    .replace(/&ntilde;/gi, 'n').replace(/\s+/g, ' ').trim();
}

function normalize(s) {
  return String(s || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function titleSimilarity(a, b) {
  const x = normalize(a);
  const y = normalize(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  const contains = ` ${long} `.includes(` ${short} `) ? 0.6 + (0.4 * short.length) / long.length : 0;
  const stop = new Set(['the', 'and', 'of', 'a', 'el', 'la', 'los', 'las', 'de', 'del', 'y', 'en', 'un', 'una']);
  const wx = new Set(x.split(' ').filter((w) => !stop.has(w)));
  const wy = new Set(y.split(' ').filter((w) => !stop.has(w)));
  let shared = 0;
  for (const w of wx) if (wy.has(w)) shared++;
  const overlap = wx.size && wy.size ? shared / Math.max(wx.size, wy.size) : 0;
  return Math.max(contains, overlap);
}

// --- TMDB lookup ---

async function getTmdbInfo(tmdbId, type) {
  let id = String(tmdbId || '').trim();
  if (/^tt\d+$/.test(id)) {
    const found = await fetchJson(`https://api.themoviedb.org/3/find/${id}?api_key=${TMDB_KEY}&external_source=imdb_id`);
    const list = found && (type === 'movie' ? found.movie_results : found.tv_results);
    if (!list || !list[0]) return null;
    id = String(list[0].id);
  }
  const base = `https://api.themoviedb.org/3/${type}/${id}?api_key=${TMDB_KEY}`;
  const [es, en] = await Promise.all([fetchJson(`${base}&language=es-MX`), fetchJson(`${base}&language=en-US`)]);
  if (!es && !en) return null;
  const a = es || {};
  const b = en || {};
  const seen = new Set();
  const titles = [a.title || a.name, b.title || b.name, a.original_title || a.original_name, b.original_title || b.original_name]
    .filter((t) => { const n = normalize(t); if (!n || seen.has(n)) return false; seen.add(n); return true; });
  return {
    title: a.title || a.name || b.title || b.name || '',
    year: String(a.release_date || a.first_air_date || b.release_date || b.first_air_date || '').slice(0, 4),
    titles
  };
}

// --- SoloLatino search & page scraping ---

async function findContentUrl(info, type) {
  for (const q of info.titles) {
    const html = await fetchText(`${BASE}/buscar?q=${encodeURIComponent(q)}`);
    if (!html) continue;
    let bestUrl = null;
    let bestScore = 0;
    for (const card of html.split(/<div[^>]*class="[^"]*\bcard\b/i).slice(1)) {
      const href = (card.match(/<a[^>]+href="([^"]+)"/) || [])[1];
      if (!href || (type === 'movie') !== /\/pelicula\//.test(href)) continue;
      const name = decodeHtml((card.match(/class="card__title"[^>]*>([\s\S]*?)<\/(?:span|p)>/) || [])[1]);
      const cardYear = (card.match(/class="card__year"[^>]*>(\d{4})<\/span>/) || [])[1] || '';
      let score = titleSimilarity(name, q);
      if (score >= 0.8 && info.year && cardYear === info.year) score += 0.15;
      if (score > bestScore) {
        bestScore = score;
        bestUrl = href.startsWith('http') ? href : `${BASE}${href.startsWith('/') ? '' : '/'}${href}`;
      }
    }
    if (bestUrl && bestScore >= 0.8) return bestUrl;
  }
  return null;
}

function findEpisodeUrl(seriesHtml, season, episode) {
  const panels = seriesHtml.split(/(?=<div[^>]*data-season-panel=)/i).filter((p) => /^<div[^>]*data-season-panel=/i.test(p));
  for (const panel of panels) {
    const sNum = parseInt((panel.match(/data-season-panel="(\d+)"/) || [])[1], 10);
    if (sNum !== season) continue;
    const links = [];
    const re = /<a[^>]*class="[^"]*ep-item[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>|<a[^>]*href="([^"]+)"[^>]*class="[^"]*ep-item[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(panel))) {
      const href = m[1] || m[3];
      const epNum = Number(decodeHtml(((m[2] || m[4] || '').match(/class="[^"]*ep-num[^"]*"[^>]*>([\s\S]*?)<\/p>/) || [])[1]).replace(/^E/i, ''));
      const full = href.startsWith('http') ? href : `${BASE}${href.startsWith('/') ? '' : '/'}${href}`;
      if (epNum === episode) return full;
      links.push(full);
    }
    if (links[episode - 1]) return links[episode - 1];
  }
  return null;
}

// --- SoloLatino Sanctum + X-SL-Render API ---

const LANG_GROUP_MAP = { mx: 'Latino', lat: 'Latino', latino: 'Latino', es: 'Castellano', esp: 'Castellano', cast: 'Castellano', sub: 'Subtitulado', vose: 'Subtitulado', en: 'Subtitulado' };

async function resolvePlayerTokens(pageUrl, html) {
  const tokens = [];
  const seen = new Set();
  const groups = html.split(/(?=<div[^>]*\bdata-lang-group=)/i).filter((g) => /^<div[^>]*\bdata-lang-group=/i.test(g));
  for (const zone of groups.concat([html])) {
    const langCode = zone === html ? '' : ((zone.match(/data-lang-group="([^"]*)"/i) || [])[1] || '').toLowerCase();
    const audio = LANG_GROUP_MAP[langCode] || '';
    const re = /<button[^>]*class="[^"]*server-btn[^"]*"[^>]*>([\s\S]*?)<\/button>/gi;
    let m;
    while ((m = re.exec(zone))) {
      if (/premium|vip/i.test(decodeHtml(m[1]))) continue;
      const t = (m[0].match(/data-player-token="([^"]+)"/) || [])[1];
      if (!t || seen.has(t)) continue;
      seen.add(t);
      tokens.push({ t, audio, label: decodeHtml(m[1]) });
    }
  }
  if (!tokens.length) return [];

  // Sanctum session + server Date offset required by X-SL-Render shield
  const csrfRes = await httpFetch(`${BASE}/sanctum/csrf-cookie`, { headers: { Referer: pageUrl } });
  const cookieHeader = extractCookies(csrfRes);
  const xsrfMatch = cookieHeader.match(/XSRF-TOKEN=([^;]+)/);
  if (!xsrfMatch) return [];
  const xsrf = decodeURIComponent(xsrfMatch[1]);
  const serverMs = Date.parse(csrfRes.headers.get('date') || '');
  const offset = Number.isNaN(serverMs) ? 0 : serverMs - Date.now();
  const minuteSlot = Math.floor((Date.now() + offset) / 60000);

  const resolved = await Promise.all(tokens.map(async (item) => {
    const render = sha256Hex(`${item.t}:${minuteSlot}:${SHIELD_SECRET}`).slice(0, 16);
    const data = await fetchJson(`${BASE}/api/player-url`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Origin: BASE,
        Referer: pageUrl,
        Cookie: cookieHeader,
        'X-XSRF-TOKEN': xsrf,
        'X-SL-Render': render
      },
      body: JSON.stringify({ t: item.t })
    });
    return data && data.url ? { url: data.url, type: data.type || 'iframe', audio: item.audio, label: item.label } : null;
  }));
  return resolved.filter(Boolean);
}

// --- player.pelisserieshoy.com extractor ---

const PSH_AUDIO = { LAT: 'Latino', ESP: 'Castellano', SUB: 'Subtitulado', ENG: 'Subtitulado' };

function buildQv(html) {
  const qkRaw = (html.match(/var _qk=(\[[^\]]+\])/) || [])[1];
  const q9Body = (html.match(/function _q9\(\)\{return ([^;]+);?\}/) || [])[1];
  if (!qkRaw || !q9Body) return '';
  try {
    const qk = JSON.parse(qkRaw);
    return q9Body.replace(/_qk\[(\d+)\]/g, (_, i) => JSON.stringify(qk[Number(i)] || ''))
      .split('+').map((p) => JSON.parse(p.trim())).join('');
  } catch {
    return '';
  }
}

async function hlsMaxQuality(m3u8Url, headers) {
  const txt = await fetchText(m3u8Url, { headers });
  if (!txt) return '';
  let maxH = 0;
  const re = /RESOLUTION=\d+x(\d+)/gi;
  let m;
  while ((m = re.exec(txt))) {
    const h = Number(m[1]);
    if (h > maxH) maxH = h;
  }
  return maxH >= 2160 ? '4K' : maxH ? `${maxH}p` : '';
}

async function extractPelisSeriesHoy(embedUrl) {
  const html = await fetchText(embedUrl, { headers: { Referer: `${BASE}/` } });
  const tok = (html.match(/const _t\s*=\s*'([^']+)'/) || [])[1];
  const qc = (html.match(/var _qc="([^"]+)"/) || [])[1] || '';
  const qv = buildQv(html);
  if (!tok || !qv) return [];
  const tk = fnv1aHex(`${qv}|clk|${qc}`);

  const post = (params) => {
    const payload = Object.assign({}, params, { tok, rt: qv, tk, ao: BASE });
    const body = Object.keys(payload).map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(payload[k])}`).join('&');
    return fetchJson(`${PSH_BASE}/s.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: PSH_BASE, Referer: embedUrl },
      body
    });
  };

  await post({ a: 'click', ts: '1' });
  const list = await post({ a: '1' });
  if (!list || !list.langs_s) return [];

  const tasks = [];
  for (const [code, servers] of Object.entries(list.langs_s)) {
    const audio = PSH_AUDIO[code.toUpperCase()] || '';
    for (const [srvName, srvVal] of servers || []) {
      // shortcut: skip Player+ /p.php?v= MediaFire redirects (403 flag=2 outside browser); upgrade if MediaFire headers are solved
      if (/player\+/i.test(srvName)) continue;
      tasks.push(post({ a: '2', v: srvVal }).then(async (res) => {
        if (!res || !res.u) return null;
        const rawUrl = res.u.startsWith('http') ? res.u : `${PSH_BASE}${res.u.startsWith('/') ? '' : '/'}${res.u}`;
        const streamHeaders = { Referer: `${PSH_BASE}/`, 'User-Agent': UA };
        const streamUrl = res.sig
          ? `${PSH_BASE}/p.php?url=${encodeURIComponent(rawUrl)}&sig=${encodeURIComponent(res.sig)}`
          : rawUrl;
        if (!res.sig && !/\.(m3u8|mp4)(\?|$)/i.test(streamUrl) && res.type !== 'mp4') return null;
        const quality = res.sig || /\.m3u8(\?|$)/i.test(streamUrl) ? await hlsMaxQuality(streamUrl, streamHeaders) : '';
        return { rawUrl, url: streamUrl, audio, quality, server: decodeHtml(srvName).replace(/^[^\w]+/, '').trim(), headers: streamHeaders };
      }));
    }
  }

  const seen = new Set();
  const out = [];
  for (const item of await Promise.all(tasks)) {
    if (!item || seen.has(item.rawUrl)) continue;
    seen.add(item.rawUrl);
    out.push(item);
  }
  return out;
}

// --- Nuvio output formatting ---

function formatStream(title, s) {
  const name = s.server ? `SoloLatino (${s.server})` : 'SoloLatino';
  const quality = `Calidad: ${s.quality || 'Auto'}`;
  const card = {
    name,
    title,
    url: s.url,
    quality: TELE ? name : quality,
    provider: 'SoloLatino',
    headers: s.headers
  };
  if (s.audio) card.language = `Audio: ${s.audio}`;
  if (TELE) card.size = quality;
  return card;
}

const AUDIO_WEIGHT = { Latino: 3, Castellano: 2, Subtitulado: 1 };

async function getStreams(tmdbId, mediaType, season, episode) {
  let timer = null;
  const work = (async () => {
    try {
      const type = mediaType === 'movie' ? 'movie' : 'tv';
      const info = await getTmdbInfo(tmdbId, type);
      if (!info) return [];
      const sNum = Number(season) || 1;
      const eNum = Number(episode) || 1;
      const headerTitle = type === 'tv'
        ? `${info.title} - T${sNum} E${eNum}`
        : (info.year ? `${info.title} (${info.year})` : info.title);

      let pageUrl = await findContentUrl(info, type);
      if (!pageUrl) return [];
      let html = await fetchText(pageUrl);
      if (type === 'tv') {
        pageUrl = findEpisodeUrl(html, sNum, eNum);
        if (!pageUrl) return [];
        html = await fetchText(pageUrl);
      }
      if (!html) return [];

      const players = await resolvePlayerTokens(pageUrl, html);
      const streams = [];
      for (const p of players) {
        if (p.type === 'mp4' || /\.(mp4|m3u8)(\?|$)/i.test(p.url)) {
          streams.push({ url: p.url, audio: p.audio, quality: '', server: p.label, headers: { Referer: `${BASE}/`, 'User-Agent': UA } });
        } else if (/player\.pelisserieshoy\.com/i.test(p.url)) {
          streams.push(...await extractPelisSeriesHoy(p.url));
        }
      }

      const qNum = (q) => (/4k/i.test(q) ? 2160 : Number((String(q).match(/(\d{3,4})p/) || [])[1]) || 0);
      return streams
        .sort((a, b) => ((AUDIO_WEIGHT[b.audio] || 0) - (AUDIO_WEIGHT[a.audio] || 0)) || (qNum(b.quality) - qNum(a.quality)))
        .map((s) => formatStream(headerTitle, s));
    } catch (e) {
      console.log(`[SoloLatino] ${e.message}`);
      return [];
    } finally {
      if (timer) clearTimeout(timer);
    }
  })();

  if (typeof setTimeout !== 'function') return work;
  const deadline = new Promise((r) => { timer = setTimeout(() => r([]), TIMEOUT_MS); });
  return Promise.race([work, deadline]);
}

module.exports = { getStreams };
