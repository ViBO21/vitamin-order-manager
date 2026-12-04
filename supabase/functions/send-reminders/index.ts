import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
function budapestDate(){return new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Budapest",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());}
Deno.serve(async(req)=>{
  if(req.method!=="POST") return new Response("Method not allowed",{status:405});
  const expected=Deno.env.get("PUSH_CRON_SECRET");
  if(!expected||req.headers.get("Authorization")!==`Bearer ${expected}`) return new Response("Unauthorized",{status:401});
  try{
    const url=Deno.env.get("SUPABASE_URL")!, service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT")||"https://vibo21.github.io/vitamin-order-manager/",Deno.env.get("VAPID_PUBLIC_KEY")!,Deno.env.get("VAPID_PRIVATE_KEY")!);
    const admin=createClient(url,service), today=budapestDate();
    const {data:reminders,error:re}=await admin.from("vom_reminders").select("id,product_name,due_date").eq("completed",false).lte("due_date",today).is("push_sent_at",null);
    if(re) throw re;
    const {data:subs,error:se}=await admin.from("vom_push_subscriptions").select("endpoint,subscription");
    if(se) throw se;
    if(!subs?.length||!reminders?.length) return Response.json({ok:true,date:today,reminders:reminders?.length||0,subscriptions:subs?.length||0,sent:0});
    let sent=0,removed=0;
    for(const reminder of reminders){
      const payload=JSON.stringify({title:"Vitamin rendelés esedékes",body:`${reminder.product_name||"Újrarendelés"} – esedékesség: ${reminder.due_date}`,url:"./",tag:`vom-reminder-${reminder.id}`});
      let delivered=0;
      for(const row of subs){
        try{await webpush.sendNotification(row.subscription,payload,{TTL:86400});delivered++;}
        catch(e){const err=e as {statusCode?:number;body?:string};const status=err.statusCode;let reason="";try{reason=JSON.parse(err.body||"{}").reason||"";}catch{}if(status===404||status===410||(status===400&&reason==="VapidPkHashMismatch")){const {error:deleteError}=await admin.from("vom_push_subscriptions").delete().eq("endpoint",row.endpoint);if(deleteError)console.error("Could not remove invalid push subscription:",deleteError);else removed++;}else console.error("Push delivery failed:",status,reason,e);}
      }
      if(delivered>0){const {error}=await admin.from("vom_reminders").update({push_sent_at:new Date().toISOString()}).eq("id",reminder.id);if(error)throw error;sent++;}
    }
    return Response.json({ok:true,date:today,reminders:reminders.length,sent,removed});
  }catch(e){console.error("send-reminders:",e);return Response.json({error:e instanceof Error?e.message:"Unexpected error"},{status:500});}
});
