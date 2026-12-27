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
  const [{ data: config, error: configError }, { data: subscriptions, error: subscriptionError }] = await Promise.all([
    admin.rpc("get_vom_test_vapid_config"),
    admin.from("vom_push_subscriptions").select("id").limit(1000),
  ]);

  return Response.json({
    project: "vitamin-order-manager-test",
    testVaultPublicKeyConfigured: Boolean(config?.vom_test_vapid_public_key),
    testVaultPrivateKeyConfigured: Boolean(config?.vom_test_vapid_private_key),
    testVaultSubjectConfigured: Boolean(config?.vom_test_vapid_subject),
    vapidVaultReadError: configError?.message ?? null,
    subscriptionCount: subscriptionError ? null : (subscriptions || []).length,
    subscriptionCheckError: subscriptionError?.message ?? null,
    registrationFunctionDeployed: true,
    testSenderFunctionDeployed: true,
  });
});
