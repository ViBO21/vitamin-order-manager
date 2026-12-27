import { createClient } from "npm:@supabase/supabase-js@2";
import { extractSupplierSections, isPageChromeDescription, isRejectedSupplierContent, isValidSupplierDescription } from "../_shared/supplier-details.ts";
import webpush from "npm:web-push@3.6.7";

const SHOP = "https://www.termeszetes.com";
const SHOP_HOST = "www.termeszetes.com";
const VNS = "https://vitaminsandshakes.com";
const BATCH = 250;
const INTERLEAVE_BUCKETS = 100;
const PAGE_SIZE = 250;
const cors = { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, apikey, content-type", "Access-Control-Allow-Methods":"POST, OPTIONS" };
const json = (v: unknown, status=200) => new Response(JSON.stringify(v), {status,headers:{...cors,"Content-Type":"application/json"}});
const now = () => new Date().toISOString();
function allowedShopUrl(v:string){try{const u=new URL(v);return u.protocol==="https:"&&u.hostname===SHOP_HOST&&!u.username&&!u.password}catch{return false}}
function xmlDecode(v:string){return v.replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&apos;/g,"'")}
async function readVnsProductPage(url:string,max:number){
 const requested=new URL(url);
 if(requested.protocol!=="https:"||!["vitaminsandshakes.com","www.vitaminsandshakes.com"].includes(requested.hostname))throw new Error("Untrusted V&S product URL");
 const r=await fetch(requested.href,{headers:{"User-Agent":"VOM-Catalog-Monitor/1.0",Accept:"text/html"},redirect:"follow",signal:AbortSignal.timeout(15000)});
 const finalUrl=new URL(r.url);
 if(!r.ok)throw new Error("V&S product page HTTP "+r.status);
 if(finalUrl.protocol!=="https:"||!["vitaminsandshakes.com","www.vitaminsandshakes.com"].includes(finalUrl.hostname))throw new Error("V&S product page redirected outside the supplier domain");
 const b=new Uint8Array(await r.arrayBuffer());if(b.byteLength>max)throw new Error("V&S product page too large");
 return new TextDecoder().decode(b);
}
async function readLimited(url:string,max:number,accept:string){
 const r=await fetch(url,{headers:{"User-Agent":"VOM-Catalog-Monitor/1.0",Accept:accept},redirect:"error",signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw new Error("HTTP "+r.status+" "+url);
 const b=new Uint8Array(await r.arrayBuffer());if(b.byteLength>max)throw new Error("Source too large");
 if(url.endsWith(".gz")||/application\/(x-)?gzip/i.test(r.headers.get("content-type")||"")){
  const out=await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  if(out.byteLength>max)throw new Error("Decompressed source too large");return new TextDecoder().decode(out);
 }
 return new TextDecoder().decode(b);
}
async function publicListedProductUrls(sitemapUrls:string[]){
 const seedCategories=[...new Set([...sitemapUrls.filter(u=>/\/(?:sct|spl)\//i.test(new URL(u).pathname)),SHOP+"/en/sct/0/",SHOP+"/sct/0/",SHOP+"/"])];
 const categorySet=new Set(seedCategories);
 const home=await readLimited(SHOP+"/",2_000_000,"text/html");
 const homeImageHrefs=new Set<string>();
 for(const match of home.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)){if(/<img\b/i.test(match[2])){try{homeImageHrefs.add(new URL(match[1].replace(/&amp;/g,"&"),SHOP).href)}catch{}}}
 const homeAnchors=[...home.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
 for(const match of homeAnchors){
  const href=match[1].replace(/&amp;/g,"&"),inner=match[2];
  if(/<img\b/i.test(inner))continue;
 try{if(homeImageHrefs.has(new URL(href,SHOP).href))continue}catch{}
  const label=inner.replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/\s+/g," ").trim();
  if(!label)continue;
  try{const u=new URL(href,SHOP);if(!allowedShopUrl(u.href)||u.pathname==="/"||/\.(?:jpg|jpeg|png|gif|webp|svg|pdf|zip|xml)$/i.test(u.pathname)||/\/(?:cart|login|register|account|checkout|search|blog|news)(?:\/|$)/i.test(u.pathname))continue;categorySet.add(u.href)}catch{}
 }
 const queue=[...categorySet],seen=new Set<string>(),products=new Set<string>();
 let failed=0,truncated=false;
 while(queue.length&&seen.size<1000){
  const batch=queue.splice(0,8);
  const pages=await Promise.all(batch.map(async url=>{if(seen.has(url))return null;seen.add(url);try{return {url,html:await readLimited(url,2_000_000,"text/html")}}catch{return {url,html:null}}}));
  for(const page of pages){
   if(!page)continue;if(!page.html){failed++;continue}
   const anchors=[...page.html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map(m=>({raw:m[1].replace(/&amp;/g,"&"),inner:m[2]}));
   const counts=new Map<string,number>();
   for(const a of anchors){try{const u=new URL(a.raw,page.url);if(allowedShopUrl(u.href))counts.set(u.href,(counts.get(u.href)||0)+1)}catch{}}
   for(const a of anchors){if(!/<img\b/i.test(a.inner))continue;try{const u=new URL(a.raw,page.url);if(allowedShopUrl(u.href)&&(/\/spd\//i.test(u.pathname)||(counts.get(u.href)||0)>=2))products.add(u.href)}catch{}}
   for(const a of anchors){try{const u=new URL(a.raw,page.url);if(allowedShopUrl(u.href)&&!seen.has(u.href)&&/\/(?:sct|spl)\//i.test(u.pathname)&&!products.has(u.href)){if(queue.length<1000)queue.push(u.href);else truncated=true}}catch{}}
  }
 }
 if(queue.length>0||truncated)throw new Error("Category traversal exceeded the 1000-page safety limit; refusing to import an incomplete public catalog.");
 if(failed)throw new Error("Could not verify "+failed+" public category pages; refusing to treat unverified sitemap URLs as active.");
 if(products.size===0)throw new Error("No products were found in public category listings; refusing to treat an empty scan as a valid catalog.");
 return [...products];
}
async function allProductUrls(){
 const robots=await readLimited(SHOP+"/robots.txt",1_000_000,"text/plain,*/*").catch(()=>"");
 const maps=[...robots.matchAll(/^\s*Sitemap:\s*(https:\/\/[^\s]+)\s*$/gim)].map(x=>x[1]).filter(allowedShopUrl);
 if(!maps.length)maps.push(SHOP+"/sitemap.xml",SHOP+"/sitemap_index.xml",SHOP+"/sitemap-index.xml");
 const queue=maps.slice(0,10),seen=new Set<string>(),found:string[]=[];
 while(queue.length&&seen.size<30){
  const u=queue.shift()!;if(seen.has(u))continue;seen.add(u);
  const xml=await readLimited(u,5_000_000,"application/xml,text/xml,*/*");
  const locs=[...xml.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/gi)].map(m=>xmlDecode(m[1].trim())).filter(allowedShopUrl);
  if(/<urlset\b/i.test(xml))found.push(...locs);
  else if(/<sitemapindex\b/i.test(xml))for(const x of locs)if(!seen.has(x)&&queue.length<30)queue.push(x);
 }
 const unique=[...new Set(found)];
 const listedProducts=await publicListedProductUrls(unique);
 // UNAS sitemap ordering is not guaranteed to put product pages first.
 // Interleave equal-sized slices so each batch samples across the full sitemap,
 // while the cursor still guarantees that every URL is eventually visited.
 const bucketCount=Math.min(INTERLEAVE_BUCKETS,unique.length);
 const buckets=Array.from({length:bucketCount},(_,i)=>{
  const start=Math.floor(i*unique.length/bucketCount);
  const end=Math.floor((i+1)*unique.length/bucketCount);
  return unique.slice(start,end);
 });
 const ordered:string[]=[];
 const maxBucket=Math.max(0,...buckets.map(x=>x.length));
 for(let row=0;row<maxBucket;row++) for(const bucket of buckets) if(row<bucket.length) ordered.push(bucket[row]);
 return listedProducts;
}
function productNodes(v:unknown,out:Record<string,unknown>[]){if(!v||typeof v!=="object")return;if(Array.isArray(v)){for(const x of v)productNodes(x,out);return}const o=v as Record<string,unknown>;const t=Array.isArray(o["@type"])?o["@type"]:[o["@type"]];if(t.some(x=>String(x).toLowerCase()==="product"))out.push(o);for(const x of Object.values(o))productNodes(x,out)}
function decodeHtmlEntities(value:string):string {
 return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|#39);/gi,(entity,code:string)=>{
  const key=code.toLowerCase();
  if(key==="amp")return "&";
  if(key==="lt")return "<";
  if(key==="gt")return ">";
  if(key==="quot")return '"';
  if(key==="apos"||key==="#39")return "'";
  if(key==="nbsp")return " ";
  const numeric=key.startsWith("#x")?parseInt(key.slice(2),16):key.startsWith("#")?parseInt(key.slice(1),10):NaN;
  if(!Number.isFinite(numeric)||numeric<0||numeric>0x10ffff||(numeric>=0xd800&&numeric<=0xdfff))return entity;
  try{return String.fromCodePoint(numeric)}catch{return entity}
 });
}
const plain=(v:unknown):string|null=>typeof v==="string"&&v.trim()?decodeHtmlEntities(v.trim()):typeof v==="number"?String(v):null;
function imageUrls(v:unknown){const values=Array.isArray(v)?v:[v];const out:string[]=[];for(const x of values){const s=typeof x==="string"?x:x&&typeof x==="object"?(x as Record<string,unknown>).url:null;if(typeof s!=="string")continue;try{const u=new URL(s,SHOP);if(u.protocol==="https:"&&!out.includes(u.href))out.push(u.href)}catch{}}return out.slice(0,12)}
function imageUrl(v:unknown){return imageUrls(v)[0]??null}
async function inspectTerme(url:string){
 const html=await readLimited(url,1_500_000,"text/html"),nodes:Record<string,unknown>[]=[];
 for(const m of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){try{productNodes(JSON.parse(m[1].trim()),nodes)}catch{}}
 if(nodes.length===0)throw new Error("No Product structured data found on the publicly listed product page; refusing an incomplete catalog scan.");
 const out:Record<string,unknown>[]=[];
 for(const p of nodes){
  const ov=p.offers,offer=(Array.isArray(ov)?ov[0]:ov)||{} as Record<string,unknown>;
  const o=offer as Record<string,unknown>,price=Number(o.price??o.lowPrice??NaN),currency=String(o.priceCurrency??"").toUpperCase();
  const brand=p.brand&&typeof p.brand==="object"?plain((p.brand as Record<string,unknown>).name):plain(p.brand);
  // Vitalbulk is sourced exclusively from Vitamins & Shakes, never from Természetes.com.
  if((brand||"").trim().toLocaleLowerCase("en-US")==="vitalbulk")continue;
  const sku=plain(p.sku)??plain(p.productID)??plain(p.mpn);
  const name=plain(p.name);if(!name||!sku)throw new Error("A publicly listed product has no valid SKU/productID/MPN; refusing an incomplete catalog scan.");
  const src=plain(o.url)??url,valid=Number.isFinite(price)&&price>0&&currency==="HUF";
  const safeSource=(()=>{try{const u=new URL(src,SHOP);return allowedShopUrl(u.href)?u.href:url}catch{return url}})();
  out.push({supplier:"termeszetes",supplier_product_id:sku,source_url:safeSource,name,brand,description:plain(p.description),image_url:imageUrl(p.image),image_urls:imageUrls(p.image),category:plain(o.category)??plain(p.category),variant:"",supplier_price:valid?price:0,supplier_currency:"HUF",customer_price:valid?Math.round(price*.9*100)/100:0,customer_currency:"HUF",settlement_type:"commission",active:valid,catalog_status:valid?"ready":"needs_review",catalog_issue:valid?null:"Hiányzó, nulla vagy nem HUF forrásár",last_synced_at:now(),updated_at:now()});
 }
 if(out.length===0)throw new Error("No importable product records were extracted from the publicly listed product page; refusing an incomplete catalog scan.");
 return out;
}
async function scanTerme(admin:any,cursor:number,baselineComplete:boolean){
 const urls=await allProductUrls(),slice=urls.slice(cursor,cursor+BATCH),all:Record<string,unknown>[]=[];let errors=0;
 for(let i=0;i<slice.length;i+=8){
  const chunk=slice.slice(i,i+8),res=await Promise.all(chunk.map(async u=>{try{return await inspectTerme(u)}catch(e){errors++;return []}}));
  all.push(...res.flat());
 }
 // If any page failed, keep the cursor at the start of this batch so the
 // next scheduled run retries the entire batch. Successful upserts are idempotent.
 const next=cursor+slice.length;
 const retryBatch=errors>0;
 const nextCursor=retryBatch?cursor:next;
 const done=!retryBatch&&next>=urls.length;
 await upsertProducts(admin,all,baselineComplete);
 // Hide previously imported Természetes Vitalbulk rows; V&S remains the sole source.
 const {error:vitalbulkError}=await admin.from("vom_shop_products").update({active:false,catalog_status:"needs_review",catalog_issue:"Vitalbulk termék – kizárólag a Vitamins & Shakes forrásból jeleníthető meg",updated_at:now()}).eq("supplier","termeszetes").ilike("brand","vitalbulk");
 if(vitalbulkError)throw vitalbulkError;
 if(done&&!baselineComplete)await admin.from("vom_shop_product_notifications").update({push_sent_at:now(),read_at:now()}).eq("supplier","termeszetes").is("push_sent_at",null);
 const {error:stateError}=await admin.from("vom_shop_catalog_sync_state").update({cursor_value:done?0:nextCursor,last_started_at:now(),last_completed_at:done?now():null,baseline_complete:baselineComplete||done,last_error:errors?errors+" product pages failed; batch will retry":null,updated_at:now()}).eq("supplier","termeszetes");
 if(stateError)throw stateError;
 return {supplier:"termeszetes",totalUrls:urls.length,scanned:slice.length,products:all.length,nextCursor:done?0:nextCursor,done,errors,retryingBatch:retryBatch};
}
function htmlText(v:string){return v.replace(/<script\b[\s\S]*?<\/script>/gi," ").replace(/<style\b[\s\S]*?<\/style>/gi," ").replace(/<br\s*\/?\s*>/gi,"\n").replace(/<\/(?:p|div|li|tr|h[1-6])\s*>/gi,"\n").replace(/<[^>]+>/g," ").replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/&quot;/gi,'"').replace(/&#39;/gi,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/[ \t]+/g," ").replace(/\n\s*\n+/g,"\n").trim()}
function extractVnsDescription(html:string,shortDescription:string|null){
 // Keep the supplier's original HTML structure so product.html can render real tabs,
 // lists and tables. Never flatten headings or invent missing sections.
 const extracted=extractSupplierSections(html);
 if(extracted)return extracted;
 if(isRejectedSupplierContent(html)||isRejectedSupplierContent(shortDescription)||isPageChromeDescription(shortDescription))return null;
 return shortDescription?.trim()||null;
}
async function scanVns(admin:any,cursor:number,baselineComplete:boolean){
 const page=cursor||1,all:Record<string,unknown>[]=[];let next=page,done=false,detailFetches=0;
 for(let i=0;i<5;i++,next++){
  const u=new URL("/products.json",VNS);u.searchParams.set("limit",String(PAGE_SIZE));u.searchParams.set("page",String(next));
  const r=await fetch(u,{headers:{Accept:"application/json","User-Agent":"VOM-Catalog-Monitor/1.0"},redirect:"error",signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw new Error("V&S feed HTTP "+r.status);
  const data=await r.json();if(!Array.isArray(data?.products))throw new Error("Shopify products feed unavailable");
  const source=data.products as Record<string,unknown>[];if(!source.length){done=true;break}
  for(const p of source){
   const variants=Array.isArray(p.variants)?p.variants as Record<string,unknown>[]:[];
   const images=Array.isArray(p.images)?p.images as Record<string,unknown>[]:[];
   const gallery=images.map(x=>typeof x.src==="string"?x.src:null).filter((x):x is string=>!!x).slice(0,12);const image=gallery[0]??null;const handle=typeof p.handle==="string"?p.handle:"";let fullDescription=typeof p.body_html==="string"?p.body_html:null;if(handle&&detailFetches<8){detailFetches++;try{const page=await readVnsProductPage(VNS+"/products/"+encodeURIComponent(handle),2_500_000);fullDescription=extractVnsDescription(page,fullDescription)}catch(e){console.error("V&S detail extraction failed",handle,e)}}
   const title=typeof p.title==="string"?p.title.trim():"";
   if(!title||!handle)continue;
   for(const v of variants){
    const id=String(v.sku||v.id||p.id||handle),price=Number(v.price),valid=Number.isFinite(price)&&price>0,internalPriceTier=/(?:-|_)(?:DE|MG)$/i.test(id);
    const opts=[v.option1,v.option2,v.option3].filter(x=>typeof x==="string"&&x.trim()&&x!=="Default Title");
    const fixedHufPrice=id==="VT-30DP"?115000:null;
    all.push({supplier:"vitaminsandshakes",supplier_product_id:id,source_url:VNS+"/products/"+encodeURIComponent(handle),name:title,brand:typeof p.vendor==="string"?p.vendor:null,description:fullDescription?fullDescription.trim():null,image_url:image,image_urls:gallery,category:typeof p.product_type==="string"?p.product_type:null,variant:opts.join(" / "),supplier_price:valid?price:0,supplier_currency:"EUR",customer_price:fixedHufPrice??(valid?price:0),customer_currency:fixedHufPrice!==null?"HUF":"EUR",eur_huf_rate:null,settlement_type:"purchase",active:valid&&!internalPriceTier,catalog_status:valid?"ready":"needs_review",catalog_issue:internalPriceTier?"Belső DE/MG árkód – nem jeleníthető meg a webshopban":valid?null:"Hiányzó vagy nulla EUR forrásár",last_synced_at:now(),updated_at:now()});
   }
  }
  if(source.length<PAGE_SIZE){done=true;next++;break}
 }
 await upsertProducts(admin,all);
 const {error:stateError}=await admin.from("vom_shop_catalog_sync_state").update({cursor_value:done?0:next,last_started_at:now(),last_completed_at:done?now():null,baseline_complete:baselineComplete||done,last_error:null,updated_at:now()}).eq("supplier","vitaminsandshakes");
 if(stateError)throw stateError;
 return {supplier:"vitaminsandshakes",scannedPages:next-page,products:all.length,nextCursor:done?0:next,done};
}
function diagnoseVnsPage(html:string){
 const title=html.match(/<title[^>]*>([\\s\\S]*?)<\\/title>/i)?.[1]?.replace(/<[^>]*>/g," ").replace(/\\s+/g," ").trim().slice(0,120)??null;
 return {
  title,
  hasProductAccordion:/product__accordion/i.test(html),
  collapsibleRows:(html.match(/<collapsible-row\\b/gi)||[]).length,
  detailsElements:(html.match(/<details\\b/gi)||[]).length,
  accordionPanels:(html.match(/accordion__content|collapsible__content/gi)||[]).length,
  hasProductDetails:/Product Details/i.test(html),
  hasIngredients:/Ingredients\\s*(?:&|and)\\s*Allergens/i.test(html),
  hasHowToUse:/How\\s+to\\s+use/i.test(html),
  hasLocksmith:/Locksmith\\.jsonTag/i.test(html),
  hasProtectedMessage:/This content is protected|customer account to continue/i.test(html),
  hasSkipToContent:/Skip to content/i.test(html)
 };
}
async function enrichVnsDescriptions(admin:any){
 const rows:any[]=[];const pageSize=500;
 for(let offset=0;;offset+=pageSize){
  const {data,error}=await admin.from("vom_shop_products").select("supplier_product_id,source_url,description").eq("supplier","vitaminsandshakes").eq("active",true).order("last_synced_at",{ascending:false}).range(offset,offset+pageSize-1);
  if(error)throw error;
  rows.push(...(data||[]));
  if(!data||data.length<pageSize)break;
 }
 const byUrl=new Map<string,string|null>();
 const priorityUrls = new Set([VNS+"/products/personal-vitamin-kit-30-days",VNS+"/products/personal-vitamin-kit-30-days-1",VNS+"/products/personal-vitamin-kit-30-days-2",VNS+"/products/all-blend-oil"]);
 for(const row of rows){const url=String(row.source_url||"");const desc=String(row.description||"").trim();if(!url||(desc&&isValidSupplierDescription(desc)))continue;if(!desc&&!priorityUrls.has(url))continue;if(!byUrl.has(url))byUrl.set(url,desc||null)}
 // Rotate the batch on every 15-minute slot. A failed or unrecognized page
 // therefore cannot pin enrichment to the same first eight URLs forever.
 const entries=[...byUrl.entries()];
 // Retry the known products with empty descriptions on every enrichment pass.
 const priority=entries.filter(([url])=>priorityUrls.has(url));
 const remaining=entries.filter(([url])=>!priorityUrls.has(url));
 const slot=Math.floor(Date.now()/(2*60*1000));
 const batchSize=12;
 const concurrency=6;
 const rotating=remaining.length?Array.from({length:Math.min(Math.max(0,batchSize-priority.length),remaining.length)},(_,i)=>remaining[(slot*Math.max(0,batchSize-priority.length)+i)%remaining.length]):[];
 const targets=[...priority,...rotating];
 let updated=0,cleared=0,failed=0,unrecognized=0;const diagnostics:any[]=[];
 for(let i=0;i<targets.length;i+=concurrency){
  const chunk=targets.slice(i,i+concurrency);
  const outcomes=await Promise.all(chunk.map(async([url,shortDescription])=>{
   try{
    const page=await readVnsProductPage(url,2_500_000);
    const full=extractVnsDescription(page,shortDescription);
    if(isValidSupplierDescription(full)){
     const {error:updateError}=await admin.from("vom_shop_products").update({description:full,updated_at:now()}).eq("supplier","vitaminsandshakes").eq("source_url",url);
     if(updateError)throw updateError;
     return "updated";
    }
    if(isRejectedSupplierContent(shortDescription)||isPageChromeDescription(shortDescription)){
     const {error:clearError}=await admin.from("vom_shop_products").update({description:null,updated_at:now()}).eq("supplier","vitaminsandshakes").eq("source_url",url);
     if(clearError)throw clearError;
     return "cleared";
    }
    diagnostics.push({url,...diagnoseVnsPage(page)});
    return "unrecognized";
   }catch(e){console.error("V&S description enrichment failed",url,e);return "failed"}
  }));
  for(const outcome of outcomes){if(outcome==="updated")updated++;else if(outcome==="cleared")cleared++;else if(outcome==="unrecognized")unrecognized++;else failed++}
 }
 return {scannedRows:rows.length,remainingUrls:entries.length,rotationStart:start,checked:targets.length,concurrency,updated,cleared,unrecognized,failed,diagnostics:diagnostics.slice(0,6)};
}
async function sendNewProductPush(admin:any,supplier:string,ids?:string[]){

 const publicKey=Deno.env.get("VAPID_PUBLIC_KEY"),privateKey=Deno.env.get("VAPID_PRIVATE_KEY");
 if(!publicKey||!privateKey)return;
 webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT")||"https://vibo21.github.io/vitamin-order-manager/",publicKey,privateKey);
 const {data:subs,error:se}=await admin.from("vom_push_subscriptions").select("endpoint,subscription");
 if(se)throw se;if(!subs?.length)return;
 let pendingQuery=admin.from("vom_shop_product_notifications").select("id,product_name").eq("supplier",supplier).is("push_sent_at",null);
 if(ids?.length)pendingQuery=pendingQuery.in("supplier_product_id",ids);
 const {data:rows,error}=await pendingQuery;
 if(error)throw error;if(!rows?.length)return;
 const names=rows.slice(0,3).map((x:any)=>x.product_name).filter(Boolean);
 const supplierName=supplier==="termeszetes"?"Természetes.com":"Vitamins & Shakes";
 const body=rows.length===1?names[0]:String(rows.length)+" új termék: "+names.join(", ")+(rows.length>3?"…":"");
 const payload=JSON.stringify({title:"Új termék érkezett – "+supplierName,body,url:"https://vibo21.github.io/vitamin-order-manager/shop-admin.html",tag:"vom-new-products-"+supplier});
 let delivered=0;
 for(const sub of subs){try{await webpush.sendNotification(sub.subscription,payload,{TTL:86400});delivered++;}catch(e){const err=e as {statusCode?:number};if(err.statusCode===404||err.statusCode===410){await admin.from("vom_push_subscriptions").delete().eq("endpoint",sub.endpoint)}else console.error("New product push failed",e)}}
 if(delivered){const rowIds=rows.map((x:any)=>x.id);const {error:updateError}=await admin.from("vom_shop_product_notifications").update({push_sent_at:now()}).in("id",rowIds);if(updateError)throw updateError}
}
async function upsertProducts(admin:any,products:Record<string,unknown>[],baselineComplete:boolean){
 if(!products.length)return;
 const ids=[...new Set(products.map(p=>String(p.supplier_product_id)))],supplier=String(products[0].supplier),existing=new Set<string>(),existingDescriptions=new Map<string,string>();
 for(let i=0;i<ids.length;i+=500){
  const {data,error}=await admin.from("vom_shop_products").select("supplier_product_id,variant,description").eq("supplier",supplier).in("supplier_product_id",ids.slice(i,i+500));
  if(error)throw error;
  for(const p of data||[]){const key=String(p.supplier_product_id)+"|"+String(p.variant||"");existing.add(key);if(p.description)existingDescriptions.set(key,String(p.description))}
 }
 const fresh=products.filter(p=>!existing.has(String(p.supplier_product_id)+"|"+String(p.variant||"")));
 const enriched=products.map(p=>{const old=existingDescriptions.get(String(p.supplier_product_id)+"|"+String(p.variant||""));const incoming=String(p.description||"");const oldIsStructured=isValidSupplierDescription(old);const incomingIsStructured=isValidSupplierDescription(incoming);const oldIsPolluted=isPageChromeDescription(old)||isRejectedSupplierContent(old);return old&&!oldIsPolluted&&(oldIsStructured&&!incomingIsStructured||old.length>incoming.length&&!incomingIsStructured)?{...p,description:old}:p});
 for(let i=0;i<enriched.length;i+=400){const {error}=await admin.from("vom_shop_products").upsert(enriched.slice(i,i+400),{onConflict:"supplier,supplier_product_id,variant"});if(error)throw error}
 if(fresh.length){
  const unique=new Map<string,Record<string,unknown>>();
  for(const p of fresh)unique.set(String(p.supplier_product_id),{supplier:p.supplier,supplier_product_id:p.supplier_product_id,product_name:p.name,source_url:p.source_url});
  const {error}=await admin.from("vom_shop_product_notifications").upsert([...unique.values()],{onConflict:"supplier,supplier_product_id",ignoreDuplicates:true});
  if(error)throw error;
  if(baselineComplete)await sendNewProductPush(admin,supplier,[...unique.keys()]);
 }
}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const secret=Deno.env.get("PUSH_CRON_SECRET");
 if(!secret||req.headers.get("Authorization")!==`Bearer ${secret}`)return json({error:"Unauthorized"},401);
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!key)return json({error:"Missing Supabase environment"},500);
 const admin=createClient(url,key);
 try{
  const {data:states,error}=await admin.from("vom_shop_catalog_sync_state").select("supplier,cursor_value,baseline_complete,last_started_at,last_completed_at");
  if(error)throw error;
  const state=new Map((states||[]).map((s:any)=>[s.supplier,s]));
  const results=[];
  const ts:any=state.get("termeszetes")||{}; const vs:any=state.get("vitaminsandshakes")||{};
  // Keep supplier pipelines independent: a Természetes public-catalog
  // traversal failure must not block the Vitamins & Shakes feed or HTML
  // description enrichment. The Természetes scanner preserves its cursor
  // when it fails, so the next scheduled run can retry it safely.
  try{
   const termeCursor=Number(ts.cursor_value||0),termeBaseline=Boolean(ts.baseline_complete);
   const termeLast=ts.last_started_at?Date.parse(String(ts.last_started_at)):0;
   const termeDue=!termeBaseline||termeCursor>0||!termeLast||Date.now()-termeLast>=24*60*60*1000;
   if(termeDue){
    // Persist the attempt time before the expensive public-category traversal.
    // A failed crawl is retried tomorrow, not on every two-minute cron tick.
    await admin.from("vom_shop_catalog_sync_state").update({last_started_at:now(),updated_at:now()}).eq("supplier","termeszetes");
    const termeResult=await scanTerme(admin,termeCursor,termeBaseline);
    results.push(termeResult);
    if(termeBaseline||termeResult.done)await sendNewProductPush(admin,"termeszetes");
   }else results.push({supplier:"termeszetes",skipped:true,reason:"Daily catalog check is not due"});
  }catch(e){
   console.error("Természetes catalog sync failed; continuing with Vitamins & Shakes",e);
   results.push({supplier:"termeszetes",ok:false,error:e instanceof Error?e.message:"Catalog sync failed"});
  }
  try{
   const vnsLast=vs.last_completed_at?Date.parse(String(vs.last_completed_at)):0;
   const vnsDue=!Boolean(vs.baseline_complete)||Number(vs.cursor_value||0)>0||!vnsLast||Date.now()-vnsLast>=30*60*1000;
   let vnsResult:any={supplier:"vitaminsandshakes",skipped:true,reason:"Feed check is not due"};
   if(vnsDue)vnsResult=await scanVns(admin,Number(vs.cursor_value||1),Boolean(vs.baseline_complete));
   results.push(vnsResult);
   results.push({supplier:"vitaminsandshakes_descriptions",...(await enrichVnsDescriptions(admin))});
   if(vnsDue&&(Boolean(vs.baseline_complete)||vnsResult.done))await sendNewProductPush(admin,"vitaminsandshakes");
  }catch(e){
   console.error("Vitamins & Shakes catalog sync failed",e);
   results.push({supplier:"vitaminsandshakes",ok:false,error:e instanceof Error?e.message:"Catalog sync failed"});
  }
  const hasFailure=results.some((r:any)=>r.ok===false||("failed" in r&&r.failed>0));
  return json({ok:!hasFailure,results,checked_at:now()},hasFailure?207:200);
 }catch(e){console.error("sync-shop-catalog",e);return json({ok:false,error:e instanceof Error?e.message:"Catalog sync failed"},500)}
});
