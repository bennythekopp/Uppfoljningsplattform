# Ändringslogg

Nyast först. Detaljerade anvisningar för äldre versioner ligger kvar i [docs/arkiv/](docs/arkiv/).

## December 2026

- **Operativ som scenario och bedömningstyp per scenario.** Obligatoriska ämnen innehåller nu bara Nyheter och provresultat (överst) och Ämnen till chef. Övriga operativa moment ligger i scenariot Operativ under Scenario/Moment, först i listan och går att dölja; Operativ har fältet Operativ sträcka. Rutan med Bedömning, Datum och Ansvarig visar automatiskt vilken bedömning som görs. Nya scenarier kan bedömas med poäng per delmoment eller med en helhetsbedömning per moment (Utan anmärkning, Anmärkning finns, Komplettering krävs) där delmomenten bockas av. Utskriften och säkerhetskopian samlar Operativ och scenarierna i en PDF. Migrering 0057.
- **Obligatoriska ämnen och scenarier i en rullista.** Personalvyn har inga flikar längre: en rullista väljer scenario, och överst i varje bedömning finns Obligatoriska ämnen (tidigare Operativ IU, med Ämnen till chef och egna kategorier och moment) samt nyheter och provresultat, gemensamt för alla bedömningar under året. Utskriften samlar alla bedömda scenarier i en PDF med de obligatoriska ämnena överst. Scenarier kan döljas under Bedömningsunderlag › Scenario/Moment (tidigare Simulator IU). Migrering 0056.
- **Notiser läses när rutan öppnas.** Alla notiser markeras som lästa när notisrutan öppnas, och knappen Läs alla är borttagen. De nya notiserna är markerade så länge rutan är öppen.
- **Säkerhetskopian utan ändringshistorik.** Varje sparad ändring av en bedömning blir inte längre en egen fil under Historik. Kopian innehåller den aktuella bedömningen per elev och personal, liksom elevhistoriken från flytt till Personal. Ändringar sparas inte heller längre i den separata historiktabellen.
- **Grundschemats inplacering visas från startveckan.** Översikten Inplacering visar turer först från veckan då schemat startar, i stället för att räkna mönstret bakåt över hela året.
- **Ikon utan bakgrund** för den installerade appen och skrivbordsgenvägen i Windows.
- **Borttagna användare försvinner ur planeringen.** Tas en användare bort, eller får en annan roll än Administratör/Instruktör, döljs personens kolumn i Planering från och med innevarande år. Tidigare år och all planering finns kvar, och kolumnen kommer tillbaka om personen blir instruktör igen. Migrering 0055 döljer kolumner för redan borttagna användare.
- **Databasstatus.** Administratörsverktyg visar databasversion och väntande migreringar. Testversioner visar om de har en egen databaskopia. Migrering 0054.
- **Automatiska kontroller.** GitHub Actions kör typkontroll, alla tester och bygget på varje pull request. `npm test` kör alla tester.
- **Trasiga tester lagade.** Rättat: Excel-exporten av planeringen skrev in radbrytningar mitt i cellvärden.
- **Dokumentation.** Ny README och den här ändringsloggen. Gamla anvisningar flyttade till docs/arkiv.
- **Modulen Mallar borttagen**, med Outlook-mallarna. Migrering 0053.
- **IU 4-mån.** Påminnelsen skapas när en elev med godkänd examination flyttas till Personal: datum 3 månader efter examinationen kl. 23.59, genomförs senast efter 4 månader.
- **Personaluppföljning från 2027.** Ett simulatorprotokoll per scenario med egen godkäntgräns, valt i en rullista. Gemensam del per år med Områden till chef, nyheter och prov (System H, System M, Lokalt, med omprov). Utskriften visar alla scenarier, med provresultaten i rubriken. Scenarier hanteras under Bedömningsunderlag › Simulator IU, ett åt gången. Migrering 0052.

## November 2026

- **Läs alla** i notisrutan.
- **Säkerhetskopior i utskriftsformat.** Bedömnings-PDF:er för elever och personal ser ut som appens utskrifter och heter `Namn_Typ_ÅÅMMDD.pdf`.
- **Modulen Dokument borttagen.** Anteckningar behåller sin textredigerare. Migrering 0051.

## Tidigare versioner

