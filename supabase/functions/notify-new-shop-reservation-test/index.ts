import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const TEST_TRIGGER_TOKEN = "1xcRdLFGPSO5wpxEmoOg5_mI8TCC4G7sDVIlyxlojb4";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (req.headers.get("authorization") !== `Bearer ${TEST_TRIGGER_TOKEN}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const body = await req.json();
    const reservationId = body?.reservation_id;
    if (typeof reservationId !== "string") {
      return Response.json({ error: "reservation_id required" }, { status: 400 });
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const { data: reservation, error } = await admin
      .from("vom_shop_reservations")
      .select("id,reservation_code,customer_email,customer_name,total_amount,currency")
      .eq("id", reservationId)
      .maybeSingle();
    if (error) throw error;
    if (!reservation ||
        !reservation.reservation_code.startsWith("VOM-TEST-") ||
        !reservation.customer_email.endsWith("@example.invalid")) {
      return Response.json({ error: "Test reservations only" }, { status: 403 });
    }

    const { data: event, error: insertError } = await admin
      .from("vom_shop_push_test_events")
      .insert({
        reservation_id: reservation.id,
        reservation_code: reservation.reservation_code,
        recipient: "test-recipient@example.invalid",
        title: "Teszt webshop rendelés",
        body: `${reservation.customer_name} · ${Number(reservation.total_amount).toLocaleString("hu-HU")} ${reservation.currency}`,
        delivery_mode: "simulated",
        delivered_at: new Date().toISOString(),
      })
      .select("id,reservation_id,reservation_code,recipient,title,body,delivery_mode,delivered_at")
      .single();
    if (insertError) throw insertError;

    return Response.json({ ok: true, deliveryMode: "simulated", event });
  } catch (error) {
    console.error("notify-new-shop-reservation-test:", error);
    return Response.json({ error: error instanceof Error ? error.message : "Unexpected error" }, { status: 500 });
  }
});
