const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;
const SOCIAL_CRAWLER_PATTERN = /(facebookexternalhit|facebot|meta-externalagent|meta-externalfetcher|whatsapp|twitterbot|slackbot|discordbot|linkedinbot|telegrambot|pinterest|googlebot|bingbot|applebot|redditbot|embedly|iframely|skypeuripreview|quora link preview|vkshare)/i;
const DEFAULT_SITE_URL = "https://football-pisale.vercel.app";
const PREVIEW_VERSION = "2";
const path = require("path");
const PREVIEW_FONT = path.join(__dirname, "..", "assets", "roboto-variable.ttf");
const { Resvg } = require("@resvg/resvg-js");

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getSiteUrl() {
  const siteUrl = new URL(process.env.PUBLIC_SITE_URL || DEFAULT_SITE_URL);
  if (siteUrl.protocol !== "https:" || siteUrl.username || siteUrl.password) {
    throw new Error("PUBLIC_SITE_URL must be an HTTPS URL without credentials");
  }
  return siteUrl;
}

async function getSupabaseConfig(siteUrl) {
  if (process.env.SUPABASE_URL || process.env.SUPABASE_ANON_KEY) {
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY) {
      throw new Error("Both SUPABASE_URL and SUPABASE_ANON_KEY must be configured");
    }
    const supabaseUrl = new URL(process.env.SUPABASE_URL);
    if (supabaseUrl.protocol !== "https:") {
      throw new Error("Supabase URL must use HTTPS");
    }
    return { url: supabaseUrl.origin, anonKey: process.env.SUPABASE_ANON_KEY };
  }

  const response = await fetch(new URL("/config.js", siteUrl));
  if (!response.ok) throw new Error(`Could not load public Supabase config (${response.status})`);
  const config = await response.text();
  const urlMatch = config.match(/\bSUPABASE_URL\s*:\s*["']([^"']+)["']/);
  const keyMatch = config.match(/\bSUPABASE_ANON_KEY\s*:\s*["']([^"']+)["']/);
  if (!urlMatch || !keyMatch) throw new Error("Public Supabase config is missing required values");
  const supabaseUrl = new URL(urlMatch[1]);
  if (supabaseUrl.protocol !== "https:") throw new Error("Supabase URL must use HTTPS");
  return { url: supabaseUrl.origin, anonKey: keyMatch[1] };
}

function monthTitle(key) {
  const [year, month] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("fr-FR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 15)));
}

function currentParisDateKey() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  return `${parts.find((part) => part.type === "year").value}-${parts.find((part) => part.type === "month").value}-${parts.find((part) => part.type === "day").value}`;
}

async function fetchMonthStats(key, config) {
  const [year, month] = key.split("-").map(Number);
  const monthStart = `${key}-01`;
  const nextMonth = month === 12
    ? `${year + 1}-01-01`
    : `${year}-${String(month + 1).padStart(2, "0")}-01`;
  const matchesUrl = new URL("/rest/v1/matches", config.url);
  matchesUrl.searchParams.set("select", "id,played_at,expected_home_score,expected_away_score");
  matchesUrl.searchParams.set("status", "eq.published");
  matchesUrl.searchParams.append("played_at", `gte.${monthStart}`);
  matchesUrl.searchParams.append("played_at", `lt.${nextMonth}`);

  const headers = {
    apikey: config.anonKey,
    Authorization: `Bearer ${config.anonKey}`,
  };
  const matchResponse = await fetch(matchesUrl, { headers });
  if (!matchResponse.ok) throw new Error(`Supabase monthly matches query failed (${matchResponse.status})`);
  const matches = await matchResponse.json();
  if (!Array.isArray(matches)) throw new Error("Supabase monthly matches query returned invalid data");

  const visibleMatches = key === currentParisDateKey().slice(0, 7)
    ? matches.filter((match) => match.played_at <= currentParisDateKey())
    : matches;
  const matchIds = visibleMatches.map((match) => match.id);
  if (!matchIds.length) return { matches: 0, goals: 0, assists: 0 };

  const eventsUrl = new URL("/rest/v1/match_events", config.url);
  eventsUrl.searchParams.set("select", "match_id,event_type");
  eventsUrl.searchParams.set("match_id", `in.(${matchIds.join(",")})`);
  const eventsResponse = await fetch(eventsUrl, { headers });
  if (!eventsResponse.ok) throw new Error(`Supabase monthly events query failed (${eventsResponse.status})`);
  const events = await eventsResponse.json();
  if (!Array.isArray(events)) throw new Error("Supabase monthly events query returned invalid data");

  const hasExpectedScores = visibleMatches.every((match) => (
    Number.isInteger(match.expected_home_score) && Number.isInteger(match.expected_away_score)
  ));
  const goals = hasExpectedScores
    ? visibleMatches.reduce((total, match) => total + match.expected_home_score + match.expected_away_score, 0)
    : events.filter((event) => event.event_type === "goal").length;
  return {
    matches: visibleMatches.length,
    goals,
    assists: events.filter((event) => event.event_type === "assist").length,
  };
}

