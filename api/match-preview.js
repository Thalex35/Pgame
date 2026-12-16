const MATCH_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOCIAL_CRAWLER_PATTERN = /(facebookexternalhit|facebot|meta-externalagent|meta-externalfetcher|whatsapp|twitterbot|slackbot|discordbot|linkedinbot|telegrambot|pinterest|googlebot|bingbot|applebot|redditbot|embedly|iframely|skypeuripreview|quora link preview|vkshare)/i;
const DEFAULT_SITE_URL = "https://football-pisale.vercel.app";
const { Resvg } = require("@resvg/resvg-js");

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderPage({ title, description, canonicalUrl, shareUrl, imageUrl, status = 200 }) {
  const safeTitle = escapeHtml(title);
  const safeDescription = escapeHtml(description);
  const safeCanonicalUrl = escapeHtml(canonicalUrl);
  const safeShareUrl = escapeHtml(shareUrl);
  const safeImageUrl = escapeHtml(imageUrl);

  return {
    status,
    html: `<!doctype html>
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
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Football Pisale - apercu du match">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${safeTitle}">
  <meta name="twitter:description" content="${safeDescription}">
  <meta name="twitter:image" content="${safeImageUrl}">
  <meta name="twitter:image:alt" content="Football Pisale - apercu du match">
</head>
<body>
  <main>
    <h1>${safeTitle}</h1>
    <p>${safeDescription}</p>
    <a href="${safeCanonicalUrl}">Voir le match sur Football Pisale</a>
  </main>
</body>
</html>`,
  };
}

function respond(res, page) {
  res.statusCode = page.status;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "User-Agent");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(page.html);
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
    return {
      url: supabaseUrl.origin,
      anonKey: process.env.SUPABASE_ANON_KEY,
    };
  }

  const response = await fetch(new URL("/config.js", siteUrl));
  if (!response.ok) {
    throw new Error(`Could not load public Supabase config (${response.status})`);
  }

  const config = await response.text();
  const urlMatch = config.match(/\bSUPABASE_URL\s*:\s*["']([^"']+)["']/);
  const keyMatch = config.match(/\bSUPABASE_ANON_KEY\s*:\s*["']([^"']+)["']/);
  if (!urlMatch || !keyMatch) {
    throw new Error("Public Supabase config is missing required values");
  }

  const supabaseUrl = new URL(urlMatch[1]);
  if (supabaseUrl.protocol !== "https:") {
    throw new Error("Supabase URL must use HTTPS");
  }
  return { url: supabaseUrl.origin, anonKey: keyMatch[1] };
}

function formatMatchDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "long",
    timeZone: "Europe/Paris",
  }).format(date);
}

async function getMatchScore(match, config) {
  const homeScore = match.expected_home_score;
  const awayScore = match.expected_away_score;
  if (Number.isInteger(homeScore) && Number.isInteger(awayScore)) {
    return [homeScore, awayScore];
  }

  const query = new URL("/rest/v1/match_events", config.url);
  query.searchParams.set("select", "goal_type,player:players!match_events_player_id_fkey(team_id)");
  query.searchParams.set("match_id", `eq.${match.id}`);
  query.searchParams.set("event_type", "eq.goal");
  const response = await fetch(query, {
    headers: {
      apikey: config.anonKey,
      Authorization: `Bearer ${config.anonKey}`,
    },
  });
  if (!response.ok) {
    throw new Error(`Supabase match goals query failed (${response.status})`);
  }

  const goals = await response.json();
  if (!Array.isArray(goals)) {
    throw new Error("Supabase match goals query returned invalid data");
  }
  const score = [0, 0];
  for (const goal of goals) {
    let scoringTeamId = goal.player && goal.player.team_id;
    if (goal.goal_type === "own_goal") {
      if (scoringTeamId === match.home_team_id) scoringTeamId = match.away_team_id;
      else if (scoringTeamId === match.away_team_id) scoringTeamId = match.home_team_id;
      else continue;
    }
    if (scoringTeamId === match.home_team_id) score[0]++;
    if (scoringTeamId === match.away_team_id) score[1]++;
  }
  return score;
}

