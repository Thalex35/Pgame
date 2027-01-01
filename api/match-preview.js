const MATCH_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOCIAL_CRAWLER_PATTERN = /(facebookexternalhit|facebot|meta-externalagent|meta-externalfetcher|whatsapp|twitterbot|slackbot|discordbot|linkedinbot|telegrambot|pinterest|googlebot|bingbot|applebot|redditbot|embedly|iframely|skypeuripreview|quora link preview|vkshare)/i;
const DEFAULT_SITE_URL = "https://football-pisale.vercel.app";
const TEAM_LOGO_MAX_BYTES = 1024 * 1024;
const fs = require("fs");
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

function renderPage({
  title,
  description,
  canonicalUrl,
  shareUrl,
  imageUrl,
  imageAlt,
  imageWidth = 1200,
  imageHeight = 630,
  status = 200,
}) {
  const safeTitle = escapeHtml(title);
  const safeDescription = escapeHtml(description);
  const safeCanonicalUrl = escapeHtml(canonicalUrl);
  const safeShareUrl = escapeHtml(shareUrl);
  const safeImageUrl = escapeHtml(imageUrl);
  const safeImageAlt = escapeHtml(imageAlt || "Football Pisale - apercu du match");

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
  <meta property="og:image:secure_url" content="${safeImageUrl}">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:width" content="${imageWidth}">
  <meta property="og:image:height" content="${imageHeight}">
  <meta property="og:image:alt" content="${safeImageAlt}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${safeTitle}">
  <meta name="twitter:description" content="${safeDescription}">
  <meta name="twitter:image" content="${safeImageUrl}">
  <meta name="twitter:image:alt" content="${safeImageAlt}">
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

function getDefaultTeamLogo(team) {
  const aliases = [team && team.name, team && team.short_name]
    .filter(Boolean)
    .map((name) => String(name).toLocaleLowerCase("fr").replace(/[^a-z0-9]/g, ""));
  let fileName;
  if (aliases.some((alias) => ["chateam", "cha"].includes(alias))) fileName = "chateam-crest.png";
  else if (aliases.some((alias) => ["cleeteam", "clee"].includes(alias))) fileName = "cleeteam-crest.png";
  if (!fileName) return null;

  try {
    const filePath = path.join(__dirname, "..", "assets", fileName);
    return `data:image/png;base64,${fs.readFileSync(filePath).toString("base64")}`;
  } catch (error) {
    console.error("Could not load a bundled match preview crest", error.message);
    return null;
  }
}

function getPublicTeamLogoUrl(value, config) {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value);
    const publicLogoPrefix = "/storage/v1/object/public/football-media/teams/";
    if (
      url.protocol !== "https:"
      || url.origin !== config.url
      || url.username
      || url.password
      || url.hash
      || url.search
      || !url.pathname.startsWith(publicLogoPrefix)
    ) {
      return null;
    }
    return url;
  } catch (error) {
    return null;
  }
}

async function getTeamLogo(team, config) {
  const url = getPublicTeamLogoUrl(team && team.logo_url, config);
  if (url) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    try {
      const response = await fetch(url, {
        redirect: "manual",
        signal: controller.signal,
      });
      const contentType = String(response.headers.get("content-type") || "")
        .split(";")[0]
        .toLowerCase();
      const contentLength = Number(response.headers.get("content-length"));
      if (
        response.ok
        && ["image/png", "image/jpeg", "image/webp"].includes(contentType)
        && (!Number.isFinite(contentLength) || contentLength <= TEAM_LOGO_MAX_BYTES)
      ) {
        const image = Buffer.from(await response.arrayBuffer());
        if (image.length > 0 && image.length <= TEAM_LOGO_MAX_BYTES) {
          return `data:${contentType};base64,${image.toString("base64")}`;
        }
      }
    } catch (error) {
      console.error("Could not fetch a public team logo for match preview", error.message);
    } finally {
      clearTimeout(timeout);
    }
  }
  return getDefaultTeamLogo(team);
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

