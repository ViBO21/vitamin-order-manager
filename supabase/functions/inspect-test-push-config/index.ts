import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return Response.json({ error: "Method not allowed" }, { status: 405 });
  const expectedKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (!expectedKey || req.headers.get("apikey") !== expectedKey) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (url !== "https://ocfktmzyriqbgckhnnji.supabase.co" || !serviceKey) {
    return Response.json({ error: "Unexpected or incomplete test project environment" }, { status: 503 });
  }

  const admin = createClient(url, serviceKey);
  const { count, error } = await admin
    .from("vom_push_subscriptions")
    .select("endpoint", { count: "exact", head: true });

  return Response.json({
    project: "vitamin-order-manager-test",
    vapidPublicKeyConfigured: Boolean(Deno.env.get("VAPID_PUBLIC_KEY")),
    vapidPrivateKeyConfigured: Boolean(Deno.env.get("VAPID_PRIVATE_KEY")),
    vapidSubjectConfigured: Boolean(Deno.env.get("VAPID_SUBJECT")),
    subscriptionCount: error ? null : count,
    subscriptionCheckError: error?.message ?? null,
    registrationFunctionExpected: "register-push-subscription-test",
  });
});
