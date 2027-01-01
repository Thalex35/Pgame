const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const matchPreview = require("../api/match-preview");

const originalFetch = global.fetch;
const originalEnvironment = {
  SUPABASE_URL: process.env.SUPABASE_URL,
  SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
  PUBLIC_SITE_URL: process.env.PUBLIC_SITE_URL,
};
const testSupabaseUrl = "https://test-project.supabase.co";
const matchWithScore = {
  id: "99f5cc4b-c85c-4fa4-80bc-976393531627",
  played_at: "2026-12-26",
  home_team_id: "home-team",
  away_team_id: "away-team",
  expected_home_score: 3,
  expected_away_score: 2,
  home: { name: "CHATEAM", short_name: "CHA", logo_url: null },
  away: { name: "CLEETEAM", short_name: "CLEE", logo_url: null },
};
const matchWithoutGoals = {
  ...matchWithScore,
  id: "a5708d95-32a0-4e44-b613-56914c3a1118",
  played_at: "2026-12-08",
  expected_home_score: 0,
  expected_away_score: 0,
};
const appIcon = fs.readFileSync(path.join(__dirname, "..", "assets", "app-icon-192.png"));
let matchRows = [matchWithScore];
const logoRequests = [];

function jsonResponse(data) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => data,
  };
}

global.fetch = async (input, options = {}) => {
  const url = new URL(input);
  if (url.origin === testSupabaseUrl && url.pathname === "/rest/v1/matches") {
    const id = url.searchParams.get("id").slice(3);
    return jsonResponse(matchRows.filter((match) => match.id === id));
  }
  if (url.origin === testSupabaseUrl && url.pathname.startsWith("/storage/v1/object/public/")) {
    logoRequests.push({ url, options });
    return {
      ok: true,
      status: 200,
      headers: {
        get: (name) => {
          if (name.toLowerCase() === "content-type") return "image/png";
          if (name.toLowerCase() === "content-length") return String(appIcon.length);
          return null;
        },
      },
      arrayBuffer: async () => appIcon,
    };
  }
  throw new Error(`Unexpected preview test request: ${url}`);
};

function createResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    end(body) {
      this.body = body;
    },
  };
}

async function request(url, userAgent = "WhatsApp") {
  const response = createResponse();
  await matchPreview(
    { method: "GET", url, headers: { "user-agent": userAgent } },
    response
  );
  return response;
}

