# Vitamin Order Manager

A mobilon (iPhone/iPad) és asztali böngészőben használható, Supabase-alapú rendeléskövető webalkalmazás.

## Fájlok
- `index.html` – alkalmazásfelület és működés
- `supabase-setup.sql` – az alkalmazás adatbázistáblái és hozzáférési szabályai

## Telepítés
1. Futtasd le a `supabase-setup.sql` teljes tartalmát a Supabase SQL Editorban.
2. Az `index.html` fájlban cseréld ki a `SUPABASE_URL` és `SUPABASE_ANON_KEY` értékét a saját Project URL-re és Publishable key-re.
3. Töltsd fel a fájlokat GitHubra, majd telepítsd statikus webalkalmazásként (például Vercelre).

A csomag külön `vom_` előtagú táblákat használ, ezért nem módosítja a korábban létrehozott táblákat. Minden bejelentkezett Supabase-felhasználó közös csapatadatokat lát; a csapattagok fiókjait a Supabase Authentication felületén lehet kezelni.

Az esedékes emlékeztetőket az alkalmazás megnyitásakor ellenőrzi, és engedélyezés esetén böngészős értesítést is kér. Háttérben, bezárt böngésző mellett küldött push- és e-mail-értesítés külön szerveroldali beállítást igényel, ez még nincs bekapcsolva.

## Háttérben érkező push értesítések

A projekt tartalmazza a Web Push kliensoldali és Supabase Edge Function alapjait:
- `manifest.json`, `sw.js`, `icon.svg` – telepíthető webalkalmazás és értesítések megjelenítése
- `supabase/functions/register-push-subscription` – bejelentkezett eszköz feliratkoztatása
- `supabase/functions/send-reminders` – esedékes emlékeztetők kiküldése
- `supabase/push-notifications-setup.sql` – adatbázis, RLS és napi ütemezés

A teljes bekapcsoláshoz telepíteni kell a két Edge Functiont, be kell állítani a VAPID és cron titkokat a Supabase Edge Function Secrets felületén, majd egyszer le kell futtatni a `supabase/push-notifications-setup.sql` fájlt a Supabase SQL Editorban. A telepítéshez a GitHub Actions `Deploy Supabase Edge Functions` kézi workflow-ja használható a `SUPABASE_ACCESS_TOKEN` és `SUPABASE_PROJECT_ID` repository secret beállítása után.