function renderPage({ title, description, canonicalUrl, shareUrl, imageUrl }) {
  const safeTitle = escapeHtml(title);
  const safeDescription = escapeHtml(description);
  const safeCanonicalUrl = escapeHtml(canonicalUrl);
  const safeShareUrl = escapeHtml(shareUrl);
  const safeImageUrl = escapeHtml(imageUrl);
  const imageAlt = escapeHtml(`${title} - Football Pisale`);
  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${safeTitle}</title>
  <meta name="description" content="${safeDescription}">
  <link rel="canonical" href="${safeCanonicalUrl}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Football Pisale">
  <meta property="og:locale" content="fr_FR">
  <meta property="og:title" content="${safeTitle}">
  <meta property="og:description" content="${safeDescription}">
  <meta property="og:url" content="${safeShareUrl}">
  <meta property="og:image" content="${safeImageUrl}">
  <meta property="og:image:secure_url" content="${safeImageUrl}">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${imageAlt}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${safeTitle}">
  <meta name="twitter:description" content="${safeDescription}">
  <meta name="twitter:image" content="${safeImageUrl}">
  <meta name="twitter:image:alt" content="${imageAlt}">
</head>
<body>
  <main>
    <h1>${safeTitle}</h1>
    <p>${safeDescription}</p>
    <a href="${safeCanonicalUrl}">Voir le résumé sur Football Pisale</a>
  </main>
</body>
</html>`;
}

function renderSummaryImage(title, stats) {
  const safeTitle = escapeHtml(title);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="background" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#071d36"/>
      <stop offset="1" stop-color="#0d4f53"/>
    </linearGradient>
    <radialGradient id="glow">
      <stop offset="0" stop-color="#65e8b3" stop-opacity=".2"/>
      <stop offset="1" stop-color="#65e8b3" stop-opacity="0"/>
    </radialGradient>
    <pattern id="lines" width="42" height="42" patternUnits="userSpaceOnUse">
      <path d="M42 0H0V42" fill="none" stroke="#ffffff" stroke-opacity=".035" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="1200" height="630" fill="url(#background)"/>
  <circle cx="1020" cy="80" r="430" fill="url(#glow)"/>
  <rect width="1200" height="630" fill="url(#lines)"/>
  <rect x="52" y="42" width="1096" height="546" rx="32" fill="#071d36" fill-opacity=".42" stroke="#ffffff" stroke-opacity=".18"/>
  <text x="600" y="111" text-anchor="middle" fill="#65e8b3" font-family="Roboto, sans-serif" font-size="24" font-weight="700" letter-spacing="3">FOOTBALL PISALE</text>
  <text x="600" y="206" text-anchor="middle" fill="#ffffff" font-family="Roboto, sans-serif" font-size="48" font-weight="800">${safeTitle}</text>
  <text x="600" y="266" text-anchor="middle" fill="#d5e4ec" font-family="Roboto, sans-serif" font-size="21" font-weight="600" letter-spacing="2">LE BILAN DU MOIS</text>
  <g text-anchor="middle" font-family="Roboto, sans-serif">
    <rect x="126" y="326" width="290" height="142" rx="22" fill="#ffffff" fill-opacity=".09" stroke="#ffffff" stroke-opacity=".15"/>
    <text x="271" y="397" fill="#65e8b3" font-size="58" font-weight="800">${stats.matches}</text>
    <text x="271" y="437" fill="#d5e4ec" font-size="20">MATCHS JOUÉS</text>
    <rect x="455" y="326" width="290" height="142" rx="22" fill="#ffffff" fill-opacity=".09" stroke="#ffffff" stroke-opacity=".15"/>
    <text x="600" y="397" fill="#65e8b3" font-size="58" font-weight="800">${stats.goals}</text>
    <text x="600" y="437" fill="#d5e4ec" font-size="20">BUTS MARQUÉS</text>
    <rect x="784" y="326" width="290" height="142" rx="22" fill="#ffffff" fill-opacity=".09" stroke="#ffffff" stroke-opacity=".15"/>
    <text x="929" y="397" fill="#65e8b3" font-size="58" font-weight="800">${stats.assists}</text>
    <text x="929" y="437" fill="#d5e4ec" font-size="20">PASSES DÉCISIVES</text>
  </g>
  <text x="600" y="535" text-anchor="middle" fill="#c6d6df" font-family="Roboto, sans-serif" font-size="18">Résultats, joueurs et récompenses du mois</text>
</svg>`;
  return new Resvg(svg, {
    fitTo: { mode: "width", value: 1200 },
    font: {
      fontFiles: [PREVIEW_FONT],
      loadSystemFonts: false,
      defaultFontFamily: "Roboto",
      sansSerifFamily: "Roboto",
    },
  }).render().asPng();
}