function renderScoreImage(match, score) {
  const homeName = match.home && match.home.name ? match.home.name : "Équipe à confirmer";
  const awayName = match.away && match.away.name ? match.away.name : "Équipe à confirmer";
  const date = formatMatchDate(match.played_at);
  const initials = (name) => {
    const parts = name.trim().split(/\s+/);
    return parts.length > 1
      ? parts.slice(0, 2).map((part) => part[0]).join("").toUpperCase()
      : name.replace(/\s+/g, "").slice(0, 2).toUpperCase();
  };
  const teamFontSize = (name) => Math.max(21, Math.min(42, Math.floor(510 / Math.max(name.length, 1))));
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
  <text x="600" y="103" text-anchor="middle" fill="#65e8b3" font-family="Arial, sans-serif" font-size="24" font-weight="700" letter-spacing="3">FOOTBALL PISALE</text>
  <text x="600" y="151" text-anchor="middle" fill="#d5e4ec" font-family="Arial, sans-serif" font-size="18" font-weight="600" letter-spacing="2">LE SCORE DU MATCH</text>
  <circle cx="250" cy="292" r="66" fill="#65e8b3" fill-opacity=".15" stroke="#65e8b3" stroke-opacity=".65" stroke-width="2"/>
  <text x="250" y="307" text-anchor="middle" fill="#65e8b3" font-family="Arial, sans-serif" font-size="32" font-weight="800">${escapeHtml(initials(homeName))}</text>
  <circle cx="950" cy="292" r="66" fill="#65e8b3" fill-opacity=".15" stroke="#65e8b3" stroke-opacity=".65" stroke-width="2"/>
  <text x="950" y="307" text-anchor="middle" fill="#65e8b3" font-family="Arial, sans-serif" font-size="32" font-weight="800">${escapeHtml(initials(awayName))}</text>
  <text x="600" y="319" text-anchor="middle" fill="#ffffff" font-family="Arial, sans-serif" font-size="104" font-weight="800">${score[0]}<tspan fill="#65e8b3"> – </tspan>${score[1]}</text>
  <text x="250" y="410" text-anchor="middle" fill="#ffffff" font-family="Arial, sans-serif" font-size="${teamFontSize(homeName)}" font-weight="700">${escapeHtml(homeName)}</text>
  <text x="950" y="410" text-anchor="middle" fill="#ffffff" font-family="Arial, sans-serif" font-size="${teamFontSize(awayName)}" font-weight="700">${escapeHtml(awayName)}</text>
  <text x="600" y="478" text-anchor="middle" fill="#c6d6df" font-family="Arial, sans-serif" font-size="21">${escapeHtml(date || "Football Pisale")}</text>
  <rect x="408" y="514" width="384" height="48" rx="24" fill="#65e8b3"/>
  <text x="600" y="545" text-anchor="middle" fill="#071d36" font-family="Arial, sans-serif" font-size="16" font-weight="800" letter-spacing="1">DÉCOUVRIR LES FAITS DU MATCH</text>
</svg>`;

  return new Resvg(svg, {
    fitTo: { mode: "width", value: 1200 },
    font: { loadSystemFonts: true, defaultFontFamily: "Arial" },
  }).render().asPng();
}

function createMatchPage(match, canonicalUrl, shareUrl, imageUrl) {
  const homeName = match.home && match.home.name ? match.home.name : "Équipe à confirmer";
  const awayName = match.away && match.away.name ? match.away.name : "Équipe à confirmer";
  const date = formatMatchDate(match.played_at);
  const title = `${homeName} vs ${awayName} | Football Pisale`;
  const dateText = date ? ` le ${date}` : "";
  const description = `Un match de Football Pisale${dateText}. Découvrez le résultat, les buteurs et les moments forts.`;

  return renderPage({ title, description, canonicalUrl, shareUrl, imageUrl });
}

module.exports = async function matchPreview(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.statusCode = 405;
    res.end("Method not allowed");
    return;
  }

  const matchId = new URL(req.url, "https://localhost").searchParams.get("matchId");
  if (!matchId || !MATCH_ID_PATTERN.test(matchId)) {
    res.statusCode = 400;
    res.end("Invalid match id");
    return;
  }

  let siteUrl;
  try {
    siteUrl = getSiteUrl();
  } catch (error) {
    console.error("Invalid public site URL for match preview", error.message);
    res.statusCode = 500;
    res.end("Match preview is not configured");
    return;
  }

  const canonicalUrl = new URL("/", siteUrl);
  canonicalUrl.searchParams.set("match", matchId);
  const shareUrl = new URL("/api/match-preview", siteUrl);
  shareUrl.searchParams.set("matchId", matchId);
  const imageUrl = new URL("/api/match-preview", siteUrl);
  imageUrl.searchParams.set("matchId", matchId);
  imageUrl.searchParams.set("format", "image");
  const wantsImage = new URL(req.url, "https://localhost").searchParams.get("format") === "image";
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
    const query = new URL("/rest/v1/matches", config.url);
    query.searchParams.set(
      "select",
      "id,played_at,home_team_id,away_team_id,expected_home_score,expected_away_score,home:teams!matches_home_team_id_fkey(name),away:teams!matches_away_team_id_fkey(name)"
    );
    query.searchParams.set("id", `eq.${matchId}`);
    query.searchParams.set("status", "eq.published");
    query.searchParams.set("limit", "1");

    const response = await fetch(query, {
      headers: {
        apikey: config.anonKey,
        Authorization: `Bearer ${config.anonKey}`,
      },
    });
    if (!response.ok) {
      console.error("Supabase match preview query failed", response.status);
      res.statusCode = 502;
      res.end("Match preview could not be loaded");
      return;
    }

    const matches = await response.json();
    if (!Array.isArray(matches) || matches.length === 0) {
      if (wantsImage) {
        res.statusCode = 404;
        res.setHeader("Cache-Control", "no-store");
        res.end("Match not found");
        return;
      }
      respond(
        res,
        renderPage({
          status: 404,
          title: "Match introuvable | Football Pisale",
          description: "Ce match n’est pas disponible. Découvrez les matchs sur Football Pisale.",
          canonicalUrl: canonicalUrl.toString(),
          shareUrl: shareUrl.toString(),
          imageUrl: imageUrl.toString(),
        })
      );
      return;
    }

    const match = matches[0];
    if (wantsImage) {
      const score = await getMatchScore(match, config);
      const image = renderScoreImage(match, score);
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "public, max-age=0, s-maxage=300, stale-while-revalidate=3600");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.end(image);
      return;
    }

    respond(res, createMatchPage(match, canonicalUrl.toString(), shareUrl.toString(), imageUrl.toString()));
  } catch (error) {
    console.error("Match preview request failed", error.message);
    res.statusCode = 502;
    res.end("Match preview could not be loaded");
  }
};
