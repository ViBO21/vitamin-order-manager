import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"POST, OPTIONS" };
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response("Method not allowed", { status:405, headers:cors });
  try {
    const authHeader=req.headers.get("Authorization");
    if(!authHeader) return Response.json({error:"Authentication required"},{status:401,headers:cors});
    const url=Deno.env.get("SUPABASE_URL")!, anon=Deno.env.get("SUPABASE_ANON_KEY")!, service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const userClient=createClient(url,anon,{global:{headers:{Authorization:authHeader}}});
    const {data:{user},error:authError}=await userClient.auth.getUser();
    if(authError||!user) return Response.json({error:"Invalid session"},{status:401,headers:cors});
    const body=await req.json(), sub=body?.subscription;
    if(!sub?.endpoint||!sub?.keys?.p256dh||!sub?.keys?.auth||!String(sub.endpoint).startsWith("https://"))
      return Response.json({error:"Invalid push subscription"},{status:400,headers:cors});
    const admin=createClient(url,service);
    const {error}=await admin.from("vom_push_subscriptions").upsert({
      user_id:user.id, endpoint:sub.endpoint, subscription:sub,
      user_agent:String(body.userAgent||"").slice(0,500), updated_at:new Date().toISOString()
    },{onConflict:"endpoint"});
    if(error) throw error;
    return Response.json({ok:true},{headers:cors});
  } catch(e) {
    console.error("register-push-subscription:",e);
    return Response.json({error:e instanceof Error?e.message:"Unexpected error"},{status:500,headers:cors});
  }
});
