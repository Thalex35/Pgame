const assert = require("node:assert/strict");
const monthPreview = require("../api/month-preview");

const originalFetch = global.fetch;
const originalEnvironment = {
  SUPABASE_URL: process.env.SUPABASE_URL,
  SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
  PUBLIC_SITE_URL: process.env.PUBLIC_SITE_URL,
};
const testSupabaseUrl = "https://test-project.supabase.co";
const matchRows = Array.from({ length: 11 }, (_, index) => ({
  id: `match-${index}`,
  played_at: `2026-12-${String(index + 1).padStart(2, "0")}`,
  expected_home_score: index === 0 ? 4 : 3,
  expected_away_score: index === 0 ? 0 : 0,
}));
const events = [
  ...Array.from({ length: 34 }, (_, index) => ({ match_id: `match-${index % 11}`, event_type: "goal" })),
  ...Array.from({ length: 20 }, (_, index) => ({ match_id: `match-${index % 11}`, event_type: "assist" })),
];
const queryUrls = [];
let includeMatches = true;

global.fetch = async (input) => {
  const url = new URL(input);
  queryUrls.push(url);
  if (url.origin !== testSupabaseUrl) throw new Error(`Unexpected preview request: ${url}`);
  if (url.pathname === "/rest/v1/matches") {
    assert.deepEqual(url.searchParams.getAll("played_at"), ["gte.2026-12-01", "lt.2027-01-01"]);
    return { ok: true, status: 200, json: async () => includeMatches ? matchRows : [] };
  }
  if (url.pathname === "/rest/v1/match_events") {
    assert.equal(url.searchParams.get("match_id"), "in.(" + matchRows.map((match) => match.id).join(",") + ")");
    return { ok: true, status: 200, json: async () => events };
  }
  throw new Error(`Unexpected preview request: ${url}`);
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
  await monthPreview(
    { method: "GET", url, headers: { "user-agent": userAgent } },
    response
  );
  return response;
}

async function run() {
  process.env.SUPABASE_URL = testSupabaseUrl;
  process.env.SUPABASE_ANON_KEY = "test-anon-key";
  process.env.PUBLIC_SITE_URL = "https://football-pisale.vercel.app";

  const page = await request("/api/month-preview?month=2026-12");
  assert.equal(page.statusCode, 200);
  assert.match(page.headers["content-type"], /^text\/html; charset=utf-8$/);
  assert.match(page.body, /<meta property="og:title" content="Résumé de décembre 2026 \| Football Pisale">/);
  assert.match(page.body, /Bilan de décembre 2026 : 11 matchs, 34 buts et 20 passes décisives/);
  assert.match(page.body, /<meta property="og:url" content="https:\/\/football-pisale\.vercel\.app\/api\/month-preview\?month=2026-12&amp;preview=2">/);
  assert.match(page.body, /<meta property="og:image" content="https:\/\/football-pisale\.vercel\.app\/api\/month-preview\?month=2026-12&amp;format=image&amp;v=2">/);
  assert.match(page.body, /href="https:\/\/football-pisale\.vercel\.app\/\?month=2026-12"/);
  assert.match(page.body, /<meta name="twitter:card" content="summary_large_image">/);

  const image = await request("/api/month-preview?month=2026-12&format=image&v=2");
  assert.equal(image.statusCode, 200);
  assert.equal(image.headers["content-type"], "image/png");
  assert.deepEqual(Buffer.from(image.body).subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  assert.ok(image.body.length > 100000, "the monthly summary labels and statistics should render into the PNG");

  const invalidMonth = await request("/api/month-preview?month=2026-13");
  assert.equal(invalidMonth.statusCode, 400);
  const missingMonth = await request("/api/month-preview");
  assert.equal(missingMonth.statusCode, 400);

  const browserClick = await request("/api/month-preview?month=2026-12&preview=2", "Mozilla/5.0");
  assert.equal(browserClick.statusCode, 302);
  assert.equal(browserClick.headers.location, "https://football-pisale.vercel.app/?month=2026-12");

  includeMatches = false;
  const noMatches = await request("/api/month-preview?month=2026-12");
  assert.equal(noMatches.statusCode, 200);
  assert.match(noMatches.body, /0 matchs, 0 buts et 0 passes décisives/);
  assert.ok(queryUrls.length >= 5);
  console.log("Monthly preview checks passed (dynamic Supabase stats, OG/Twitter metadata, PNG, invalid months, and summary click-through).");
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
