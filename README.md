# Vitamin Order Manager

A mobilon (iPhone/iPad) és asztali böngészőben használható, Supabase-alapú rendeléskövető webalkalmazás.

## Fájlok
- `index.html` – alkalmazásfelület és működés
- `supabase-setup.sql` – az alkalmazás alap táblái és tulajdonosi RLS-szabályai
- `supabase/migrations/` – verziózott adatbázis-módosítások
- `supabase/functions/` – háttérben futó Supabase Edge Functionök

## Új Supabase-projekt telepítése

1. Hozd létre a Supabase-projektet, és regisztráld az első felhasználót az Authentication felületen.
2. Másold ki ennek a felhasználónak az Auth User ID értékét.
3. A `supabase-setup.sql` fájlban keresd meg az `owner_placeholder constant uuid := '00000000-0000-0000-0000-000000000000';` sort, és az UUID-t cseréld le erre az Auth User ID-ra. Ha ez kimarad, a telepítő most már hibaüzenettel leáll.
4. Futtasd le a `supabase-setup.sql` teljes tartalmát a Supabase SQL Editorban.
5. Futtasd le a `supabase/migrations/202612110001_atomic_order_save_functions.sql` fájlt. Ez telepíti a rendelés, az új ügyfél és az új termék tranzakciós mentéséhez szükséges RPC-függvényeket. Ezután futtasd le a `supabase/migrations/202612110002_add_order_item_settlement_type_check.sql` fájlt is az elszámolási módok adatbázis-szintű ellenőrzéséhez. Végül futtasd le a `supabase/migrations/202612110004_restore_new_order_status.sql` fájlt is, amely biztosítja, hogy az új rendelések alapértelmezett státusza `Új` maradjon.
6. Az `index.html` fájlban állítsd be a saját `SUPABASE_URL` és `SUPABASE_ANON_KEY` értékeidet.
7. Töltsd fel az alkalmazás fájljait a tárhelyedre, majd nyisd meg a webalkalmazást.

A `supabase-setup.sql` tulajdonosi hozzáférést állít be: az adatokat csak a megadott Auth User ID-val bejelentkezett felhasználó érheti el. A push-előfizetések minden felhasználónál saját fiókhoz kötöttek. Új csapattagok hozzáadása jelenleg nem ad automatikusan hozzáférést a tulajdonosi adatokhoz.

**Fontos:** a `supabase-setup.sql` új projekt kezdeti telepítésére szolgál, nem napi migrációs fájl. Meglévő éles adatbázison ne futtasd le rutinszerűen; a módosításokat a verziózott migrációkon keresztül végezd.

## Háttérben érkező push értesítések

A projekt Web Push támogatást tartalmaz:
- `manifest.json`, `sw.js`, `icon.svg` – telepíthető webalkalmazás és értesítések megjelenítése
- `supabase/functions/register-push-subscription` – bejelentkezett eszköz feliratkoztatása
- `supabase/functions/send-reminders` – esedékes emlékeztetők kiküldése
- `supabase/push-notifications-setup.sql` – push-előfizetési tábla, RLS és ütemezés

A push értesítések működéséhez telepíteni kell a két Edge Functiont, be kell állítani a szükséges VAPID- és cron titkokat a Supabase Edge Function Secrets felületén, A `supabase/push-notifications-setup.sql` futtatása előtt cseréld le benne a Supabase Project URL és a PUSH_CRON_SECRET helykitöltőit a saját projekted adataira. A script percenkénti cron feladatot hoz létre, ezért csak az adott projekt első push-beállításakor futtasd, ne rutinfrissítésként. A telepítéshez a GitHub Actions `Deploy Supabase Edge Functions` kézi workflow-ja használható a `SUPABASE_ACCESS_TOKEN` és `SUPABASE_PROJECT_ID` repository secret beállítása után.

<!-- Playwright authenticated test trigger: 2026-12-12 -->

<!-- Trigger Playwright diagnostic run 2026-12-12 -->
