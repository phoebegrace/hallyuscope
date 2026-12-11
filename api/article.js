// Serves /article/<slug> (and legacy /article?id=<id>) with correct
// per-article <title>, canonical and Open Graph / Twitter meta in the raw
// HTML. The client-side rewrite in article.js alone is not enough: search
// engines and social scrapers read the HTML without running JavaScript, so
// they would all see the same generic "HallyuScope Story" tags.
//
// Wiring (vercel.json): /article/:slug rewrites here, /article rewrites here
// too. The shell below mirrors article.html; keep the two in sync.
//
// Canonical article URLs use words from the headline, never the random id:
//   https://hallyuscope.com/article/sbs-gayo-daejeon-reveals-hosts-for-two-day-2026-festival
// Old ?id=<hex> links still resolve (lookup falls back to id).

const DRAFTS_URL = 'https://raw.githubusercontent.com/phoebegrace/hallyuscope/live-data/data/article-drafts.json';
const SITE = 'https://hallyuscope.com';
const DEFAULT_IMAGE = SITE + '/assets/og-image.png';

const esc = (s = '') => String(s)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

// Social previews need a real image. The generated social card is an SVG
// and is preview-only, so it is never used as og:image: Facebook/X cannot
// use SVG there. og:image falls back to the editorial feature image, then
// the generic card. An SVG editorial cover is skipped for the same reason.
function isSocialCardUrl(u) {
  return typeof u === 'string' && u.includes('/api/social-card');
}
function shareImage(item) {
  const social = item?.socialImageUrl || '';
  if (social && !isSocialCardUrl(social) && !/\.svg(\?|$)/i.test(social) && /^https?:\/\//.test(social)) return social;
  const raw = item?.imageUrl || '';
  if (raw && !isSocialCardUrl(raw) && !/\.svg(\?|$)/i.test(raw)) {
    try { return new URL(raw, SITE).href; } catch { /* fall through */ }
  }
  return DEFAULT_IMAGE;
}

// X crops link-card images to 1.91:1, so articles with a photo carry a
// ready-made 1200x630 card in xImageUrl. Everything else already uses a
// 1200x630 image (the default card) or falls back to the share image.
function xImage(item, fallback) {
  const x = item?.xImageUrl || '';
  return /^https?:\/\//.test(x) && !/\.svg(\?|$)/i.test(x) ? x : fallback;
}

function shell({ title, description, canonical, image, xCard }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#ffffff">
<meta name="google-site-verification" content="c7h5zaPAxsYySy4iI0ikijlJcHWMC5AtCzVtORqQqBI">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="HallyuScope">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${esc(image)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(xCard || image)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,300..900&display=swap">
<link rel="stylesheet" href="/styles.css?v=20261120">
</head>
<body data-page="article">
<header class="masthead"><div class="wrap">
  <a class="mast-logo" href="/" aria-label="HallyuScope home"><img src="/assets/hallyuscope-logo.png" alt="HallyuScope" width="2032" height="344"></a>
</div></header>
<nav class="nav" aria-label="Primary"><div class="wrap nav-in">
  <button class="nav-menu-btn" type="button" aria-label="Open menu" aria-expanded="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
  <div class="nav-links"><a href="/">Home</a><div class="nav-has-sub"><a href="/concerts">Concerts</a><div class="nav-sub"><a href="/concerts">Concert calendar</a><a href="/tickets">Ticket watch</a><a href="/venues">Venue guide</a></div></div><a href="/comebacks">Comebacks</a><div class="nav-has-sub"><a href="/profiles">K-Profile</a><div class="nav-sub"><a href="/profiles#girl-groups">Girl groups</a><a href="/profiles#boy-groups">Boy groups</a><a href="/profiles#soloists">Soloists</a><a href="/profiles#k-actors">K-actors</a></div></div><a href="/features">Guides</a><a href="/latest">News</a></div>
</div></nav>
<main class="wrap article-shell" id="article">
  <p class="meta">Loading story…</p>
</main>
<section class="news-sign" aria-labelledby="nl-h">
  <div class="wrap nl-in">
    <div class="nl-copy">
      <span class="kr">팬 뉴스</span>
      <h2 id="nl-h">Get <em>The Weekly Scope</em></h2>
      <p class="nl-sub">Everything Filipino K-pop fans need to know, in one email a week.</p>
      <ul class="nl-perks">
        <li><b>Comebacks</b> Release dates and teasers the moment they drop</li>
        <li><b>PH concerts</b> Every Manila show and ticket sale in one list</li>
        <li><b>Top stories</b> The week's must-reads in a 3-minute email</li>
      </ul>
      <form class="nl-form" id="newsletterForm" novalidate>
        <label class="sr-only" for="newsletterEmail">Email address</label>
        <div class="nl-row"><input id="newsletterEmail" name="email" type="email" placeholder="Your email address" autocomplete="email" required><button id="newsletterSubmit" type="submit">Join free</button></div>
        <div class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></div>
        <p class="meta" id="signupMessage" role="status" aria-live="polite">Free · Once a week · Unsubscribe anytime</p>
      </form>
    </div>
    <aside class="nl-preview" aria-hidden="true">
      <div class="nl-mail scope locked">
        <div class="nl-mail-top"><img src="/assets/hallyuscope-logo.png" alt="" width="2032" height="344"><span class="meta">This week's issue</span></div>
        <ol class="nl-list" id="nlPreview"><li><span class="sk" style="width:90%"></span></li><li><span class="sk" style="width:75%"></span></li><li><span class="sk" style="width:85%"></span></li><li><span class="sk" style="width:70%"></span></li></ol>
        <p class="nl-mail-foot meta">The Weekly Scope · Made for fans in the Philippines</p>
      </div>
    </aside>
  </div>
</section>
<footer class="foot">
  <div class="wrap">
    <div class="foot-top">
      <div><a class="foot-logo" href="/"><img src="/assets/hallyuscope-logo.png" alt="HallyuScope" width="2032" height="344"></a><p>Philippine K-pop concerts, upcoming releases and artist profiles, with news and guides to keep you in the loop.</p></div>
      <div><h4>Sections</h4><ul><li><a href="/latest">Latest</a></li><li><a href="/concerts">Concerts</a></li><li><a href="/comebacks">Comebacks</a></li><li><a href="/profiles">K-Profile</a></li><li><a href="/features">Guides</a><a href="/latest">News</a></li></ul></div>
      <div><h4>HallyuScope</h4><p>Concert and comeback tracking for Filipino fans, plus artist profiles, news and practical guides.</p></div>
    </div>
    <div class="foot-bottom"><span>© 2026 HallyuScope · <a href="/about">About</a> · <a href="/privacy">Privacy policy</a></span><span>Independent fan publication. Not affiliated with any entertainment agency.</span></div>
  </div>
</footer>
<script src="/article.js?v=20261211" defer></script>
</body>
</html>`;
}

export default async function handler(req, res) {
  const slug = String(req.query?.slug || '').replace(/^\/+|\/+$/g, '');
  const id = String(req.query?.id || '');
  const generic = {
    title: 'HallyuScope Story',
    description: 'K-pop and Korean entertainment news from HallyuScope.',
    canonical: SITE + '/article',
    image: DEFAULT_IMAGE,
  };

  // No identifier: same generic shell as the static page.
  if (!slug && !id) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    return res.status(200).send(shell(generic));
  }

  let item = null;
  let unavailable = false;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const r = await fetch(DRAFTS_URL, { signal: controller.signal, cache: 'no-store' });
      if (!r.ok) throw new Error('drafts fetch failed: ' + r.status);
      const data = await r.json();
      const items = data.items || [];
      item = items.find(x => x.status === 'published' && slug && x.slug === slug)
        || items.find(x => x.status === 'published' && id && x.id === id)
        || null;
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    unavailable = true;
  }

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');

  if (unavailable) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Retry-After', '15');
    return res.status(503).send(shell({...generic, title:'Story temporarily unavailable | HallyuScope'}));
  }
  if (!item) return res.status(404).send(shell(generic));

  const title = (item.headline || 'HallyuScope Story') + ' | HallyuScope';
  return res.status(200).send(shell({
    title,
    description: item.seoDescription || item.dek || generic.description,
    canonical: SITE + '/article/' + encodeURIComponent(item.slug || item.id),
    image: shareImage(item),
    xCard: xImage(item, shareImage(item)),
  }));
}
