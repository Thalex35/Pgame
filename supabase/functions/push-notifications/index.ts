import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webPush from "npm:web-push@3.6.7";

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

function parisDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value || "";
  return { year: Number(get("year")), month: Number(get("month")), day: Number(get("day")) };
}

function monthStart(year: number, month: number) {
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

function lastMatchPublicationDate(year: number, month: number) {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let latest = 1;
  for (let day = 1; day <= lastDay; day++) {
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    if (weekday === 2 || weekday === 4 || weekday === 6) latest = day;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(latest).padStart(2, "0")}`;
}

type CampaignType = "match_published" | "player_created" | "monthly_summary";
type PushSubscriptionRow = { id: string; endpoint: string; p256dh: string; auth: string };
type CampaignDelivery = {
  campaignKey: string;
  notificationType: CampaignType;
  payload: Record<string, unknown>;
  matchId?: string | null;
  playerId?: string | null;
  monthStart?: string | null;
  createdBy: string | null;
};

async function deliverPushCampaign(
  admin: ReturnType<typeof createClient>,
  campaign: CampaignDelivery,
  origin: string,
) {
  const { data: subscriptions, error: subscriptionError } = await admin
    .from("push_subscriptions")
    .select("id,endpoint,p256dh,auth")
    .eq("enabled", true);
  if (subscriptionError) {
    console.error("Unable to load push subscriptions.", subscriptionError);
    return jsonResponse({ error: "Unable to load push subscriptions." }, 500, origin);
  }
  if (!subscriptions?.length) {
    return jsonResponse({
      success: false,
      no_active_subscriptions: true,
      message: "No active push subscriptions are available.",
    }, 200, origin);
  }

  const claimToken = crypto.randomUUID();
  const { data: campaignId, error: claimError } = await admin.rpc("claim_notification_campaign", {
    target_campaign_key: campaign.campaignKey,
    target_notification_type: campaign.notificationType,
    target_payload: campaign.payload,
    target_match_id: campaign.matchId || null,
    target_player_id: campaign.playerId || null,
    target_month_start: campaign.monthStart || null,
    target_created_by: campaign.createdBy,
    target_claim_token: claimToken,
  });
  if (claimError) {
    console.error("Unable to claim notification campaign.", claimError);
    return jsonResponse({ error: "Unable to claim notification campaign." }, 500, origin);
  }
  if (typeof campaignId !== "string") {
    return jsonResponse({ success: true, duplicate: true }, 200, origin);
  }

  const finishCampaign = async (status: "sent" | "partial" | "failed", sentCount: number) => {
    const { data, error } = await admin
      .from("notification_campaigns")
      .update({
        status,
        sent_at: sentCount > 0 ? new Date().toISOString() : null,
        claim_token: null,
        claim_expires_at: null,
      })
      .eq("id", campaignId)
      .eq("claim_token", claimToken)
      .select("id")
      .maybeSingle();
    if (error || !data) {
      console.error("Unable to finalize notification campaign.", error || new Error("Campaign claim was lost."));
      return false;
    }
    return true;
  };

  const { data: priorDeliveries, error: priorDeliveryError } = await admin
    .from("notification_deliveries")
    .select("subscription_id,status")
    .eq("campaign_id", campaignId);
  if (priorDeliveryError) {
    console.error("Unable to load notification delivery history.", priorDeliveryError);
    await finishCampaign("failed", 0);
    return jsonResponse({ error: "Unable to load notification delivery history." }, 500, origin);
  }

  const deliveryRows = (priorDeliveries || []) as Array<{ subscription_id: string; status: string }>;
  const deliveredIds = new Set(
    deliveryRows.filter((delivery) => delivery.status === "sent").map((delivery) => delivery.subscription_id),
  );
  const expiredIds = new Set(
    deliveryRows.filter((delivery) => delivery.status === "expired").map((delivery) => delivery.subscription_id),
  );
  let sent = deliveredIds.size;
  let deliveryPersistenceFailed = false;
  for (const subscription of subscriptions as PushSubscriptionRow[]) {
    if (deliveredIds.has(subscription.id) || expiredIds.has(subscription.id)) continue;

    const { data: renewed, error: renewError } = await admin.rpc("renew_notification_campaign_claim", {
      target_campaign_id: campaignId,
      target_claim_token: claimToken,
    });
    if (renewError) {
      console.error("Unable to renew notification campaign claim.", renewError);
      return jsonResponse({ error: "Unable to renew notification campaign claim." }, 500, origin);
    }
    if (renewed !== true) {
      console.error("Notification campaign claim was lost.");
      return jsonResponse({ error: "Notification campaign claim was lost before delivery." }, 409, origin);
    }

    let delivery: Record<string, unknown>;
    try {
      await webPush.sendNotification(
        { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        JSON.stringify(campaign.payload),
        { TTL: 60 * 60 * 24 },
      );
      sent++;
      delivery = { campaign_id: campaignId, subscription_id: subscription.id, status: "sent" };
    } catch (error) {
      const statusCode = typeof error === "object" && error && "statusCode" in error
        ? Number((error as { statusCode?: number }).statusCode)
        : 0;
      const isExpired = statusCode === 404 || statusCode === 410;
      if (isExpired) {
        const { error: disableError } = await admin.from("push_subscriptions")
          .update({ enabled: false }).eq("id", subscription.id);
        if (disableError) {
          console.error("Unable to disable expired push subscription.", disableError);
          deliveryPersistenceFailed = true;
        }
        delivery = {
          campaign_id: campaignId,
          subscription_id: subscription.id,
          status: "expired",
          http_status: statusCode,
          error: "Subscription expired",
        };
      } else {
        delivery = {
          campaign_id: campaignId,
          subscription_id: subscription.id,
          status: "failed",
          http_status: statusCode,
          error: error instanceof Error ? error.message : "Push delivery failed",
        };
      }
    }

    const { error: deliveryError } = await admin.from("notification_deliveries")
      .upsert({ ...delivery, attempted_at: new Date().toISOString() }, { onConflict: "campaign_id,subscription_id" });
    if (deliveryError) {
      console.error("Unable to record notification delivery.", deliveryError);
      deliveryPersistenceFailed = true;
      break;
    }
    const { error: attemptError } = await admin.from("notification_delivery_attempts")
      .insert({ ...delivery, attempted_at: new Date().toISOString() });
    if (attemptError) {
      console.error("Unable to record notification delivery attempt.", attemptError);
      deliveryPersistenceFailed = true;
      break;
    }
    if (deliveryPersistenceFailed) break;
  }

  const [finalDeliveryResult, attemptHistoryResult] = await Promise.all([
    admin.from("notification_deliveries")
      .select("subscription_id,status")
      .eq("campaign_id", campaignId),
    admin.from("notification_delivery_attempts")
      .select("status")
      .eq("campaign_id", campaignId),
  ]);
  if (finalDeliveryResult.error || attemptHistoryResult.error) {
    console.error(
      "Unable to calculate complete notification campaign results.",
      finalDeliveryResult.error || attemptHistoryResult.error,
    );
    await finishCampaign("partial", sent);
    return jsonResponse({
      error: "Unable to calculate complete notification campaign results.",
      sent,
    }, 500, origin);
  }
  const finalRows = (finalDeliveryResult.data || []) as Array<{ subscription_id: string; status: string }>;
  const attemptRows = (attemptHistoryResult.data || []) as Array<{ status: string }>;
  const finalSent = finalRows.filter((delivery) => delivery.status === "sent").length;
  const failed = finalRows.filter((delivery) => delivery.status === "failed").length;
  const expired = finalRows.filter((delivery) => delivery.status === "expired").length;
  const failedAttempts = attemptRows.filter((attempt) => attempt.status === "failed").length;
  const expiredAttempts = attemptRows.filter((attempt) => attempt.status === "expired").length;

  const status = deliveryPersistenceFailed
    ? "partial"
    : finalSent === 0 && failed > 0 && expired === 0
      ? "failed"
      : failed > 0 || expired > 0 || failedAttempts > 0 || expiredAttempts > 0
        ? "partial"
        : finalSent > 0
          ? "sent"
          : "failed";
  if (!await finishCampaign(status, finalSent)) {
    return jsonResponse({
      error: "Deliveries were attempted, but the campaign status could not be saved.",
      sent: finalSent,
      failed,
      expired,
      failed_attempts: failedAttempts,
      expired_attempts: expiredAttempts,
    }, 500, origin);
  }
  if (deliveryPersistenceFailed) {
    return jsonResponse({
      error: "A delivery result could not be recorded; the campaign was marked partial to prevent duplicate sends.",
      sent: finalSent,
      failed,
      expired,
      failed_attempts: failedAttempts,
      expired_attempts: expiredAttempts,
    }, 500, origin);
  }
  if (status === "failed") {
    return jsonResponse({
      success: false, status, sent: finalSent, failed, expired,
      failed_attempts: failedAttempts, expired_attempts: expiredAttempts,
    }, 502, origin);
  }
  return jsonResponse({
    success: true, status, sent: finalSent, failed, expired,
    failed_attempts: failedAttempts, expired_attempts: expiredAttempts,
  }, 200, origin);
}

Deno.serve(async (request: Request) => {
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
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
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
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const subject = Deno.env.get("VAPID_SUBJECT") || "mailto:admin@football-pisale.vercel.app";
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: "Supabase notification service is not configured." }, 500, origin);
  }

  const body: unknown = await request.json().catch(() => null);
  const action = body && typeof body === "object" && "action" in body && typeof body.action === "string"
    ? body.action
    : "";
  if (!action) return jsonResponse({ error: "An action is required." }, 400, origin);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (action === "register" || action === "disable") {
    const data = body as Record<string, unknown>;
    const installationId = typeof data.installation_id === "string" ? data.installation_id.trim() : "";
    if (!installationId || installationId.length > 128) {
      return jsonResponse({ error: "Invalid installation identifier." }, 400, origin);
    }
    if (action === "disable") {
      const endpoint = typeof data.endpoint === "string" ? data.endpoint : "";
      const unsubscribeToken = typeof data.unsubscribe_token === "string" ? data.unsubscribe_token : "";
      const { data: disabled, error } = await admin.rpc("disable_push_subscription", {
        target_installation_id: installationId,
        target_endpoint: endpoint,
        target_unsubscribe_token: unsubscribeToken,
      });
      if (error) return jsonResponse({ error: "Unable to disable notifications." }, 500, origin);
      if (disabled !== true) return jsonResponse({ error: "Invalid unsubscribe credentials." }, 403, origin);
      return jsonResponse({ success: true }, 200, origin);
    }

    const subscription = data.subscription as Record<string, unknown> | undefined;
    const keys = subscription?.keys as Record<string, unknown> | undefined;
    const endpoint = typeof subscription?.endpoint === "string" ? subscription.endpoint : "";
    const p256dh = typeof keys?.p256dh === "string" ? keys.p256dh : "";
    const auth = typeof keys?.auth === "string" ? keys.auth : "";
    const platform = data.platform === "android" || data.platform === "ios" || data.platform === "desktop"
      ? data.platform
      : "other";
    if (!endpoint || !p256dh || !auth) {
      return jsonResponse({ error: "Invalid push subscription." }, 400, origin);
    }
    const { data: existingSubscription, error: existingSubscriptionError } = await admin
      .from("push_subscriptions")
      .select("installation_id,unsubscribe_token")
      .eq("endpoint", endpoint)
      .maybeSingle();
    if (existingSubscriptionError) {
      console.error("Unable to check for an existing push subscription.", existingSubscriptionError);
      return jsonResponse({ error: "Unable to check existing push subscription." }, 500, origin);
    }
    const suppliedUnsubscribeToken = typeof data.unsubscribe_token === "string"
      ? data.unsubscribe_token
      : "";
    if (existingSubscription
      && existingSubscription.installation_id !== installationId
      && existingSubscription.unsubscribe_token !== suppliedUnsubscribeToken) {
      return jsonResponse({ error: "This push subscription belongs to another installation." }, 403, origin);
    }
    const unsubscribeToken = typeof existingSubscription?.unsubscribe_token === "string"
      && /^[a-f0-9]{64}$/i.test(existingSubscription.unsubscribe_token)
      ? existingSubscription.unsubscribe_token
      : crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
    const { error } = await admin.from("push_subscriptions").upsert({
      installation_id: installationId,
      endpoint,
      p256dh,
      auth,
      unsubscribe_token: unsubscribeToken,
      platform,
      user_agent: typeof data.user_agent === "string" ? data.user_agent.slice(0, 500) : null,
      enabled: true,
      last_seen_at: new Date().toISOString(),
    }, { onConflict: "endpoint" });
    if (error) {
      console.error("Unable to store push subscription.", error);
      return jsonResponse({ error: "Unable to register notifications." }, 500, origin);
    }
    return jsonResponse({ success: true, unsubscribe_token: unsubscribeToken }, 200, origin);
  }

  if (!privateKey || !publicKey) {
    return jsonResponse({ error: "VAPID keys are not configured." }, 500, origin);
  }
  webPush.setVapidDetails(subject, publicKey, privateKey);

  const authorization = request.headers.get("Authorization");
  let callingUserId: string | null = null;
  if (authorization) {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (!userError && userData.user) callingUserId = userData.user.id;
  }

  if (action === "match_published" || action === "player_created") {
    if (!callingUserId) return jsonResponse({ error: "Authentication is required." }, 401, origin);
    const { data: adminRow, error: adminError } = await admin
      .from("admin_users").select("approved").eq("user_id", callingUserId).eq("approved", true).maybeSingle();
    if (adminError) {
      console.error("Unable to verify notification administrator.", adminError);
      return jsonResponse({ error: "Unable to verify administrator permissions." }, 500, origin);
    }
    if (!adminRow) return jsonResponse({ error: "Only approved administrators can send notifications." }, 403, origin);

    const data = body as Record<string, unknown>;
    let campaignKey = "";
    let notificationType: "match_published" | "player_created";
    let payload: Record<string, unknown>;
    let matchId: string | null = null;
    let playerId: string | null = null;

    if (action === "match_published") {
      matchId = typeof data.match_id === "string" ? data.match_id : null;
      if (!matchId) return jsonResponse({ error: "A match identifier is required." }, 400, origin);
      const { data: match, error } = await admin
        .from("matches").select("id,played_at,status,home_team_id,away_team_id,home:teams!matches_home_team_id_fkey(name),away:teams!matches_away_team_id_fkey(name)")
        .eq("id", matchId).eq("status", "published").maybeSingle();
      if (error) {
        console.error("Unable to load published match for notification.", error);
        return jsonResponse({ error: "Unable to load published match." }, 500, origin);
      }
      if (!match) return jsonResponse({ error: "Only a published match can trigger this notification." }, 409, origin);
      campaignKey = `match:${matchId}:published`;
      notificationType = "match_published";
      payload = {
        title: "⚽ Football Pisale",
        body: `${(match.home as Record<string, unknown>)?.name || "CLEETEAM"} vs ${(match.away as Record<string, unknown>)?.name || "CHATEAM"} - nouveau match publié !`,
        url: `/?match=${matchId}`,
        icon: "/assets/app-icon-512.png",
        badge: "/assets/notification-badge.svg",
      };
    } else {
      playerId = typeof data.player_id === "string" ? data.player_id : null;
      if (!playerId) return jsonResponse({ error: "A player identifier is required." }, 400, origin);
      const { data: player, error } = await admin
        .from("players").select("id,name,active").eq("id", playerId).eq("active", true).maybeSingle();
      if (error) {
        console.error("Unable to load player for notification.", error);
        return jsonResponse({ error: "Unable to load player." }, 500, origin);
      }
      if (!player) return jsonResponse({ error: "Only a successfully created active player can trigger this notification." }, 409, origin);
      campaignKey = `player:${playerId}:created`;
      notificationType = "player_created";
      payload = {
        title: "⚽ Football Pisale",
        body: `Un nouveau joueur a rejoint Football Pisale : ${player.name} !`,
        url: `/?player=${playerId}`,
        icon: "/assets/app-icon-512.png",
        badge: "/assets/notification-badge.svg",
      };
    }

    return await deliverPushCampaign(admin, {
      campaignKey,
      notificationType,
      payload,
      matchId,
      playerId,
      createdBy: callingUserId,
    }, origin);
  }

  if (action === "monthly_summary") {
    const cronSecret = Deno.env.get("PUSH_CRON_SECRET");
    const suppliedCronSecret = request.headers.get("x-cron-secret");
    const bearer = authorization?.replace(/^Bearer\s+/i, "");
    const authorizedCron = cronSecret && suppliedCronSecret === cronSecret;
    const authorizedServiceRole = bearer === serviceRoleKey;
    if (!authorizedCron && !authorizedServiceRole) {
      if (!callingUserId) return jsonResponse({ error: "Authentication or cron authorization is required." }, 401, origin);
      const { data: ownerRow, error: ownerError } = await admin
        .from("admin_users").select("approved,role").eq("user_id", callingUserId).eq("approved", true).eq("role", "owner").maybeSingle();
      if (ownerError) {
        console.error("Unable to verify monthly notification owner.", ownerError);
        return jsonResponse({ error: "Unable to verify owner permissions." }, 500, origin);
      }
      if (!ownerRow) return jsonResponse({ error: "Only the owner can publish monthly notifications." }, 403, origin);
    }

    const data = body as Record<string, unknown>;
    const hasRequestedMonth = Object.prototype.hasOwnProperty.call(data, "month");
    const requestedMonth = data.month;
    const parts = parisDateParts();
    let targetYear = parts.month === 1 ? parts.year - 1 : parts.year;
    let targetMonth = parts.month === 1 ? 12 : parts.month - 1;
    if (hasRequestedMonth) {
      if (typeof requestedMonth !== "string"
        || requestedMonth.length !== 7
        || !/^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth)) {
        return jsonResponse({ error: "Month must use the valid YYYY-MM format." }, 400, origin);
      }
      targetYear = Number(requestedMonth.slice(0, 4));
      targetMonth = Number(requestedMonth.slice(5, 7));
      if (targetYear < 1 || targetYear > 9999) {
        return jsonResponse({ error: "Month must use a year from 0001 to 9999." }, 400, origin);
      }
    }
    if (targetMonth < 1 || targetMonth > 12) {
      return jsonResponse({ error: "Invalid target month." }, 400, origin);
    }
    const targetMonthStart = monthStart(targetYear, targetMonth);
    const currentMonthStart = monthStart(parts.year, parts.month);
    const dueDate = lastMatchPublicationDate(targetYear, targetMonth);
    if (targetMonthStart >= currentMonthStart) {
      return jsonResponse({
        success: true,
        not_due: true,
        due_date: dueDate,
        month: targetMonthStart,
      }, 200, origin);
    }

    const { data: publication, error: publicationError } = await admin
      .from("monthly_summary_publications").select("month_start").eq("month_start", targetMonthStart).maybeSingle();
    if (publicationError) {
      console.error("Unable to check monthly summary publication.", publicationError);
      return jsonResponse({ error: "Unable to check monthly summary publication." }, 500, origin);
    }
    if (!publication) return jsonResponse({ success: true, unpublished: true, month: targetMonthStart }, 200, origin);

    const campaignKey = `monthly:${targetMonthStart}:published`;
    const payload = {
      title: "🏆 Football Pisale – Bilan du mois",
      body: "Le bilan du mois est disponible ! Découvrez l'homme du mois, le meilleur buteur, le meilleur passeur et les statistiques des équipes.",
      url: `/?month=${targetMonthStart.slice(0, 7)}`,
      icon: "/assets/app-icon-512.png",
      badge: "/assets/notification-badge.svg",
    };
    return await deliverPushCampaign(admin, {
      campaignKey,
      notificationType: "monthly_summary",
      payload,
      monthStart: targetMonthStart,
      createdBy: callingUserId,
    }, origin);
  }

  return jsonResponse({ error: "Unknown action." }, 400, origin);
});
