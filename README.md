# TC Boden – Uppföljningsplattform

Webbplats för TC Boden med bedömningsstöd för elever, individuell uppföljning av personal, instruktörspanel med planering och administratörsverktyg. Koden ligger på GitHub. Netlify bygger Next.js-appen, kör API:t och de schemalagda funktionerna och tillhandahåller Postgres-databasen.

Vad som har ändrats och när står i [CHANGELOG.md](CHANGELOG.md).

## Innehåll

| Del | Vad den gör |
|---|---|
| **Elever** | Bedömning av moment (System E2, System M, Övrigt), KP1, KP2 och Examen. Utskrift och PDF i samma format som säkerhetskopian. |
| **Personal** | Individuell uppföljning. En rullista med Operativ och scenarierna. Överst i varje bedömning visas en ruta med Bedömning (fylls i automatiskt), Datum, Ansvarig och Operativ sträcka eller Script, därefter **Obligatoriska ämnen**, gemensamma för alla bedömningar under året: nyheter och prov (System H, System M, Lokalt, med omprov) och Ämnen till chef. Scenarier bedöms med poäng per delmoment eller med en helhetsbedömning per moment där delmomenten bockas av. Utskriften samlar alla bedömningar under året i en PDF med de obligatoriska ämnena överst. |
| **Bedömningsunderlag** | Redigering av moment för elever och personal. För personal: **Obligatoriska ämnen** (Ämnen till chef) och **Scenario/Moment** med Operativ och scenarierna. Vid nytt scenario väljs bedömningstyp. Operativ och scenarier kan döljas så att de inte erbjuds vid nya bedömningar. |
| **Instruktörspanel** | Översikt, Planering, Anslagstavla, Anteckningar, Att göra, Grundschema, Introduktion och Påminnelser. |
| **Planeringsappen** | Installerbar mobilvy av planeringen på `/planering-app`, se [docs/planering-app.md](docs/planering-app.md). |
| **Administratörsverktyg** | Användare, rollförhandsvisning, modulåtkomst, databasstatus, aktivitetslogg, notiser, planeringsinställningar och säkerhetskopiering. |

Påminnelsen **IU 4-mån** skapas automatiskt när en elev med godkänd examination flyttas till Personal.

## Driftsättning

1. Repositoryt är kopplat till Netlify. En ändring i `main` driftsätter den riktiga sajten. Varje pull request får en testversion (Deploy Preview).
2. Netlify använder Node 22 och `npm run build` från `netlify.toml`.
3. Första gången: lägg `ADMIN_SETUP_TOKEN` i Netlify, öppna `/setup` och skapa administratören. Ta sedan bort `ADMIN_SETUP_TOKEN` och driftsätt igen.

### Miljövariabler i Netlify

Hemligheter läggs bara i Netlify, aldrig i GitHub och aldrig med prefixet `NEXT_PUBLIC_`.

| Namn | Används till |
|---|---|
| `NETLIFY_DB_URL` | Sätts automatiskt av Netlify Database. |
| `DATABASE_URL` | Bara om en egen PostgreSQL-databas används i stället för Netlify Database. |
| `ADMIN_SETUP_TOKEN` | Engångsnyckel för att skapa den första administratören. Ta bort efteråt. |
| `APP_ORIGIN` | Sajtens adress, t.ex. `https://handledare.netlify.app`. |
| `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_TOKEN_KEY` | Säkerhetskopiering till Google Drive, se [docs/google-drive.md](docs/google-drive.md). |
| `BACKUP_WORKER_TOKEN` | Minst 32 slumpmässiga tecken för backupfunktionen. |
| `RESEND_API_KEY`, `PLANNING_MAIL_FROM` | Utskick från planeringen. |
| `PLANNING_PUSH_PUBLIC_KEY`, `PLANNING_PUSH_PRIVATE_KEY`, `PLANNING_PUSH_SUBJECT` | Pushnotiser i planeringsappen. Nycklarna skapas med `node scripts/create-push-keys.cjs`. |

`NEXT_PUBLIC_IU_2027_PREVIEW` sätts i `netlify.toml` för testversioner, så att personaluppföljningen för 2027 går att prova före årsskiftet.

