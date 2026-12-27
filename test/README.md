# VOM izolált tesztkörnyezet

Ez a branch kizárólag a különálló `vitamin-order-manager-test` Supabase projekthez kapcsolódik (`ocfktmzyriqbgckhnnji`). A webshop, a termékadatlap és mindkét adminfelület teszt-adatbázist használ; az éles Supabase URL nincs bennük.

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
   - Webshop és vendég checkout: http://localhost:8000/shop.html
   - Termékadatlap: http://localhost:8000/product.html?id=ee6420f3-87cb-4d6b-a6c5-9a5656252945
   - Fő VOM admin: http://localhost:8000/index.html
   - Külön webshop-rendelés admin: http://localhost:8000/shop-admin.html

A webshopon és az adminoldalakon látható **TESZT KÖRNYEZET** feliratnak meg kell jelennie. A tesztkatalógusban csak szintetikus termékek vannak (C-vitamin, Magnézium, Whey Protein). Valódi vásárlói adatot ne adj meg.

## Tesztértesítés

A tesztprojektben külön rendelés-trigger és `notify-new-shop-reservation-test` Edge Function működik. Kizárólag `@example.invalid` vevői e-maillel indított rendeléseket naplóz egy szimulált értesítési eseményként a `vom_shop_push_test_events` táblába, címzettje `test-recipient@example.invalid`. Nem küld valódi e-mailt vagy Web Push üzenetet. A tesztprojektben nincs regisztrált push-előfizetés.

## Tesztfuttatás

A GitHub Actions Playwright workflow a négy checkout/listázási/termékoldali teszt mellett az admin státuszmentést, az értesítés olvasottra állítását és a parser regressziókat is ellenőrzi:
https://github.com/ViBO21/vitamin-order-manager/actions/workflows/playwright.yml

Ez a branch previewként nem publikálódik a production Pages útvonalra. A helyi teszteléshez a fenti statikus szerver vagy a letölthető CI preview-csomag használható.

## Preview webshop-admin

A Preview-ban a gyökér és az `/index.html` szándékosan a webshopra irányít. A webshop-rendelések külön adminoldala közvetlenül itt nyílik meg:

`https://vitamin-order-manager-shop-preview-c1h0pi408-adamnemes21-7464.vercel.app/shop-admin.html`

A bejelentkezés a Supabase Auth tesztfelhasználó e-mail/jelszó párosával történik. Sikeres belépés után a **Beérkezett rendelések** rész listázza a rendeléseket; a keresőbe beírható a rendelési kód. A státusz legördülő mezője menthető, ezért ellenőrzés közben ne változtass státuszt, ha csak megtekintés a cél.

A tesztág legfrissebb `shop-admin.html` fájljában külön **Web Push teszt** panel van. Az **Értesítések engedélyezése ezen az eszközön** gomb a böngésző engedélykérését és teszt-előfizetését indítja; a **Teszt push küldése** külön kattintással küld próbaüzenetet. A küldő végpont kizárólag a kiválasztott, teszt tulajdonosi fiókhoz tartozó eszköz-végpontra küld, a Vaultban tárolt elkülönített teszt VAPID-kulcspárral. **A Nemes által megadott, jelenleg READY Preview build még a korábbi 31b118d commitot futtatja: az admin rendeléslistája azon elérhető, de az új Web Push tesztpanel még nincs rajta.** Az új panel a branch része; friss Preview deployment szükséges hozzá, amelyet a jelenlegi 24 órás Vercel Preview deployment-keret telítettsége miatt most nem indítottunk.