async function run() {
  process.env.SUPABASE_URL = testSupabaseUrl;
  process.env.SUPABASE_ANON_KEY = "test-anon-key";
  process.env.PUBLIC_SITE_URL = "https://football-pisale.vercel.app";

  const scoredPage = await request(`/api/match-preview?matchId=${matchWithScore.id}`);
  assert.equal(scoredPage.statusCode, 200);
  assert.match(scoredPage.headers["content-type"], /^text\/html; charset=utf-8$/);
  assert.match(scoredPage.body, /<meta property="og:title" content="CHATEAM 3–2 CLEETEAM \| Football Pisale">/);
  assert.match(scoredPage.body, /<meta property="og:description" content="Match du 26 décembre 2026\. Découvrez les buteurs, les passeurs et les moments forts de cette rencontre\.">/);
  assert.match(scoredPage.body, /<meta property="og:url" content="https:\/\/football-pisale\.vercel\.app\/api\/match-preview\?matchId=[^"]+&amp;preview=3">/);
  assert.match(scoredPage.body, /<meta property="og:image" content="https:\/\/football-pisale\.vercel\.app\/api\/match-preview\?matchId=[^"]+&amp;format=image&amp;v=3">/);
  assert.match(scoredPage.body, /<meta name="twitter:title" content="CHATEAM 3–2 CLEETEAM \| Football Pisale">/);
  assert.match(scoredPage.body, /href="https:\/\/football-pisale\.vercel\.app\/\?match=99f5cc4b-c85c-4fa4-80bc-976393531627"/);

  const scoreImage = await request(`/api/match-preview?matchId=${matchWithScore.id}&format=image`);
  assert.equal(scoreImage.statusCode, 200);
  assert.equal(scoreImage.headers["content-type"], "image/png");
  assert.deepEqual(Buffer.from(scoreImage.body).subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  assert.deepEqual(
    [scoreImage.body.readUInt32BE(16), scoreImage.body.readUInt32BE(20)],
    [1200, 630],
    "group previews should keep their landscape dimensions"
  );
  assert.ok(scoreImage.body.length > 180000, "the score card text, date, and crests should all render into the PNG");
  assert.equal(logoRequests.length, 0, "missing uploaded logos should use bundled crests without network requests");

  const statusPage = await request(`/api/match-preview?matchId=${matchWithScore.id}&preview=3&status=1`);
  assert.equal(statusPage.statusCode, 200);
  assert.match(statusPage.body, /<meta property="og:url" content="https:\/\/football-pisale\.vercel\.app\/api\/match-preview\?matchId=[^"]+&amp;preview=3&amp;status=1">/);
  assert.match(statusPage.body, /<meta property="og:image" content="https:\/\/football-pisale\.vercel\.app\/api\/match-preview\?matchId=[^"]+&amp;format=image&amp;layout=portrait&amp;v=1">/);
  assert.match(statusPage.body, /<meta property="og:image:width" content="1080">/);
  assert.match(statusPage.body, /<meta property="og:image:height" content="1920">/);

  const statusImage = await request(
    `/api/match-preview?matchId=${matchWithScore.id}&format=image&layout=portrait&v=1`
  );
  assert.equal(statusImage.statusCode, 200);
  assert.equal(statusImage.headers["content-type"], "image/png");
  assert.deepEqual(
    [statusImage.body.readUInt32BE(16), statusImage.body.readUInt32BE(20)],
    [1080, 1920],
    "Status previews should use a portrait 9:16 image"
  );

  matchRows = [matchWithoutGoals];
  const drawPage = await request(`/api/match-preview?matchId=${matchWithoutGoals.id}`);
  assert.match(drawPage.body, /CHATEAM 0–0 CLEETEAM \| Football Pisale/);
  assert.match(drawPage.body, /Match du 8 décembre 2026\./);

  matchRows = [{
    ...matchWithScore,
    home: { name: "A & <B>", short_name: null, logo_url: null },
    away: { name: "L'Équipe", short_name: null, logo_url: null },
  }];
  const escapedPage = await request(`/api/match-preview?matchId=${matchWithScore.id}`);
  assert.match(escapedPage.body, /A &amp; &lt;B&gt; 3–2 L&#39;Équipe \| Football Pisale/);
  assert.doesNotMatch(escapedPage.body, /<meta[^>]+<B>/);

  matchRows = [{
    ...matchWithScore,
    home: {
      ...matchWithScore.home,
      logo_url: `${testSupabaseUrl}/storage/v1/object/public/football-media/teams/home/logo.png`,
    },
    away: {
      ...matchWithScore.away,
      logo_url: `${testSupabaseUrl}/storage/v1/object/public/football-media/teams/away/logo.png`,
    },
  }];
  const requestCount = logoRequests.length;
  const customLogoImage = await request(`/api/match-preview?matchId=${matchWithScore.id}&format=image`);
  assert.equal(customLogoImage.statusCode, 200);
  assert.equal(logoRequests.length, requestCount + 2, "each public Supabase team logo should be fetched");
  assert.ok(logoRequests.slice(-2).every(({ options }) => options.redirect === "manual"));
  assert.notDeepEqual(Buffer.from(customLogoImage.body), Buffer.from(scoreImage.body));

  const invalidId = await request("/api/match-preview?matchId=invalid");
  assert.equal(invalidId.statusCode, 400);
  assert.match(invalidId.headers["content-type"], /^text\/plain/);
  const missingId = await request("/api/match-preview");
  assert.equal(missingId.statusCode, 400);

  matchRows = [];
  const missingMatch = await request(`/api/match-preview?matchId=${matchWithScore.id}`);
  assert.equal(missingMatch.statusCode, 404);
  assert.match(missingMatch.body, /Match introuvable/);

  const browserClick = await request(
    `/api/match-preview?matchId=${matchWithScore.id}`,
    "Mozilla/5.0"
  );
  assert.equal(browserClick.statusCode, 302);
  assert.equal(
    browserClick.headers.location,
    `https://football-pisale.vercel.app/?match=${matchWithScore.id}`
  );
  const statusBrowserClick = await request(
    `/api/match-preview?matchId=${matchWithScore.id}&preview=3&status=1`,
    "Mozilla/5.0"
  );
  assert.equal(statusBrowserClick.statusCode, 302);
  assert.equal(
    statusBrowserClick.headers.location,
    `https://football-pisale.vercel.app/?match=${matchWithScore.id}`
  );

  console.log("Match preview checks passed (landscape and portrait images, metadata, 0–0, escaping, logos, invalid/missing matches, click-through).");
}

run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    global.fetch = originalFetch;
    for (const [name, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
