import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const TEST_PROJECT_URL = "https://ocfktmzyriqbgckhnnji.supabase.co";
const TEST_OWNER_ID = "6f46dd26-aa36-4844-a931-fb663ddfac98";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: cors });

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (url !== TEST_PROJECT_URL || !anon || !service) {
    return Response.json({ error: "Test-only Supabase environment unavailable" }, { status: 503, headers: cors });
  }

  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token || token === authHeader) return Response.json({ error: "Authentication required" }, { status: 401, headers: cors });

  try {
    const userClient = createClient(url, anon, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: authError } = await userClient.auth.getUser(token);
    if (authError || !user) return Response.json({ error: "Invalid session" }, { status: 401, headers: cors });
    if (user.id !== TEST_OWNER_ID) return Response.json({ error: "Only the isolated VOM test owner may send test pushes" }, { status: 403, headers: cors });

    const admin = createClient(url, service);
    const { data: config, error: configError } = await admin.rpc("get_vom_test_vapid_config");
    if (configError) throw configError;
    const publicKey = config?.vom_test_vapid_public_key;
    const privateKey = config?.vom_test_vapid_private_key;
    const subject = config?.vom_test_vapid_subject;
    if (!publicKey || !privateKey || !subject) {
      return Response.json({ error: "Dedicated test VAPID configuration is incomplete" }, { status: 503, headers: cors });
    }

    const body = await req.json();
    const endpoint = body?.endpoint;
    if (typeof endpoint !== "string" || !endpoint.startsWith("https://")) {
      return Response.json({ error: "The current device's HTTPS push endpoint is required" }, { status: 400, headers: cors });
    }

    const { data: subscription, error: subscriptionError } = await admin
      .from("vom_push_subscriptions")
      .select("id,endpoint,subscription")
      .eq("user_id", user.id)
      .eq("endpoint", endpoint)
      .maybeSingle();
    if (subscriptionError) throw subscriptionError;
    if (!subscription) {
      return Response.json({ error: "No registered test subscription exists for this device" }, { status: 404, headers: cors });
    }

    webpush.setVapidDetails(subject, publicKey, privateKey);
    const payload = JSON.stringify({
      title: "VOM tesztértesítés",
      body: "A tesztkörnyezet Web Push kapcsolata működik.",
      url: "https://vitamin-order-manager-shop-preview-c1h0pi408-adamnemes21-7464.vercel.app/shop-admin.html",
      tag: "vom-isolated-test-push",
    });

    try {
      await webpush.sendNotification(subscription.subscription, payload, { TTL: 60 });
      return Response.json({ ok: true, sent: 1, failed: 0 }, { headers: cors });
    } catch (error) {
      const statusCode = typeof error === "object" && error !== null && "statusCode" in error
        ? Number((error as { statusCode?: number }).statusCode)
        : 0;
      console.error("Test Web Push delivery failed; status:", statusCode);
      if (statusCode === 404 || statusCode === 410) {
        await admin.from("vom_push_subscriptions").delete().eq("id", subscription.id);
      }
      return Response.json({ ok: false, sent: 0, failed: 1, deliveryStatus: statusCode || "unknown" }, { status: 502, headers: cors });
    }
  } catch (error) {
    console.error("send-test-web-push:", error);
    return Response.json({ error: error instanceof Error ? error.message : "Test push failed" }, { status: 500, headers: cors });
  }
});
