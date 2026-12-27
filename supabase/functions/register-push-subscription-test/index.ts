import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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
    if (user.id !== TEST_OWNER_ID) return Response.json({ error: "Only the isolated VOM test owner may register push devices" }, { status: 403, headers: cors });

    const body = await req.json();
    const admin = createClient(url, service);

    if (body?.action === "unsubscribe") {
      const endpoint = body?.endpoint;
      if (typeof endpoint !== "string" || !endpoint.startsWith("https://")) {
        return Response.json({ error: "Valid HTTPS endpoint required" }, { status: 400, headers: cors });
      }
      const { error } = await admin.from("vom_push_subscriptions")
        .delete().eq("user_id", user.id).eq("endpoint", endpoint);
      if (error) throw error;
      return Response.json({ ok: true, unregistered: true }, { headers: cors });
    }

    const sub = body?.subscription;
    if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth || !String(sub.endpoint).startsWith("https://")) {
      return Response.json({ error: "Invalid push subscription" }, { status: 400, headers: cors });
    }

    const { error } = await admin.from("vom_push_subscriptions").upsert({
      user_id: user.id,
      endpoint: String(sub.endpoint),
      subscription: sub,
      user_agent: String(body.userAgent || "").slice(0, 500),
      updated_at: new Date().toISOString(),
    }, { onConflict: "endpoint" });
    if (error) throw error;

    return Response.json({ ok: true, registered: true }, { headers: cors });
  } catch (error) {
    console.error("register-push-subscription-test:", error);
    return Response.json({ error: error instanceof Error ? error.message : "Subscription registration failed" }, { status: 500, headers: cors });
  }
});