module.exports = async function monthPreview(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.statusCode = 405;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Method not allowed");
    return;
  }

  const params = new URL(req.url, "https://localhost").searchParams;
  const monthKey = params.get("month");
  const match = MONTH_PATTERN.exec(monthKey || "");
  if (!match || Number(match[1]) < 1) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end("Invalid month");
    return;
  }

  let siteUrl;
  try {
    siteUrl = getSiteUrl();
  } catch (error) {
    console.error("Invalid public site URL for month preview", error.message);
    res.statusCode = 500;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Month preview is not configured");
    return;
  }

  const canonicalUrl = new URL("/", siteUrl);
  canonicalUrl.searchParams.set("month", monthKey);
  const shareUrl = new URL("/api/month-preview", siteUrl);
  shareUrl.searchParams.set("month", monthKey);
  shareUrl.searchParams.set("preview", PREVIEW_VERSION);
  const imageUrl = new URL("/api/month-preview", siteUrl);
  imageUrl.searchParams.set("month", monthKey);
  imageUrl.searchParams.set("format", "image");
  imageUrl.searchParams.set("v", PREVIEW_VERSION);
  const wantsImage = params.get("format") === "image";
  const userAgent = String(req.headers && req.headers["user-agent"] || "");

  if (!wantsImage && !SOCIAL_CRAWLER_PATTERN.test(userAgent)) {
    res.statusCode = 302;
    res.setHeader("Location", canonicalUrl.toString());
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Vary", "User-Agent");
    res.end();
    return;
  }

  try {
    const config = await getSupabaseConfig(siteUrl);
    const stats = await fetchMonthStats(monthKey, config);
    const title = `Résumé de ${monthTitle(monthKey)} | Football Pisale`;
    const description = `Bilan de ${monthTitle(monthKey)} : ${stats.matches} matchs, ${stats.goals} buts et ${stats.assists} passes décisives. Découvrez les résultats, statistiques et récompenses.`;
    if (wantsImage) {
      const image = renderSummaryImage(monthTitle(monthKey), stats);
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "public, max-age=0, s-maxage=300, stale-while-revalidate=3600");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.end(image);
      return;
    }

    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Vary", "User-Agent");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.end(renderPage({
      title,
      description,
      canonicalUrl: canonicalUrl.toString(),
      shareUrl: shareUrl.toString(),
      imageUrl: imageUrl.toString(),
    }));
  } catch (error) {
    console.error("Month preview request failed", error.message);
    res.statusCode = 502;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Month preview could not be loaded");
  }
};
