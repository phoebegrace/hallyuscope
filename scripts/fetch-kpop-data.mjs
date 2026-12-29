import { writeFile, mkdir, readFile } from 'node:fs/promises';

const OUT = new URL('../data/', import.meta.url);
const MAX_LATEST = 120;
const MAX_CANDIDATES = 100;

const decodeXml = (value = '') => value
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'")
  .replace(/<[^>]+>/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

function tag(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'i'));
  return m ? decodeXml(m[1]) : '';
}

function parseAtom(xml, sourceMeta={}) {
  const entries = xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
  return entries.map((block) => {
    const title = tag(block, 'title');
    const published = tag(block, 'published') || tag(block, 'updated');
    const videoId = tag(block, 'yt:videoId');
    const href = block.match(/<link[^>]+rel=["']alternate["'][^>]+href=["']([^"']+)["']/i)?.[1]
      || block.match(/<link[^>]+href=["']([^"']+)["'][^>]*>/i)?.[1]
      || (videoId ? 'https://www.youtube.com/watch?v=' + videoId : '');
    return {
      title,
      url: href,
      publishedAt: published && !Number.isNaN(Date.parse(published)) ? new Date(published).toISOString() : null,
      source: sourceMeta.name || 'Official source',
      sourceClass: sourceMeta.sourceClass || 'official',
      confidence: sourceMeta.confidence || 'primary',
      sourceId: sourceMeta.id || null,
      description: tag(block, 'media:description') || ''
    };
  }).filter((x) => x.title && x.url);
}

function parseRss(xml, fallbackSource) {
  const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  return items.map((block) => {
    const sourceMatch = block.match(/<source(?:\s[^>]*)?>([\s\S]*?)<\/source>/i);
    const title = tag(block, 'title');
    const link = tag(block, 'link');
    const pubDate = tag(block, 'pubDate') || tag(block, 'dc:date');
    const description = tag(block, 'description') || tag(block, 'content:encoded');
    return {
      title,
      url: link,
      publishedAt: pubDate && !Number.isNaN(Date.parse(pubDate)) ? new Date(pubDate).toISOString() : null,
      source: sourceMatch ? decodeXml(sourceMatch[1]) : fallbackSource,
      description
    };
  }).filter((x) => x.title && x.url);
}

async function getText(url) {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: {
      'accept': 'application/rss+xml, application/xml, text/xml, text/html;q=0.8, */*;q=0.5',
      'user-agent': 'HallyuScope/1.1 (+https://hallyuscope.com)'
    }
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.text();
}

function googleNewsUrl(query) {
  const url = new URL('https://news.google.com/rss/search');
  url.searchParams.set('q', query);
  url.searchParams.set('hl', 'en-PH');
  url.searchParams.set('gl', 'PH');
  url.searchParams.set('ceid', 'PH:en');
  return url.toString();
}

function normalizeTitle(title = '') {
  return title
    .replace(/\s+-\s+[^-]{2,45}$/u, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function dedupe(items) {
  const seen = new Set();
  return items.filter((item) => {
    const key = normalizeTitle(item.title).toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function sortNewest(items) {
  return [...items].sort((a, b) => (Date.parse(b.publishedAt || 0) || 0) - (Date.parse(a.publishedAt || 0) || 0));
}

function looksLikeKpop(item) {
  const text = `${item.title} ${item.description}`.toLowerCase();
  return /(k-pop|kpop|comeback|album|single|music video|\bmv\b|billboard|world tour|fancon|fan meeting|idol|mama awards|music show|inkigayo|m countdown|music bank|concert|seventeen|bts|blackpink|aespa|stray kids|enhypen|txt|ateez|illit|ive|le sserafim|nmixx|twice|red velvet|exo|nct|riize|zerobaseone|babymonster|gidle|i-dle)/i.test(text);
}

function looksLikeConcert(item) {
  const text = `${item.title} ${item.description}`.toLowerCase();
  const event = /(concert|world tour|tour date|fancon|fan concert|fan meeting|fan meet|fanmeet|arena|philippine arena|araneta|mall of asia|moa arena|new frontier theater|ticket prices|seat plan)/i.test(text);
  const ph = /(philippines|philippine|manila|pasay|quezon city|bulacan|cebu|davao|moa|araneta|new frontier)/i.test(text);
  return event && ph;
}

// Artist names from the K-Profiles directory, used to recognise a Korean act
// in a headline that never says "K-pop" ("NCT WISH to return to Manila").
// All-caps names are matched case-sensitively as whole words; the hand-picked
// featured names are matched in any case.
async function loadArtistNames() {
  try {
    const items = JSON.parse(await readFile(new URL('directory/index.json', OUT), 'utf8')).items || [];
    const caps = [], featured = [];
    for (const x of items) {
      const n = String(x.n || '').trim();
      if (n.length < 2) continue;
      if (/^[A-Z0-9][A-Z0-9 .:&!'-]+$/.test(n)) caps.push(n);
      else if (x.f && n.length >= 4) featured.push(n);
    }
    // Longest first, so "NCT WISH" wins over "NCT".
    return { caps: caps.sort((a, b) => b.length - a.length), featured: featured.sort((a, b) => b.length - a.length) };
  } catch { return { caps: [], featured: [] }; }
}
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// All-caps directory names that are also everyday words or months.
const NAME_STOP = new Set(['APRIL','MAY','JUNE','JULY','AUGUST','SECOND','VISION','UP','DNA','ONE','DAY','WHY','KEY','RAIN','SUNDAY','MONDAY','FRIDAY','NOW','NEW','HOT','LIVE','TOUR','STAR','SOLO','HOME','TIME','LOVE','YOUNG','GOLD','BLUE','FIRST','FINAL','ASIA','MANILA','WORLD','DREAM','WISH','MUSIC','SHOW','NEWS']);
function findArtist(title, names) {
  const hit = (pattern, flags) => new RegExp('(^|[^A-Za-z0-9])' + pattern + '($|[^A-Za-z0-9])', flags).test(title);
  for (const n of names.caps) {
    if (NAME_STOP.has(n)) continue;
    // Multi-word names (NCT WISH, KISS OF LIFE) match in any case. One-word
    // names match as written or capitalised (BLACKPINK / Blackpink); short
    // ones (IU, RM) only exactly.
    if (/[ 0-9]/.test(n) && n.length >= 5) { if (hit(escRe(n), 'i')) return n; continue; }
    if (hit(escRe(n), '')) return n;
    if (n.length >= 5 && hit(escRe(n[0]) + escRe(n.slice(1).toLowerCase()), '')) return n;
  }
  for (const n of names.featured) if (hit(escRe(n), 'i')) return n;
  return null;
}
const KOREAN_SIGNAL = /(k-?pop|k-?drama|korean (singer|actor|actress|star|group|idol|band|boy group|girl group)|oppa|fancon|fan ?meet)/i;
// A headline about a show that is still to come, as opposed to a review.
const UPCOMING_SIGNAL = /(set to|to hold|to stage|to perform|to bring|to return|returns? to|coming to|is coming|heading to|announc|confirm|adds?\b|added|ticket prices|seat plan|ticketing|presale|pre-sale|on sale|\b2027\b|\b2028\b|new date|second (show|night|day))/i;
const PAST_SIGNAL = /(this (week|weekend|month)|next (week|weekend)|tonight|tomorrow|conclude|wrapped|recap|review|highlights|looked back|lets the music|thrill|wow|performs? ["“]|during the|at first manila|photos:|in photos|sold-out crowd)/i;
function tagConcertCandidates(items, names) {
  return items
    // Google News ignores the "when:" window at times, so drop old stories here.
    .filter((item) => (Date.parse(item.publishedAt || 0) || 0) > Date.now() - 45 * 864e5)
    .map((item) => ({ ...item, artist: findArtist(item.title, names) }))
    .filter((item) => item.artist || KOREAN_SIGNAL.test(`${item.title} ${item.description}`))
    .map((item) => ({ ...item, upcoming: UPCOMING_SIGNAL.test(item.title) && !PAST_SIGNAL.test(item.title) }));
}

function looksLikeComeback(item) {
  const text = `${item.title} ${item.description}`.toLowerCase();
  return /(comeback|returns? with|new album|mini album|full album|single|ep\b|music video|\bmv\b|release|teaser|track list|tracklist|schedule poster)/i.test(text);
}

function clean(items, limit) {
  return sortNewest(dedupe(items)).slice(0, limit).map((item) => ({
    ...item,
    title: normalizeTitle(item.title),
    sourceSummary: String(item.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1200)
  }));
}

async function safeFeed(url, source) {
  const started = Date.now();
  try {
    const items = parseRss(await getText(url), source).map(item => ({
      ...item,
      sourceClass: 'publisher',
      confidence: 'secondary'
    }));
    return { source, url, sourceClass: 'publisher', ok: true, count: items.length, ms: Date.now() - started, items };
  } catch (error) {
    console.error(`[feed failed] ${source}:`, error.message);
    return { source, url, ok: false, count: 0, ms: Date.now() - started, error: error.message, items: [] };
  }
}

await mkdir(OUT, { recursive: true });

async function loadSourceRegistry() {
  try {
    return JSON.parse(await readFile(new URL('source-registry.json', OUT), 'utf8'));
  } catch {
    return { sources: [] };
  }
}

async function safeDirectSource(def) {
  const started = Date.now();
  let url = def.url || '';
  try {
    if (def.type === 'youtube_channel') {
      url = 'https://www.youtube.com/feeds/videos.xml?channel_id=' + encodeURIComponent(def.channelId);
      const items = parseAtom(await getText(url), def);
      return { source: def.name, sourceId: def.id, sourceClass: def.sourceClass || 'official', url, ok: true, count: items.length, ms: Date.now() - started, items };
    }
    if (def.type === 'rss') {
      const items = parseRss(await getText(url), def.name).map(item => ({
        ...item,
        sourceClass: def.sourceClass || 'official',
        confidence: def.confidence || 'primary',
        sourceId: def.id || null
      }));
      return { source: def.name, sourceId: def.id, sourceClass: def.sourceClass || 'official', url, ok: true, count: items.length, ms: Date.now() - started, items };
    }
    throw new Error('Unsupported direct source type: ' + def.type);
  } catch (error) {
    console.error('[direct source failed] ' + def.name + ':', error.message);
    return { source: def.name, sourceId: def.id, sourceClass: def.sourceClass || 'official', url, ok: false, count: 0, ms: Date.now() - started, error: error.message, items: [] };
  }
}

const feedDefs = [
  ['Soompi', 'https://www.soompi.com/feed'],
  ['Kpopmap', 'https://www.kpopmap.com/en/feed/'],
  ['Google News · K-pop', googleNewsUrl('K-pop when:7d')],
  ['Google News · PH concerts', googleNewsUrl('(K-pop OR Kpop) (Manila OR Philippines) (concert OR tour OR fancon OR "fan meeting") when:60d')],
  ['Google News · PH shows', googleNewsUrl('("in Manila" OR "Manila concert" OR "Philippine Arena" OR "Araneta Coliseum" OR "MOA Arena" OR Bulacan OR Cebu) ("ticket prices" OR "seat plan" OR fancon OR "fan meeting" OR "fan concert" OR "world tour") when:30d')],
  ['Google News · PH announcements', googleNewsUrl('(Korean OR K-pop OR Kpop OR idol) ("to hold" OR "set to" OR "coming to" OR "returns to" OR announces) (Manila OR Philippines) (concert OR fancon OR "fan meeting") when:30d')],
  ['Google News · comebacks', googleNewsUrl('(K-pop OR Kpop) (comeback OR album OR single OR teaser) when:21d')]
];

const registry = await loadSourceRegistry();
const directDefs = (registry.sources || []).filter(x => x.enabled !== false);
const [results, directResults] = await Promise.all([
  Promise.all(feedDefs.map(([source, url]) => safeFeed(url, source))),
  Promise.all(directDefs.map(safeDirectSource))
]);
const bySource = Object.fromEntries(results.map(r => [r.source, r.items]));
const officialItems = directResults.flatMap(r => r.items || []);

const editorialFeeds = [
  ...officialItems,
  ...(bySource['Soompi'] || []),
  ...(bySource['Kpopmap'] || []),
  ...(bySource['Google News · K-pop'] || [])
];

const latest = clean(editorialFeeds.filter(looksLikeKpop), MAX_LATEST);
const artistNames = await loadArtistNames();
const previousConcerts = await readFile(new URL('concert-candidates.json', OUT), 'utf8')
  .then((raw) => JSON.parse(raw).items || [], () => []);
const concertCandidates = tagConcertCandidates(clean([
  ...(bySource['Google News · PH concerts'] || []),
  ...(bySource['Google News · PH shows'] || []),
  ...(bySource['Google News · PH announcements'] || []),
  ...editorialFeeds,
  // Keep what earlier runs found: a news search that fails for one run must
  // not wipe its stories. tagConcertCandidates drops them after 45 days.
  ...previousConcerts
].filter(looksLikeConcert), MAX_CANDIDATES * 2), artistNames).slice(0, MAX_CANDIDATES);
const comebackCandidates = clean([
  ...(bySource['Google News · comebacks'] || []),
  ...editorialFeeds
].filter(looksLikeComeback), MAX_CANDIDATES);

const updatedAt = new Date().toISOString();

async function writeIfUseful(name, items) {
  const target = new URL(name, OUT);
  if (!items.length) {
    try {
      const previous = JSON.parse(await readFile(target, 'utf8'));
      if ((previous.items || []).length) {
        console.warn(`[preserve] ${name}: no fresh items, keeping previous data`);
        return;
      }
    } catch {}
  }
  await writeFile(target, JSON.stringify({ updatedAt, items }, null, 2) + '\n');
}

await Promise.all([
  writeIfUseful('latest.json', latest),
  writeIfUseful('concert-candidates.json', concertCandidates),
  writeIfUseful('comeback-candidates.json', comebackCandidates),
  writeFile(new URL('source-health.json', OUT), JSON.stringify({
    updatedAt,
    sources: [...directResults, ...results].map(({items, ...r}) => r)
  }, null, 2) + '\n')
]);

console.log(`Direct official items: ${officialItems.length}`);
console.log(`Latest: ${latest.length}`);
console.log(`PH concert announcements: ${concertCandidates.length}`);
console.log(`Comeback announcements: ${comebackCandidates.length}`);