| Fil | Innehåll |
|---|---|
| [LAS-MIG-V21-1.md](docs/arkiv/LAS-MIG-V21-1.md) | TC Boden V21.1 – dokumentens sidlayout |
| [LAS-MIG-V21.md](docs/arkiv/LAS-MIG-V21.md) | TC Boden V21 – dokument, sparande och behörigheter |
| [LAS-MIG-V20.md](docs/arkiv/LAS-MIG-V20.md) | TC Boden V20 – samlad kodning av väntande krav |
| [LAS-MIG-V19-3.md](docs/arkiv/LAS-MIG-V19-3.md) | TC Boden V19.3 – paus vid bruten Google Drive-anslutning |
| [LAS-MIG-V19.md](docs/arkiv/LAS-MIG-V19.md) | TC Boden V19.2 |
| [LAS-MIG-V18-1.md](docs/arkiv/LAS-MIG-V18-1.md) | V18.1 innehåller V18 och rättar kontrasten på exportknappen och bjällran i planeringsappens topprad. Följ LAS- |
| [LAS-MIG-V18.md](docs/arkiv/LAS-MIG-V18.md) | TC Boden V18 – samlat med V17.1–V17.6 |
| [LAS-MIG-v17-6.md](docs/arkiv/LAS-MIG-v17-6.md) | TC Boden v17.6 – samlad uppdatering ovanpå V17 |
| [LAS-MIG-V17-4-SAMLAT.md](docs/arkiv/LAS-MIG-V17-4-SAMLAT.md) | V17.4 – hela planeringsceller, samlat med V17.3 |
| [LAS-MIG-V17-3-SAMLAT.md](docs/arkiv/LAS-MIG-V17-3-SAMLAT.md) | V17.3 – notisbjällra i appen samt V17.1 och V17.2 |
| [LAS-MIG-V17-2.md](docs/arkiv/LAS-MIG-V17-2.md) | V17.2 – rättat notisreglage |
| [LAS-MIG-V17-1.md](docs/arkiv/LAS-MIG-V17-1.md) | V17.1 – inga schemaändringsnotiser för egna ändringar |
| [LAS-MIG-V17.md](docs/arkiv/LAS-MIG-V17.md) | V17, samlat med V16 |
| [LAS-MIG-V16.md](docs/arkiv/LAS-MIG-V16.md) | TC Boden v16 – nya och ändrade filer |
| [LAS-MIG-V15-1.md](docs/arkiv/LAS-MIG-V15-1.md) | TC Boden v15.1 – skärmbredd i planeringsappen |
| [LAS-MIG-V15.md](docs/arkiv/LAS-MIG-V15.md) | TC Boden v15 – uppdateringar från kodningsminnet |
| [LAS-MIG-V14-8.md](docs/arkiv/LAS-MIG-V14-8.md) | TC Boden v14-8 – Egen färg i planeringsappen |
| [LAS-MIG-V14-7.md](docs/arkiv/LAS-MIG-V14-7.md) | TC Boden v14-7 – Provresultat i Examen och IU |
| [LAS-MIG-V14-6.md](docs/arkiv/LAS-MIG-V14-6.md) | TC Boden v14-6 – scrollning i planeringsappens liggande läge |
| [LAS-MIG-V14-5.md](docs/arkiv/LAS-MIG-V14-5.md) | TC Boden v14-5 – planeringsrutor i ändringsförslag och enhetlig sidomeny |
| [LAS-MIG-V14-4.md](docs/arkiv/LAS-MIG-V14-4.md) | TC Boden v14-4 – återtagning, antal och profilrad |
| [LAS-MIG-V14-3.md](docs/arkiv/LAS-MIG-V14-3.md) | TC Boden v14-3 – ändringsförslag och samlad sidomenyfix |
| [LAS-MIG-V14.md](docs/arkiv/LAS-MIG-V14.md) | TC Boden v14 – sparade uppdateringar |
| [LAS-MIG-V13.md](docs/arkiv/LAS-MIG-V13.md) | TC Boden v13 – luftigare administratörsverktyg på mobil |
| [LAS-MIG-V12.md](docs/arkiv/LAS-MIG-V12.md) | TC Boden v12 – full skärmyta i instruktörspanelen |
| [LAS-MIG-V11.md](docs/arkiv/LAS-MIG-V11.md) | TC Boden v11 – samlade ändringar från kodningsminnet |
| [LAS-MIG-V10.md](docs/arkiv/LAS-MIG-V10.md) | TC Boden v10 – komplett hemsida med Testa utskick |
| [UPPDATERING-V9-DATABASVILA.md](docs/arkiv/UPPDATERING-V9-DATABASVILA.md) | TC Boden v9 – paus vid inaktivitet och databasvila |
| [UPPDATERING-V8.md](docs/arkiv/UPPDATERING-V8.md) | uppdatering v8 |
| [UPPDATERING-V7.md](docs/arkiv/UPPDATERING-V7.md) | uppdatering v7 |
| [UPPDATERING-V6.md](docs/arkiv/UPPDATERING-V6.md) | uppdatering v6 |
| [UPPDATERING-V5.md](docs/arkiv/UPPDATERING-V5.md) | samlad uppdatering v5 |
| [GOOGLE-DRIVE-ANSLUTNINGSFIX.md](docs/arkiv/GOOGLE-DRIVE-ANSLUTNINGSFIX.md) | Google Drive-anslutning – fix v3 |
| [INSTRUKTORSPANEL.md](docs/arkiv/INSTRUKTORSPANEL.md) | Instruktörspanel · TC Boden |
| [LAS-MIG-KOMPLETT.md](docs/arkiv/LAS-MIG-KOMPLETT.md) | Senaste samlade version: V21. Läs LAS-MIG-V21.md först, inklusive databasuppdatering 0050 och begränsningen fö |
| [LAS-MIG-SIDOMENY.md](docs/arkiv/LAS-MIG-SIDOMENY.md) | samlad sidomenyfix ovanpå v14 |
| [LAS-MIG.txt](docs/arkiv/LAS-MIG.txt) | ny rättning för turval och årsark, 23 oktober 2026 |
| [MOBILAPP-V3.md](docs/arkiv/MOBILAPP-V3.md) | Mobilapp v3 – komplett hemsida |
| [MOBILAPP-V4-INSTALLATION.md](docs/arkiv/MOBILAPP-V4-INSTALLATION.md) | mobilplanering v4 och backupknappar |
| [ONEDRIVE-INSTALLATION.md](docs/arkiv/ONEDRIVE-INSTALLATION.md) | Säkerhetskopiering till privat OneDrive – TC Boden |
| [SHAREPOINT-INSTALLATION.md](docs/arkiv/SHAREPOINT-INSTALLATION.md) | Ersatt av privat OneDrive |
| [TC-Boden-Kodminne-Adminflikar-Utan-Popup.md](docs/arkiv/TC-Boden-Kodminne-Adminflikar-Utan-Popup.md) | kodminne och leveransstatus v17.5 |
| [UPPDATERING-23OKT.md](docs/arkiv/UPPDATERING-23OKT.md) | samlad uppdatering 23 oktober 2026 |
| [UPPDATERING-24OKT.md](docs/arkiv/UPPDATERING-24OKT.md) | Grundschema – uppdatering 24 oktober 2026 |
| [UPPDATERING-25OKT.md](docs/arkiv/UPPDATERING-25OKT.md) | uppdatering 25 oktober 2026 |
| [UPPDATERING-28OKT-ANDRINGSFORSLAG.md](docs/arkiv/UPPDATERING-28OKT-ANDRINGSFORSLAG.md) | Planering – ändringsförslag och samlingsmail, 28 oktober 2026 |
| [UPPDATERING-29OKT-V2.md](docs/arkiv/UPPDATERING-29OKT-V2.md) | samlad uppdatering 29 oktober, version 2 |
| [UPPDATERING-29OKT.md](docs/arkiv/UPPDATERING-29OKT.md) | samlad uppdatering 29 oktober 2026 |
| [UPPDATERING-30OKT.md](docs/arkiv/UPPDATERING-30OKT.md) | samlad uppdatering 30 oktober 2026, version 3 – privat OneDrive |
| [UPPDATERING-EXAMENSKOMMENTAR.md](docs/arkiv/UPPDATERING-EXAMENSKOMMENTAR.md) | Kommentar till examen |
| [UPPDATERING-INLOGGNING.md](docs/arkiv/UPPDATERING-INLOGGNING.md) | Inloggning – rättad adresskontroll på Netlify |
| [UPPDATERING.md](docs/arkiv/UPPDATERING.md) | Uppdatering 19 oktober 2026 · Dokument och panel |

Den tidigare README-filen finns som [docs/arkiv/README-tidigare.md](docs/arkiv/README-tidigare.md).