## Databas och migreringar

Databasändringar ligger som SQL-filer i `netlify/database/migrations/`. Med Netlify Database körs nya filer automatiskt precis innan en driftsättning av den riktiga sajten går live. Misslyckas en migrering publiceras inte den nya versionen. Varje testversion får en egen kopia av databasen, så det man gör där påverkar inte den riktiga sajten. Kopian innehåller riktiga personuppgifter, så dela inte länkar till testversioner.

**Administratörsverktyg › Allmänt › Databas** visar vilken databasversion sajten har, om några migreringar väntar och om sajten kör på en egen databaskopia.

Regler för nya migreringar:

- Döp filen `<nästa nummer>_<beskrivning>.sql` med fyrsiffrigt nummer och gemener, t.ex. `0055_ny_tabell.sql`.
- Ändra, byt namn på eller ta aldrig bort en migrering som redan har körts. Netlify kontrollerar det och stoppar driftsättningen. Rätta med en ny migrering i stället.
- Skriv migreringen så att den går att köra flera gånger (`IF NOT EXISTS`, `ON CONFLICT DO NOTHING` och liknande).
- Avsluta migreringen med `INSERT INTO tc_schema_versions(id,applied_at) VALUES('<filnamn utan .sql>',(extract(epoch from now())*1000)::bigint) ON CONFLICT (id) DO NOTHING;`. Testet `test-schema-versions` stoppar en migrering som saknar raden.
- `app/migration-list.ts` genereras automatiskt före varje bygge. Kör `node scripts/list-migrations.cjs` efter att ha lagt till en migrering.

Används en egen PostgreSQL-databas (`DATABASE_URL`) körs inget automatiskt. Då kör man de väntande filerna i nummerordning, och databasstatusen visar vilka det är.

## Utveckling

```bash
npm ci                # installera beroenden
npm run dev           # starta lokalt (kräver DATABASE_URL till en PostgreSQL-databas)
npm run typecheck     # TypeScript
npm test              # alla tester i scripts/test-*.cjs
npm run build         # produktionsbygge
npm run format        # formatera koden med Prettier
```

Testerna använder en riktig PostgreSQL-kompatibel databas i minnet (PGlite) och simulerade externa tjänster. Inga riktiga mejl, pushnotiser eller Google-anrop görs. `npm test -- iu` kör bara tester vars namn innehåller `iu`.

På varje pull request och vid ändringar i `main` kör GitHub Actions typkontroll, alla tester och produktionsbygget ([.github/workflows/kontroller.yml](.github/workflows/kontroller.yml)). Merga inte en pull request som har röda kontroller.

### Var koden finns

| Sökväg | Innehåll |
|---|---|
| `app/workspace.tsx` | Huvudvyn med meny och navigering. |
| `app/api/` | API-rutter. Behörigheter per rutt finns i `app/api-security.ts`. |
| `app/database.ts` | Databasanslutning och transaktioner. |
| `app/personnel.tsx`, `app/annual-review.tsx`, `app/iu-*.ts` | Individuell uppföljning av personal. |
| `app/instructor-panel.tsx`, `app/panel-*.ts` | Instruktörspanelen. |
| `app/planning*.ts(x)`, `app/planering-app/` | Planeringen och planeringsappen. |
| `lib/backup/` | Säkerhetskopiering till Google Drive (PDF i utskriftsformat, Excel, JSON). |
| `netlify/functions/` | Schemalagda funktioner: säkerhetskopiering, sammanfattningsmejl och pushnotiser. |

## Dokumentation

- [docs/google-drive.md](docs/google-drive.md): ansluta säkerhetskopieringen till Google Drive.
- [docs/planering-app.md](docs/planering-app.md): planeringsappen på mobilen.
- [docs/sakerhet.md](docs/sakerhet.md): roller, behörigheter och säkerhetslogg.
- [docs/arkiv/](docs/arkiv/): tidigare installations- och uppdateringsanvisningar (V5–V21). De beskriver äldre versioner och behöver inte följas längre.
