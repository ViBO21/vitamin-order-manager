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
