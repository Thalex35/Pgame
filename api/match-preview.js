const MATCH_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOCIAL_CRAWLER_PATTERN = /(facebookexternalhit|facebot|meta-externalagent|meta-externalfetcher|whatsapp|twitterbot|slackbot|discordbot|linkedinbot|telegrambot|pinterest|googlebot|bingbot|applebot|redditbot|embedly|iframely|skypeuripreview|quora link preview|vkshare)/i;
const DEFAULT_SITE_URL = "https://football-pisale.vercel.app";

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
  const imageUrl = new URL("/assets/social-preview.png", siteUrl).toString();
  const userAgent = String(req.headers && req.headers["user-agent"] || "");

  if (!SOCIAL_CRAWLER_PATTERN.test(userAgent)) {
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
      "played_at,home:teams!matches_home_team_id_fkey(name),away:teams!matches_away_team_id_fkey(name)"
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
      respond(
        res,
        renderPage({
          status: 404,
          title: "Match introuvable | Football Pisale",
          description: "Ce match n’est pas disponible. Découvrez les matchs sur Football Pisale.",
          canonicalUrl: canonicalUrl.toString(),
          shareUrl: shareUrl.toString(),
          imageUrl,
        })
      );
      return;
    }

    respond(res, createMatchPage(matches[0], canonicalUrl.toString(), shareUrl.toString(), imageUrl));
  } catch (error) {
    console.error("Match preview request failed", error.message);
    res.statusCode = 502;
    res.end("Match preview could not be loaded");
  }
};
