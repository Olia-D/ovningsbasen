# Övningsbasen

Övningar på svenska för mellanstadiet: lär dig, testa dig, blandat test.

- `index.html`, `app.js`, `style.css`: appen (statisk, GitHub Pages)
- `content/manifest.json`: ämnen och uppdrag
- `content/*.json`: ett uppdrag per fil
- `tests/walkthrough.py`: automatisk genomgång (Playwright)

## Läsåret vecka för vecka och årsprov

- Varje ämne har en karta där uppdragen ligger vecka för vecka (äldst överst), var och en med sitt eget mål, fram till årsprovet i slutet av läsåret (sommarlovet). `#/year/all` visar alla ämnen. Läsårets namn och slut står i `schoolYear` i `content/manifest.json`.
- Kartan: en rund hållplats per vecka med ett ikonbild för ämnet (fältet `icon` i `manifest.json` – sätt en passande emoji för varje nytt uppdrag). Färdiga månader viks ihop till en hållplats (tryck för att veckorna ska visas), den pågående månaden är öppen. Årsprovet ligger sist på kartan men är låst (`examOpen()` i `app.js` styr när det öppnas).
- Årsprov (per ämne och för alla ämnen) byggs automatiskt av alla provfrågor i alla uppdrag. Nya uppdrag blir med i provet av sig självt. Försöken sparas.
- **Ta aldrig bort eller byt id på färdiga uppdrag** (varken i `content/manifest.json` eller i `content/*.json`). Framsteg och årsprov bygger på dem. Nya uppdrag läggs bara till. Sätt `dueDate` så hamnar de rätt i läsåret.
- På sidan Läsåret finns "Spara kopia" och "Läs in kopia" för säkerhetskopia av framstegen (läggs ihop, tar inget bort).

## Synk mellan enheter (valfritt)

Framsteg sparas i webbläsaren. För att synka mellan enheter används Firebase Firestore (gratis Spark-plan) via REST, utan SDK:

1. Skapa ett Firebase-projekt, lägg till en webbapp och skapa en Firestore-databas.
2. Klistra in `firestore.rules` under Firestore → Rules och publicera.
3. Fyll i `projectId` och `apiKey` i `sync-config.js`.
4. I appen: 🔄 Synk → Slå på synk → öppna länken på nästa enhet.

Inga namn eller personuppgifter sparas – bara framsteg under en slumpad kod.
