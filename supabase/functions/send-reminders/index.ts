import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
function budapestParts(){
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Budapest",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
  const get=(type:string)=>parts.find(part=>part.type===type)?.value||"00";
  return {date:`${get("year")}-${get("month")}-${get("day")}`,time:`${get("hour")}:${get("minute")}`};
}
Deno.serve(async(req)=>{
  if(req.method!=="POST") return new Response("Method not allowed",{status:405});
  const expected=Deno.env.get("PUSH_CRON_SECRET");
  if(!expected||req.headers.get("Authorization")!==`Bearer ${expected}`) return new Response("Unauthorized",{status:401});
  try{
    const url=Deno.env.get("SUPABASE_URL")!, service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT")||"https://vibo21.github.io/vitamin-order-manager/",Deno.env.get("VAPID_PUBLIC_KEY")!,Deno.env.get("VAPID_PRIVATE_KEY")!);
    const admin=createClient(url,service), {date:today,time:nowTime}=budapestParts();
    const {data:dueReminders,error:re}=await admin.from("vom_reminders").select("id,customer_id,product_name,due_date,due_time,reminder_type,reorder_status,followup_order_id").eq("completed",false).lte("due_date",today).is("push_sent_at",null);
    if(re) throw re;
    // Reorder reminders are sent only while their cycle is pending and not linked to a follow-up order. Custom reminders keep their existing behavior.
    // Older reminders are sent as overdue immediately. Today's reminders wait for their selected Budapest time (09:00 fallback).
    const reminders=(dueReminders||[]).filter(reminder=>(reminder.reminder_type!=="reorder"||(reminder.reorder_status==="pending"&&!reminder.followup_order_id))&&(reminder.due_date<today||String(reminder.due_time||"09:00").slice(0,5)<=nowTime));
    const {data:subs,error:se}=await admin.from("vom_push_subscriptions").select("endpoint,subscription");
    if(se) throw se;
    if(!subs?.length||!reminders.length) return Response.json({ok:true,date:today,time:nowTime,reminders:reminders.length,subscriptions:subs?.length||0,sent:0});
    const customerIds=[...new Set(reminders.map(reminder=>reminder.customer_id).filter(Boolean))];
    const {data:customers,error:ce}=customerIds.length?await admin.from("vom_customers").select("id,name").in("id",customerIds):{data:[],error:null};
    if(ce) throw ce;
    const customerNames=new Map((customers||[]).map(customer=>[customer.id,customer.name]));
    let sent=0,removed=0;
    for(const reminder of reminders){
      const customerName=customerNames.get(reminder.customer_id)||"Ügyfél";
      const productName=reminder.product_name||"Újrarendelés";
      const targetUrl=`https://vibo21.github.io/vitamin-order-manager/?reminder=${encodeURIComponent(reminder.id)}`;
      const payload=JSON.stringify({title:"Vitamin rendelés esedékes",body:`${customerName} – ${productName} – esedékesség: ${reminder.due_date}`,url:targetUrl,tag:`vom-reminder-${reminder.id}`});
      let delivered=0;
      for(const row of subs){
        try{await webpush.sendNotification(row.subscription,payload,{TTL:86400});delivered++;}
        catch(e){const err=e as {statusCode?:number;body?:string};const status=err.statusCode;let reason="";try{reason=JSON.parse(err.body||"{}").reason||"";}catch{}if(status===404||status===410||(status===400&&reason==="VapidPkHashMismatch")){const {error:deleteError}=await admin.from("vom_push_subscriptions").delete().eq("endpoint",row.endpoint);if(deleteError)console.error("Could not remove invalid push subscription:",deleteError);else removed++;}else console.error("Push delivery failed:",status,reason,e);}
      }
      if(delivered>0){const {error}=await admin.from("vom_reminders").update({push_sent_at:new Date().toISOString()}).eq("id",reminder.id);if(error)throw error;sent++;}
    }
    return Response.json({ok:true,date:today,time:nowTime,reminders:reminders.length,sent,removed});
  }catch(e){console.error("send-reminders:",e);return Response.json({error:e instanceof Error?e.message:"Unexpected error"},{status:500});}
});
