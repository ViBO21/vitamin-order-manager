# VOM izolált tesztkörnyezet

Ez az ág kizárólag a különálló `vitamin-order-manager-test` Supabase projekthez kapcsolódik (`ocfktmzyriqbgckhnnji`). A webshop, a termékadatlap és mindkét adminfelület teszt-adatbázist használ; az éles Supabase projekt nincs a frontendhez kötve.

## Preview elérések

- Az aktuális izolált webshop Preview a Draft PR #2 legfrissebb, READY „Vercel – vitamin-order-manager-shop-preview” ellenőrzéséből nyitható meg. Minden branch-commit új Preview domaint hozhat létre; a korábbi domainek az előző commitot szolgálják ki.
- **Webshop admin / rendelések útvonala:** `/shop-admin.html`

A Preview gyökere és az `/index.html` szándékosan a webshopra irányít át. A belső VOM alkalmazás `index.html`-je ezért nem a Preview admin belépési útvonala. A külön `shop-admin.html` közvetlenül elérhető, HTTP 200 választ ad, a teszt Supabase projektet használja, és a rendeléseket a `vom_shop_reservations` valamint a hozzá kapcsolt tételek lekérdezésével tölti be.

### Admin belépés és a rendelés megkeresése

1. Nyisd meg a fenti **Webshop admin / rendelések** linket.
2. A VOM teszt tulajdonosi fiókkal lépj be e-mail-cím és jelszó használatával. A teszt tulajdonosi fiók belépési adatai a GitHub Actions titkos változóiban vannak kezelve; az e-mail-cím és a jelszó nincs a repóban vagy ebben a leírásban.
3. A **Beérkezett rendelések** részen a keresőbe írd be: `VOM-A489B96563`.
4. A rendelés kártyáján ellenőrizd az időpontot, a vevői adatokat, a tételeket és a státuszt. Pusztán megtekintéshez ne változtasd meg a státusz legördülő mezőjét, és ne kattints a **Státusz mentése** gombra.

A 2026-12-27-i tesztvásárlás a tesztadatbázisban ellenőrizve:
- Rendelési kód: `VOM-A489B96563`
- Időpont: 2026-12-27 00:45:45 (Europe/Madrid)
- Státusz: `Új`
- Átvétel: személyes átvétel
- Tétel: `TESZT – Magnézium 375 mg`, 90 tabletta, 1 db, 3 500 Ft
- A rekord és a hozzá tartozó tétel olvasással ellenőrizve; státuszát nem módosítottuk.

## Helyi tesztelés

1. Klónozd ezt az ágat:

   ```bash
   git clone --branch test/shop-checkout-isolated https://github.com/ViBO21/vitamin-order-manager.git
   cd vitamin-order-manager
   ```

2. Indíts statikus helyi szervert a projekt gyökeréből:

   ```bash
   python3 -m http.server 8000
   ```

3. Nyisd meg:
   - Webshop: http://localhost:8000/shop.html
   - Termékadatlap: http://localhost:8000/product.html?id=ee6420f3-87cb-4d6b-a6c5-9a5656252945
   - Fő VOM admin: http://localhost:8000/index.html
   - Webshop-rendelés admin: http://localhost:8000/shop-admin.html

A webshopon és az adminoldalakon látható **TESZT KÖRNYEZET** feliratnak meg kell jelennie. A tesztkatalógusban szintetikus termékek vannak (C-vitamin, Magnézium, Whey Protein). Valódi vásárlói adatot ne adj meg.

## Tesztértesítés és valódi Web Push

A rendelés után lefutó teszt trigger és a `notify-new-shop-reservation-test` Edge Function kizárólag `@example.invalid` vevői e-maillel dolgozik, és csak szimulált eseményt rögzít a `vom_shop_push_test_events` táblába. Nem küld valódi e-mailt vagy Web Push üzenetet.

A valódi, eszközre küldött Web Push külön tesztútvonala is elő van készítve:
- külön teszt VAPID publikus/privát kulcs és subject van a teszt Supabase Vaultban;
- a VAPID publikus kulcs egyezik az adminoldal tesztkulcsával;
- a `register-push-subscription-test` és `send-test-web-push` Edge Function aktív a tesztprojektben;
- a küldés kizárólag az adott bejelentkezett teszt tulajdonos aktuális eszköz-előfizetésére irányul.

A tesztprojektben jelenleg nincs regisztrált eszköz-előfizetés. Saját eszközön:
1. Jelentkezz be a teszt VOM-fiókkal a fenti adminoldalon.
2. A **Web Push teszt** panelen kattints az **Értesítések engedélyezése ezen az eszközön** gombra, majd engedélyezd az értesítéseket.
3. Sikeres regisztráció után kattints külön a **Teszt push küldése** gombra.
4. A böngészőnek meg kell jelenítenie a `VOM tesztértesítés` értesítést. Az értesítés a teszt-admin oldalra mutat.

A GitHub Actions Chromium runnerén a böngésző `Notification.permission=granted` mellett is visszautasította a `PushManager.subscribe()` műveletet `Registration failed - permission denied` hibával. Ez a valódi Web Push CI-próbát kihagyottként jelöli; nem számít kézbesítési sikernek. Interaktív eszközön kell végigpróbálni.

## Tesztfuttatás

GitHub Actions Playwright workflow:
https://github.com/ViBO21/vitamin-order-manager/actions/workflows/playwright.yml

A workflow ellenőrzi a checkoutot, a terméklistázást/keresést, az admin rendeléslistát és státuszkezelést, a termékértesítéseket, a service worker működését, valamint a parser- és árfolyam-parser regressziókat. A valódi push próba külön lépés; a CI-böngésző korlátozása miatt jelenleg skipelt, nem sikeresként jelentett.