function renderScoreImage(match, score, logos = {}) {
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
  const teamLogo = (logo, name, x) => logo
    ? `<rect x="${x - 70}" y="222" width="140" height="140" rx="24" fill="#ffffff" fill-opacity=".96"/><image href="${escapeHtml(logo)}" x="${x - 62}" y="230" width="124" height="124" preserveAspectRatio="xMidYMid meet"/>`
    : `<circle cx="${x}" cy="292" r="66" fill="#65e8b3" fill-opacity=".15" stroke="#65e8b3" stroke-opacity=".65" stroke-width="2"/><text x="${x}" y="307" text-anchor="middle" fill="#65e8b3" font-family="Roboto, sans-serif" font-size="32" font-weight="800">${escapeHtml(initials(name))}</text>`;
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
  <text x="600" y="103" text-anchor="middle" fill="#65e8b3" font-family="Roboto, sans-serif" font-size="24" font-weight="700" letter-spacing="3">FOOTBALL PISALE</text>
  <text x="600" y="151" text-anchor="middle" fill="#d5e4ec" font-family="Roboto, sans-serif" font-size="18" font-weight="600" letter-spacing="2">LE SCORE DU MATCH</text>
  ${teamLogo(logos.home, homeName, 250)}
  ${teamLogo(logos.away, awayName, 950)}
  <text x="600" y="319" text-anchor="middle" fill="#ffffff" font-family="Roboto, sans-serif" font-size="104" font-weight="800">${score[0]}<tspan fill="#65e8b3"> – </tspan>${score[1]}</text>
  <text x="250" y="410" text-anchor="middle" fill="#ffffff" font-family="Roboto, sans-serif" font-size="${teamFontSize(homeName)}" font-weight="700">${escapeHtml(homeName)}</text>
  <text x="950" y="410" text-anchor="middle" fill="#ffffff" font-family="Roboto, sans-serif" font-size="${teamFontSize(awayName)}" font-weight="700">${escapeHtml(awayName)}</text>
  <text x="600" y="478" text-anchor="middle" fill="#c6d6df" font-family="Roboto, sans-serif" font-size="21">${escapeHtml(date || "Football Pisale")}</text>
  <rect x="408" y="514" width="384" height="48" rx="24" fill="#65e8b3"/>
  <text x="600" y="545" text-anchor="middle" fill="#071d36" font-family="Roboto, sans-serif" font-size="16" font-weight="800" letter-spacing="1">DÉCOUVRIR LES FAITS DU MATCH</text>
</svg>`;

  try {
    return new Resvg(svg, {
      fitTo: { mode: "width", value: 1200 },
      font: {
        fontFiles: [PREVIEW_FONT],
        loadSystemFonts: false,
        defaultFontFamily: "Roboto",
        sansSerifFamily: "Roboto",
      },
    }).render().asPng();
  } catch (error) {
    if (!logos.home && !logos.away) throw error;
    console.error("Could not render a team logo in match preview", error.message);
    return renderScoreImage(match, score);
  }
}

function renderPortraitScoreImage(match, score, logos = {}) {
  const homeName = match.home && match.home.name ? match.home.name : "Équipe à confirmer";
  const awayName = match.away && match.away.name ? match.away.name : "Équipe à confirmer";
  const date = formatMatchDate(match.played_at);
  const initials = (name) => {
    const parts = name.trim().split(/\s+/);
    return parts.length > 1
      ? parts.slice(0, 2).map((part) => part[0]).join("").toUpperCase()
      : name.replace(/\s+/g, "").slice(0, 2).toUpperCase();
  };
  const teamFontSize = (name) => Math.max(20, Math.min(44, Math.floor(620 / Math.max(name.length, 1))));
  const teamLogo = (logo, name, x) => logo
    ? `<rect x="${x - 102}" y="500" width="204" height="204" rx="40" fill="#ffffff" fill-opacity=".96"/><image href="${escapeHtml(logo)}" x="${x - 90}" y="512" width="180" height="180" preserveAspectRatio="xMidYMid meet"/>`
    : `<circle cx="${x}" cy="602" r="96" fill="#65e8b3" fill-opacity=".15" stroke="#65e8b3" stroke-opacity=".65" stroke-width="3"/><text x="${x}" y="619" text-anchor="middle" fill="#65e8b3" font-family="Roboto, sans-serif" font-size="48" font-weight="800">${escapeHtml(initials(name))}</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
  <defs>
    <linearGradient id="background" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#071d36"/>
      <stop offset="1" stop-color="#0d4f53"/>
    </linearGradient>
    <radialGradient id="glow">
      <stop offset="0" stop-color="#65e8b3" stop-opacity=".24"/>
      <stop offset="1" stop-color="#65e8b3" stop-opacity="0"/>
    </radialGradient>
    <pattern id="lines" width="54" height="54" patternUnits="userSpaceOnUse">
      <path d="M54 0H0V54" fill="none" stroke="#ffffff" stroke-opacity=".04" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="1080" height="1920" fill="url(#background)"/>
  <circle cx="920" cy="480" r="560" fill="url(#glow)"/>
  <rect width="1080" height="1920" fill="url(#lines)"/>
  <rect x="48" y="48" width="984" height="1824" rx="42" fill="#071d36" fill-opacity=".40" stroke="#ffffff" stroke-opacity=".18" stroke-width="2"/>
  <text x="540" y="190" text-anchor="middle" fill="#65e8b3" font-family="Roboto, sans-serif" font-size="30" font-weight="700" letter-spacing="5">FOOTBALL PISALE</text>
  <text x="540" y="300" text-anchor="middle" fill="#ffffff" font-family="Roboto, sans-serif" font-size="52" font-weight="800">RÉSULTAT DU MATCH</text>
  <text x="540" y="365" text-anchor="middle" fill="#c6d6df" font-family="Roboto, sans-serif" font-size="28">${escapeHtml(date || "Rencontre publiée")}</text>
  ${teamLogo(logos.home, homeName, 300)}
  ${teamLogo(logos.away, awayName, 780)}
  <text x="300" y="770" text-anchor="middle" fill="#ffffff" font-family="Roboto, sans-serif" font-size="${teamFontSize(homeName)}" font-weight="700">${escapeHtml(homeName)}</text>
  <text x="780" y="770" text-anchor="middle" fill="#ffffff" font-family="Roboto, sans-serif" font-size="${teamFontSize(awayName)}" font-weight="700">${escapeHtml(awayName)}</text>
  <rect x="152" y="866" width="776" height="270" rx="40" fill="#ffffff" fill-opacity=".08" stroke="#ffffff" stroke-opacity=".18" stroke-width="2"/>
  <text x="540" y="1040" text-anchor="middle" fill="#ffffff" font-family="Roboto, sans-serif" font-size="150" font-weight="800">${score[0]}<tspan fill="#65e8b3"> – </tspan>${score[1]}</text>
  <text x="540" y="1210" text-anchor="middle" fill="#65e8b3" font-family="Roboto, sans-serif" font-size="27" font-weight="700" letter-spacing="4">SCORE FINAL</text>
  <path d="M240 1320H840" stroke="#65e8b3" stroke-opacity=".6" stroke-width="3"/>
  <text x="540" y="1435" text-anchor="middle" fill="#d5e4ec" font-family="Roboto, sans-serif" font-size="30" font-weight="600">Buteurs · Passeurs · Moments forts</text>
  <rect x="250" y="1540" width="580" height="82" rx="41" fill="#65e8b3"/>
  <text x="540" y="1593" text-anchor="middle" fill="#071d36" font-family="Roboto, sans-serif" font-size="24" font-weight="800" letter-spacing="1">VOIR LE RÉSUMÉ DU MATCH</text>
  <text x="540" y="1740" text-anchor="middle" fill="#c6d6df" font-family="Roboto, sans-serif" font-size="24">football-pisale.vercel.app</text>
</svg>`;

  try {
    return new Resvg(svg, {
      fitTo: { mode: "width", value: 1080 },
      font: {
        fontFiles: [PREVIEW_FONT],
        loadSystemFonts: false,
        defaultFontFamily: "Roboto",
        sansSerifFamily: "Roboto",
      },
    }).render().asPng();
  } catch (error) {
    if (!logos.home && !logos.away) throw error;
    console.error("Could not render a team logo in portrait match preview", error.message);
    return renderPortraitScoreImage(match, score);
  }
}

function createMatchPage(match, score, canonicalUrl, shareUrl, imageUrl, portrait = false) {
  const homeName = match.home && match.home.name ? match.home.name : "Équipe à confirmer";
  const awayName = match.away && match.away.name ? match.away.name : "Équipe à confirmer";
  const date = formatMatchDate(match.played_at);
  const scoreText = `${score[0]}–${score[1]}`;
  const title = `${homeName} ${scoreText} ${awayName} | Football Pisale`;
  const description = date
    ? `Match du ${date}. Découvrez les buteurs, les passeurs et les moments forts de cette rencontre.`
    : "Découvrez les buteurs, les passeurs et les moments forts de cette rencontre.";
  const imageAlt = `${homeName} ${scoreText} ${awayName} - Football Pisale`;

  return renderPage({
    title,
    description,
    canonicalUrl,
    shareUrl,
    imageUrl,
    imageAlt,
    imageWidth: portrait ? 1080 : 1200,
    imageHeight: portrait ? 1920 : 630,
  });
}

module.exports = async function matchPreview(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.statusCode = 405;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Method not allowed");
    return;
  }

  const requestUrl = new URL(req.url, "https://localhost");
  const params = requestUrl.searchParams;
  const matchId = params.get("matchId");
  const portrait = params.get("status") === "1" || params.get("layout") === "portrait";
  const imageWidth = portrait ? 1080 : 1200;
  const imageHeight = portrait ? 1920 : 630;
  if (!matchId || !MATCH_ID_PATTERN.test(matchId)) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end("Invalid match id");
    return;
  }

  let siteUrl;
  try {
    siteUrl = getSiteUrl();
  } catch (error) {
    console.error("Invalid public site URL for match preview", error.message);
    res.statusCode = 500;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Match preview is not configured");
    return;
  }

  const canonicalUrl = new URL("/", siteUrl);
  canonicalUrl.searchParams.set("match", matchId);
  const shareUrl = new URL("/api/match-preview", siteUrl);
  shareUrl.searchParams.set("matchId", matchId);
  shareUrl.searchParams.set("preview", "3");
  if (params.get("status") === "1") shareUrl.searchParams.set("status", "1");
  const imageUrl = new URL("/api/match-preview", siteUrl);
  imageUrl.searchParams.set("matchId", matchId);
  imageUrl.searchParams.set("format", "image");
  if (portrait) imageUrl.searchParams.set("layout", "portrait");
  imageUrl.searchParams.set("v", portrait ? "1" : "3");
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
    const query = new URL("/rest/v1/matches", config.url);
    query.searchParams.set(
      "select",
      "id,played_at,home_team_id,away_team_id,expected_home_score,expected_away_score,home:teams!matches_home_team_id_fkey(name,short_name,logo_url),away:teams!matches_away_team_id_fkey(name,short_name,logo_url)"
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
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("Match preview could not be loaded");
      return;
    }

    const matches = await response.json();
    if (!Array.isArray(matches) || matches.length === 0) {
      if (wantsImage) {
        res.statusCode = 404;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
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
          imageWidth,
          imageHeight,
        })
      );
      return;
    }

    const match = matches[0];
    const score = await getMatchScore(match, config);
    if (wantsImage) {
      const [homeLogo, awayLogo] = await Promise.all([
        getTeamLogo(match.home, config),
        getTeamLogo(match.away, config),
      ]);
      const logos = { home: homeLogo, away: awayLogo };
      const image = portrait
        ? renderPortraitScoreImage(match, score, logos)
        : renderScoreImage(match, score, logos);
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "public, max-age=0, s-maxage=300, stale-while-revalidate=3600");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.end(image);
      return;
    }

    respond(
      res,
      createMatchPage(match, score, canonicalUrl.toString(), shareUrl.toString(), imageUrl.toString(), portrait)
    );
  } catch (error) {
    console.error("Match preview request failed", error.message);
    res.statusCode = 502;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Match preview could not be loaded");
  }
};
