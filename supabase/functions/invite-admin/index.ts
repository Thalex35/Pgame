import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const productionOrigin = "https://football-pisale.vercel.app";
const allowedOrigins = new Set([
  productionOrigin,
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:5500",
  "http://127.0.0.1:5500",
]);

function jsonResponse(body: Record<string, unknown>, status: number, origin: string) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Content-Type": "application/json",
      "Vary": "Origin",
    },
  });
}

Deno.serve(async (request) => {
  const requestOrigin = request.headers.get("origin");
  const origin = requestOrigin && allowedOrigins.has(requestOrigin) ? requestOrigin : productionOrigin;
  if (requestOrigin && !allowedOrigins.has(requestOrigin)) {
    return jsonResponse({ error: "Origin is not allowed." }, 403, origin);
  }
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin",
      },
    });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405, origin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error("Required Supabase Edge Function environment variables are unavailable.");
    return jsonResponse({ error: "Invitation service is not configured." }, 500, origin);
  }

  const authorization = request.headers.get("Authorization");
  if (!authorization) {
    return jsonResponse({ error: "Authentication is required." }, 401, origin);
  }

  try {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) {
      return jsonResponse({ error: "Your session is invalid or expired." }, 401, origin);
    }

    const { data: isOwner, error: ownerError } = await userClient.rpc("is_owner");
    if (ownerError) {
      console.error("Unable to verify invitation owner permission.", ownerError);
      return jsonResponse({ error: "Unable to verify owner permissions." }, 500, origin);
    }
    if (isOwner !== true) {
      return jsonResponse({ error: "Only the owner can invite administrators." }, 403, origin);
    }

    const body: unknown = await request.json().catch(() => null);
    const email = body && typeof body === "object" && "email" in body && typeof body.email === "string"
      ? body.email.trim().toLowerCase()
      : "";
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResponse({ error: "Enter a valid email address." }, 400, origin);
    }
    if (email === userData.user.email?.toLowerCase()) {
      return jsonResponse({ error: "You are already signed in as the owner." }, 409, origin);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const redirectTo = new URL("/?invite=accept", origin).toString();
    const { data: inviteData, error: inviteError } = await adminClient.auth.admin.inviteUserByEmail(email, { redirectTo });
    if (inviteError) {
      return jsonResponse({ error: inviteError.message }, 400, origin);
    }
    if (!inviteData.user) {
      console.error("Supabase Auth returned no user after inviting an administrator.");
      return jsonResponse({ error: "Supabase Auth did not return the invited user." }, 502, origin);
    }

    const { error: grantError } = await adminClient.from("admin_users").upsert(
      { user_id: inviteData.user.id, role: "admin", approved: true },
      { onConflict: "user_id" },
    );
    if (grantError) {
      console.error("Unable to grant the invited account administrator access.", grantError);
      const { error: cleanupError } = await adminClient.auth.admin.deleteUser(inviteData.user.id);
      if (cleanupError) console.error("Unable to remove the unprovisioned invited user.", cleanupError);
      return jsonResponse({ error: "The invitation could not be provisioned. No administrator access was granted." }, 500, origin);
    }

    const { error: requestError } = await adminClient
      .from("access_requests")
      .update({ status: "approved" })
      .eq("status", "pending")
      .ilike("email", email);
    if (requestError) {
      console.error("Invitation sent, but the matching access request could not be updated.", requestError);
      return jsonResponse({
        success: true,
        warning: `Invitation envoyée à ${email}, mais la demande d'accès existante n'a pas pu être mise à jour.`,
      }, 200, origin);
    }

    return jsonResponse({ success: true }, 200, origin);
  } catch (error) {
    console.error("Unexpected error while inviting an administrator.", error);
    return jsonResponse({ error: "The invitation could not be sent. Please try again." }, 500, origin);
  }
});
