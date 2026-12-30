# Kassenbuch FF Pichl

Web-App für die Kassaführung der Freiwilligen Feuerwehr Pichl. Läuft auf GitHub Pages, Daten und
Login liegen in Google Firebase, genau wie beim Schichtplan. Es gibt keinen Build-Schritt und keinen
eigenen Server, nur statische Dateien.

## Funktionen

- **Persönlicher Login** (E-Mail und eigenes Passwort) mit Rollen:

  | Rolle | darf |
  |---|---|
  | **Admin** | alles, auch Benutzer, Konten und Kategorien verwalten und abgeschlossene Jahre wieder öffnen |
  | **Kassier** | Raika-CSV importieren, kontieren, Veranstaltungen und Festkassa führen, Jahr abschließen |
  | **Festkassa** | nur Einträge im Festkassabuch offener Veranstaltungen (z. B. für den Festkassier) |
  | **Kassaprüfer** | alles ansehen, auch das Änderungsprotokoll, aber nichts ändern |
  | **Kommando (nur lesen)** | wie Kassaprüfer alles ansehen und drucken, aber ohne Änderungsprotokoll (für Kommandomitglieder) |

- **Zwei Bankkonten**: *Feuerwehrkassa* und *Mannschaftskassa*. Weitere Konten (z. B. Sparbuch) lassen sich ergänzen.
- **Raika-Import**: CSV-Export aus ELBA einlesen. Die Spalten werden automatisch erkannt.
  Bereits importierte Umsätze werden übersprungen, überlappende Zeiträume sind also kein Problem.
- **Kontenplan wie im Feuerwehr-Rechnungsabschluss**: Die Feuerwehrkassa wird nach den **Voranschlagsposten (V-P)**
  der Gemeinde kontiert (Einnahmen 298 … 871, Ausgaben 10 … 729). Die **Mannschaftskassa muss nicht kontiert werden**:
  ihre Buchungen zählen nie als „unkontiert“; zuordnen lassen sie sich nur dem Festkassabuch einer Veranstaltung.
- **Laufende Belegnummern** je Konto und Jahr in ELBA-Reihenfolge, wie in der bisherigen Excel-Liste.
- **Kontieren**: Jede Buchung bekommt eine Kategorie aus dem Kontenplan und optional eine Veranstaltung.
  Mehrere Buchungen auf einmal kontieren, eine Buchung auf mehrere Kategorien aufteilen,
  **Kontierungsregeln** (z. B. „Kontoführung“ → Bankspesen) wirken schon beim Import.
- **Festkassabuch je Veranstaltung** (Zeltfest, Ball, Florianifeier …): Wechselgeld, Einnahmen je Stand,
  Einnahmen und Ausgaben mit Beleg-Nr., Ablieferung an die Bank,
  laufender Kassabestand (Summe der zählenden Zeilen) und Abrechnung nach Bereichen. Druckbar mit Unterschriftszeilen.
- **Feuerwehr-Rechnungsabschluss für die Gemeinde**: alle V-P mit Summen, Summe der Einnahmen und Ausgaben,
  Kassastand 01.01. und 01.01. des Folgejahres, Unterschriften (Rechnungsprüfer, Kassier, Feuerwehrkommandant). Wie das Blatt „Abschluß Gde“.
- **Kassabuch** je Konto zum Ausdrucken, zwei Varianten: **wie die bisherige Excel** (Einnahmen und Ausgaben je eine Seite,
  Datum/Bezeichnung/Betrag, darunter Kontostand per 31.12. und Kassaprüfer; die Schrift passt sich an, damit jede Liste auf eine Seite passt)
  oder **chronologisch** mit Nr., Einnahme, Ausgabe, Kontierung und laufendem Saldo.
- **Kontierung aus der bisherigen Excel übernehmen** (Spalten Belegnr., Datum, Bezeichnung, Betrag, Kontierung).
- **Jahresabschluss**: Anfangsbestand, Einnahmen und Ausgaben je Kategorie und Konto, Umbuchungen, Endbestand,
  Abgleich mit dem Kontoauszug, Übersicht der Veranstaltungen. Hinweise auf Unkontiertes, offene Festkassen
  und Differenzen. Druck/PDF mit Unterschriften (Kassier, Kommandant, Kassaprüfer), CSV für Excel.
  **Jahr abschließen** sperrt alle Buchungen des Jahres und überträgt die Endbestände ins Folgejahr.
- **Änderungsprotokoll**: Jede Änderung wird mit Person und Zeitpunkt festgehalten und kann nicht gelöscht werden.

## Handy und Computer

Die App läuft im Browser auf Computer, Tablet und Handy – ohne Installation, mit demselben Login.

Beim Öffnen startet die App immer in der **Übersicht**. Das **Jahr** wechselt man oben mit **‹ ›** neben der Jahresauswahl
oder am Computer mit den Tasten **← →** (nicht während man in einem Feld tippt).
Bei mehreren Konten zeigt die Übersicht unter den Kontokarten zusätzlich **„Gesamt alle Konten“**.
Mit **🌓** oben rechts wechselt die Darstellung zwischen Automatisch (wie Gerät), Hell und Dunkel (Dark Mode); die Wahl merkt sich der Browser.
Ausdrucke und PDFs sind immer hell.

**Belege-Eingang** (Buchungen → 📥 Belege-Eingang, Kassier/Admin): viele Belege (PDF oder Fotos) auf einmal auswählen,
am iPad direkt aus dem Drive-Ordner über „Dateien“. Die App liest Datum, Betrag und Rechnungsnummer aus dem Dateinamen
(Beleg-Schema) oder aus dem Text des PDFs und schlägt die passende Bankbuchung des Jahres vor (gleicher Betrag, nahes Datum,
Name/Rechnungsnummer im Bank-Text). Sichere Treffer sind schon ausgewählt, der Rest wird geprüft oder von Hand gewählt.
Beim Hochladen werden die Belege wie gewohnt nach dem Schema benannt, Fotos werden zum PDF auf dem Beleg-Formular.
Schon angehängte Belege (gleicher Dateiname) werden erkannt.

**Fehlende Belege:** Die Übersicht zeigt „Ausgaben ohne Beleg“; antippen öffnet die Buchungen mit dem Filter
„Beleg fehlt“, dort gibt es „🖨 Liste fehlende Belege“ zum Nachfordern bzw. für die Kassaprüfung. Nicht mitgezählt werden
Einnahmen, Umbuchungen, Kategorien mit „braucht keinen Beleg“ (Verwaltung → Kategorie, z. B. Bankspesen, Zinsen) und
Buchungen mit dem Häkchen „kein Beleg nötig“ im Buchungsdialog.

**Statistik** (nur Kassier und Admin): oben **Gesamt** oder eine einzelne Kassa wählen. Gezeigt werden Stand, Einnahmen/Ausgaben
und Höchst-/Tiefststand, der **Kontostandsverlauf** über das Jahr (je Konto und gesamt), **Einnahmen und Ausgaben je Monat**,
die größten Einnahmen und Ausgaben **nach Kategorie**, das **Ergebnis der Veranstaltungen** und ein **Jahresvergleich**
(Einnahmen, Ausgaben, Stand am Jahresende). Umbuchungen zwischen eigenen Konten zählen nicht als Einnahme/Ausgabe.
Antippen bzw. Darüberfahren zeigt die genauen Beträge; jedes Diagramm gibt es auch **als Tabelle**. Ist für ein Jahr
kein Anfangsbestand eingetragen, rechnet die Statistik mit dem Endstand des Vorjahres laut Buchungen.

**Drucken am Handy/Tablet:** Statt des Druckdialogs öffnet sich eine **Druckansicht** (Seitenvorschau in A4) mit
**🖨 Drucken** und **↗ Teilen / PDF** – letzteres öffnet die Seite im Browser, dort über *Teilen → Drucken* bzw.
*Als PDF sichern*. (In einer App, die vom Home-Bildschirm des iPhones gestartet wird, geht direktes Drucken nicht –
dann „Teilen / PDF“ verwenden.)

- **Computer**: am bequemsten für Import, Kontieren, Jahresabschluss und Ausdrucke (PDF).
- **Handy**: Listen werden als Karten angezeigt (Datum, Betrag, Text, Kategorie), die Filter bei den Buchungen sind
  eingeklappt. Gut geeignet zum Nachschauen, Kontieren einzelner Buchungen und für die **Festkassa direkt beim Fest**
  (Einnahmen/Ausgaben erfassen).
- **Als App auf den Startbildschirm**: iPhone/iPad in Safari *Teilen → Zum Home-Bildschirm*, Android in Chrome
  *⋮ → Zum Startbildschirm hinzufügen*. Dann startet das Kassenbuch wie eine App mit eigenem Symbol.
- Es ist eine Internetverbindung nötig; kurze Funklöcher überbrückt die App, Änderungen werden nachgeschickt.

## Sicherheit

- Ohne **aktives Profil** in der Datenbank sieht man nichts, auch wenn sich jemand selbst einen Firebase-Login anlegt.
- Die Regeln in `firestore.rules` werden **auf dem Server** durchgesetzt, nicht nur in der Oberfläche:
  - Rollen wie oben; Kassaprüfer können nichts schreiben.
  - Betrag, Datum, Text und Konto einer **importierten** Bankbuchung lassen sich nicht verändern, nur kontieren.
  - Beträge sind ganze Cent-Zahlen; das Buchungsjahr muss zum Datum passen.
  - Ein **abgeschlossenes Jahr** ist gegen jede Änderung gesperrt. Nur ein Admin kann es wieder öffnen.
  - Das Protokoll kann nur ergänzt werden, nie geändert oder gelöscht. Einträge nur im eigenen Namen.
- Die Werte in `firebase-config.js` sind öffentlich (das ist bei Firebase so vorgesehen).

## Einrichtung (ca. 20 Minuten, einmalig)

### 1. Firebase-Projekt anlegen
1. <https://console.firebase.google.com> → **Projekt hinzufügen**, z. B. „ffpichl-kassa“.
   Google Analytics wird nicht gebraucht. Der kostenlose **Spark-Tarif** reicht.
   (Ein eigenes Projekt, getrennt vom Schichtplan und vom Stöbelturnier, wird empfohlen.)
2. **Build → Authentication → Jetzt starten**, unter *Anmeldemethode* **E-Mail/Passwort** aktivieren.
3. **Build → Firestore Database → Datenbank erstellen**, Standort **europe-west3 (Frankfurt)**, **Produktionsmodus**.
4. **Firestore → Regeln**: den kompletten Inhalt von `firestore.rules` einfügen und **Veröffentlichen**.
5. **Projekteinstellungen (Zahnrad) → Allgemein → Meine Apps → Web-App hinzufügen (`</>`)**.
   Die angezeigten Werte in `firebase-config.js` eintragen.

### 2. Auf GitHub Pages veröffentlichen
1. Am besten ein **eigenes Repository** anlegen, z. B. `kassenbuch`, und den Inhalt dieses Ordners ins Wurzelverzeichnis kopieren.
   (Alternativ funktioniert es auch direkt aus diesem Ordner: `https://<github-name>.github.io/stoebelturnier/kassenbuch/`.)
2. **Settings → Pages → Source: Deploy from a branch**, Branch `main`, Ordner `/ (root)`.
3. In Firebase unter **Authentication → Einstellungen → Autorisierte Domains** `<github-name>.github.io` hinzufügen.

### 3. Ersten Admin anlegen
1. **Authentication → Nutzer → Nutzer hinzufügen**: E-Mail und Passwort eintragen, die **Nutzer-UID** kopieren.
2. **Firestore → Daten → Sammlung starten**: Sammlungs-ID `users`, Dokument-ID = *die UID*, Felder:
   - `name` (string): dein Name
   - `email` (string): deine E-Mail
   - `role` (string): `admin`
   - `active` (boolean): `true`
3. App öffnen und anmelden. Meldest du dich an, bevor das Profil existiert, zeigt die App die UID direkt an.

### 4. Loslegen
1. Auf der Übersicht **„Feuerwehrkassa und Mannschaftskassa anlegen“** tippen.
2. **Verwaltung → Bankkonten**: bei beiden Konten die **IBAN** eintragen.
3. **Verwaltung → Kategorien**: den vorgeschlagenen Kontenplan prüfen und anpassen (Nummern, Namen, neue Kategorien).
4. **Verwaltung → Benutzer**: Kassier, Festkassier und Kassaprüfer anlegen. Jede Person bekommt eine
   E-Mail mit einem Link, um ihr Passwort selbst zu setzen.
5. **Jahresabschluss**: für das erste Jahr den **Anfangsbestand per 1.1.** je Konto eintragen.
   In den Folgejahren wird er aus dem abgeschlossenen Vorjahr übernommen.

## Sponsoren und Transparente

Sponsoren haben einen **eigenen Reiter „Sponsoren“**: oben alle Feste des Jahres mit Anzahl, Summe, bezahlt und offen,
darunter die Verwaltung für das gewählte Fest. Im Festkassabuch steht nur eine Zusammenfassung mit Link.

**⬆ CSV/Excel importieren**: eine Zeile pro Sponsor. Erkannt werden Spalten mit Überschrift (Name/Firma, Betrag, Zahlweg,
Ansprechpartner, Straße, PLZ, Ort, E-Mail, Leistung, Status) oder eine Liste ohne Überschrift mit Name, Betrag und Zahlweg
(„Überweisung“ / „bar …“) wie die bisherige „Tabelle2“. Eine Vorlage gibt es im Import-Dialog. Schon vorhandene Namen werden
übersprungen. **Gleich nach dem Import werden die Überweisungen zugeordnet** (Rechnungsnummer bzw. Betrag + Name), Barzahler
gelten als bezahlt; unsichere Treffer – nur der Betrag passt, oder der Name passt bei anderem Betrag – stehen danach unter
„⇄ Zahlungen zuordnen“ zum Prüfen (beim Bestätigen gilt der Betrag laut Bank). **⬇ CSV** exportiert die Liste, z. B. fürs nächste Jahr.

Je Fest gibt es:

- **+ Sponsor**: Name, Anschrift, Leistung, Betrag, Zahlweg (*Überweisung* mit Rechnung oder *bar in Geldtasche*),
  Fotos vom Transparent. Bekannte Sponsoren werden beim Tippen vorgeschlagen, die Anschrift wird übernommen.
- **⧉ Aus anderem Fest übernehmen**: z. B. alle Sponsoren vom Wiesnfest des Vorjahres – Status „offen“, ohne Rechnungsnummer.
- **🖨 Rechnungen**: fortlaufende Nummer je Jahr (2026-001, 2026-002 …), Briefkopf, IBAN und Rechnungsnummer als
  Verwendungszweck; für Barzahler eine Quittung. Im Druckdialog „Als PDF speichern“ für den Versand per E-Mail.
- **🖨 Dankesschreiben** mit dem ersten Foto des Transparents.
- **⇄ Zahlungen zuordnen**: Zahlungseingänge beider Konten werden über die **Rechnungsnummer** im Text oder über
  **Betrag und Namen** erkannt; der Sponsor wird „bezahlt“ und mit der Bankbuchung verknüpft.
  Sponsoren **ohne Betrag** (Liste nur mit Namen) werden über den Namen gefunden; der Betrag laut Bank wird übernommen.
- **🔗 Weitere Überweisungen**: Eingänge rund um das Fest, die noch keinem Sponsor gehören (Stichwort „Transparent“,
  „Sponsoring“, „Werbung“ oder Auftraggeber wie ein offener Sponsor). Je Zahlung wählen: **bestehendem offenen Sponsor
  zuordnen** (Bank-Betrag wird übernommen), **neu anlegen** oder nicht zuordnen. Vorausgewählt wird ein bestehender
  Sponsor nur bei passendem Namen, „neu“ nur, wenn kein offener Sponsor in Frage kommt – so entstehen keine Doppelten.
- **Bezahlte Sponsoren stehen automatisch im Festkassabuch** (Bereich „Transparente“, bar in Geldtasche oder Überweisung);
  Überweisungen zählen zum Ergebnis, bar bezahlte über die Bankeinzahlung; offene Rechnungen nicht – sie erscheinen als Hinweis im Jahresabschluss.
- **Jeder Sponsor zählt genau einmal.** Eine Bankbuchung, die zu einem Sponsor gehört, zählt nur über den Sponsor –
  auch wenn sie zusätzlich dem Fest zugeordnet ist (die App weist darauf hin). Im Dialog „🏦 Bankbuchung zuordnen“ werden
  Sponsor-Zahlungen gar nicht mehr angeboten.
- Aus dem bisherigen Excel übernommene Transparent-Positionen: **Abgleichen** (bzw. *In Sponsoren umwandeln*, solange es
  noch keine Sponsoren gibt). Positionen, die es schon als Sponsor gibt, werden aus dem Festkassabuch-Eintrag entfernt;
  offene Sponsoren werden dabei bezahlt gesetzt, mit Zahlweg und Betrag wie im Festkassabuch und – wenn sicher gefunden –
  mit der Bankbuchung verknüpft. Die übrigen werden neue Sponsoren. Das Ergebnis bleibt gleich.

Briefkopf (Anschrift, E-Mail, Kommandant, Kassier), Konto für Zahlungen, Zahlungsziel, Steuerhinweis und die Texte für
Rechnung und Dankesschreiben stellt der Admin unter **Verwaltung → Briefkopf, Rechnungen und Dankesschreiben** ein.
Den Steuerhinweis bitte mit der Gemeinde bzw. Steuerberatung abklären.

## Belege (PDF und Fotos)

An jede Bankbuchung und jede Festkassa-Position lassen sich Belege hängen: **📄 Datei wählen** (PDF oder Bild) oder am Handy
**📷 Foto** direkt mit der Kamera. Fotos werden vor dem Hochladen verkleinert (max. 2000 px, JPEG), höchstens 15 MB pro Datei.
Beim Hochladen bekommt jeder Beleg automatisch einen sprechenden Namen nach dem Schema
`JJJJ-MM-TT_Partner-Kurzbeschreibung_RE-Nummer_Betrag,CCEUR.pdf` – bei Bankbuchungen aus Datum, Auftraggeber/Empfänger,
Fest, Rechnungsnummer (aus dem Bank-Text) und Betrag, bei Festkassa-Positionen aus Datum, Text, Fest, Beleg-Nr. und Betrag
(z. B. `2025-09-30_Freddys-Verleih_RE-20250093_221,56EUR.pdf`). Mehrere Belege zur selben Buchung bekommen `_2`, `_3` … **Fotos** (📷 Foto oder Bilddatei) werden dabei als **PDF** (A4)
auf dem **Beleg-Formular** der FF Pichl gespeichert (wie die Word-Vorlage „Eigenbeleg“: Logo, links Beleg/Betrag,
Kassa angekreuzt, Beschreibung mit Bank-Text, Kontierung und Fest, Datum/Unterschrift – rechts das Foto; Logo: `beleg-logo.jpg`).
So sind alle Belege einheitlich PDFs; die Transparent-Fotos der Sponsoren bleiben Bilder.
PDFs bleiben PDFs: Rechnungen mit Text (aus einem Programm, per E-Mail) werden nie verändert. **Gescannte PDFs** (nur Bilder, kein
Text) über 1,5 MB werden beim Hochladen Seite für Seite mit etwa 150 dpi neu gespeichert – meist 80–90 % kleiner, gut lesbar.
Gescannte PDFs dürfen dafür bis 40 MB groß sein. Wird die Datei nicht deutlich kleiner, bleibt das Original.

- In der Buchungsliste zeigt **📎** die Anzahl der Belege; der Filter **Beleg → ohne Beleg** zeigt, wo noch einer fehlt.
- Antippen öffnet den Beleg. Lesen dürfen alle mit Profil (auch Kassaprüfer und Kommando); hochladen und löschen Kassier/Admin,
  bei der Festkassa auch die Rolle Festkassa. In abgeschlossenen Jahren lassen sich Belege nicht mehr löschen oder ergänzen.
- **Jahresabschluss → 📎 Belege als ZIP** lädt alle Belege des Jahres herunter – geordnet nach Konto bzw. Fest,
  benannt nach Belegnummer, Datum und Text, mit einer **Belegliste.csv**.

**Einrichtung (einmalig):**
1. Firebase-Projekt auf den **Blaze-Tarif** umstellen (wie beim Schichtplan) und in der Google Cloud Console ein
   **Budget** mit E-Mail-Warnung anlegen, z. B. 1 €. Belege einer Feuerwehr brauchen meist weit unter 1 GB – das kostet Cent-Beträge.
2. **Build → Storage → Jetzt starten**, Standort wie bei Firestore (z. B. europe-west3).
3. **Storage → Regeln**: Inhalt von `storage.rules` einfügen und **Veröffentlichen**. Die Konsole fragt, ob Storage
   auf Firestore zugreifen darf (für Rollen und Jahressperre) – **zulassen**.
4. Für den **ZIP-Download** einmal CORS setzen: in der Google Cloud Console oben rechts die **Cloud Shell** öffnen, `cors.json`
   hochladen (⋮ → Hochladen) und ausführen:
   ```bash
   gsutil cors set cors.json gs://PROJEKT-ID.firebasestorage.app
   ```
   (Bucket-Name steht in der Firebase-Konsole unter Storage.) Öffnen einzelner Belege funktioniert auch ohne diesen Schritt.

## Raika-Umsätze importieren

1. In **ELBA** (bzw. Mein ELBA) das Konto öffnen, unter *Umsätze* den Zeitraum wählen und als **CSV exportieren**.
2. In der App **Raika-Import → Konto wählen → Datei auswählen**.
3. Spaltenzuordnung und Vorschau prüfen und **Importieren** tippen.

Das klassische ELBA-Format hat keine Kopfzeile:

```
Buchungsdatum;Buchungstext;Valutadatum;Betrag;Währung;Zeitstempel
02.01.2026;Gutschrift Gemeinde Pichl … Subvention;02.01.2026;+3.500,00;EUR;02.01.2026 07:12:44:301
```

Ein Beispiel liegt in `beispiel-raika.csv`. Erkannt werden außerdem Dateien **mit Kopfzeile**
(z. B. „Buchungsdatum“, „Betrag“, „Auftraggeber/Empfänger“, „Verwendungszweck“), mit `;`, `,` oder Tab
als Trennzeichen, in UTF-8 oder Windows-1252. Stimmt eine Spalte nicht, lässt sie sich in der Vorschau umstellen.
Steht die IBAN im Dateinamen, wird das Konto automatisch gewählt.

**Doppelte Umsätze:** Jeder Umsatz bekommt eine Kennung aus Datum, Valuta, Betrag, Text und Zeitstempel.
Wird er erneut importiert, wird er übersprungen. Zwei gleiche Umsätze am selben Tag in derselben Datei bleiben getrennt.

**Falschen Import löschen (nur Admin):** Unter *Raika-Import → Bisherige Importe* steht jeder Import des Jahres (Zeitpunkt,
Konto, Datei, Zeitraum, Anzahl) mit **Import löschen**. Alternativ in *Buchungen* Zeilen anhaken (oben „alle anhaken“) und
**🗑 Löschen**. Vor dem Löschen zeigt die App, was mitbetroffen ist: Sponsoren mit diesen Zahlungen werden wieder „offen“,
Festkassa-Positionen aus diesen Buchungen und ihre Belege werden entfernt. Danach einfach die richtige Datei importieren.

## Kontieren

**Kontenplan:** Für die Feuerwehrkassa sind die Voranschlagsposten des Feuerwehr-Rechnungsabschlusses angelegt
(z. B. 753 lfd. Transferz. v. Gemeinden, 823 Zinsen, 829 Sonst. Einnahmen; 409 Ersatzteile, 616 Instandh. Geräte,
728 Entgelte für sonst. Leistungen, 729 Sonst. Ausgaben). Die Mannschaftskassa wird nicht kontiert; dort ordnet man nur Buchungen dem Festkassabuch einer Veranstaltung zu.
Ob ein Konto kontiert werden muss, stellt man unter *Verwaltung → Bankkonten* ein („muss nicht kontiert werden“).
Wechselgeld-Abhebungen werden wie bisher mit 729, Einzahlungen von Festerlösen und Wechselgeld retour mit 829 kontiert;
die Zuordnung zum Festkassabuch ist davon unabhängig (siehe „Festkassa für Veranstaltungen“).

**Bisherige Excel übernehmen:** Raika-CSV des Jahres importieren, dann unter *Raika-Import → Kontierung aus der bisherigen Excel übernehmen*
Konto und Excel-Datei wählen (Blatt z. B. „FW Kassa“). Zugeordnet wird über Datum und Betrag.

- **Buchungen** zeigt alle Bankbuchungen des gewählten Jahres. Der rote Zähler am Reiter zeigt, wie viele noch unkontiert sind.
- Buchung antippen → Kategorie und ggf. Veranstaltung wählen. Mit **„Für künftige Importe merken“**
  entsteht eine Regel, die ähnliche Umsätze künftig automatisch kontiert.
- **Mehrere auf einmal:** Häkchen setzen → Kategorie wählen → *Zuweisen*.
- **Aufteilen:** z. B. eine Rechnung, die teils das Fest und teils die Kameradschaftspflege betrifft.
- **⚙ Regeln anwenden** kontiert alle noch offenen Buchungen nach den aktuellen Regeln.
- **Umbuchungen** zwischen Feuerwehrkassa und Mannschaftskassa mit der Kategorie *Umbuchung* kontieren.
  Sie zählen weder als Einnahme noch als Ausgabe, ergeben in Summe 0, und der Abschluss warnt, wenn eine Seite fehlt.
- Buchungen kommen nur aus dem Raika-Import; eigene Positionen gibt es nur im Festkassabuch.

## Festkassa für Veranstaltungen

**Was zählt zum Ergebnis?** Wie im bisherigen Excel hat jede Zeile eine **Art**:

| Art | zählt zum Ergebnis |
|---|---|
| *bar in Geldtasche* / *bar aus Geldtasche* | **nein** – das Bargeld kommt mit der Bankeinzahlung ins Ergebnis |
| *Überweisung* (eigene Position, Sponsor, zugeordnete Bankbuchung) | **ja** (außer „zählt“ ausgeschaltet, z. B. Pfand, Kaution) |
| *Bank* (Wechselgeld abheben −, Bankeinzahlung/Ablieferung +) | **ja** |

Die Spalte **Kassabestand** ist – wie die Spalte „Betrag“ im Excel – die laufende Summe aller Zeilen, die zählen;
in der letzten Zeile steht das Ergebnis.

Ergebnis = Bankeinzahlungen − Wechselgeld + Überweisungs-Einnahmen − Überweisungs-Ausgaben. Bargeld, das noch in der
Kassa liegt, zählt erst nach der Einzahlung.

Typischer Ablauf, z. B. beim Wiesnfest:

1. **Festkassa → + Veranstaltung** anlegen (Name, Datum, Verantwortlicher) – am besten **vor** dem Raika-Import.
2. **Wechselgeld** wird von der Feuerwehr- oder Mannschaftskassa abgehoben. Diese Bankbuchung wird dem Festkassabuch
   zugeordnet und erscheint dort automatisch als *Wechselgeld* (Art „Bank“, 🏦). Nichts doppelt eintragen.
3. **+ Ausgabe** / **+ Einnahme** für eigene Positionen (mit Beleg-Nr.). Bei jeder Position wählt man:
   - **Art**: *bar in/aus Geldtasche* (zählt nicht) oder *Überweisung* (zählt – z. B. die Getränkerechnung, die der Kassier überweist);
   - **zählt (JA)** bei Überweisungen: abschalten für Durchlaufposten wie Pfand, Kaution oder weitergeleitetes Geld.
4. Das Geld wird auf ein Bankkonto eingezahlt (Erlös, Wechselgeld retour). Auch diese Bankbuchungen dem Festkassabuch
   zuordnen; sie erscheinen als *Bankeinzahlung* (Art „Bank“, 🏦).
5. **✓ Abschließen** sperrt das Festkassabuch, **🖨 Drucken** erzeugt das Festkassabuch mit Unterschriften.

**Bisheriges Festkassabuch aus Excel übernehmen** (⬆ Excel übernehmen): Aufbau *Datum | Text | Einnahmen | Ausgaben | Art | Betrag | Zählt*
mit „Überweisung“, „bar in/aus Geldtasche“ oder „Bank“; „Zählt“ = 0 bei einer Überweisung wird übernommen.
Das Ergebnis stimmt erst, wenn auch die Raika-Buchungen (Wechselgeld, Bankeinzahlung) dem Fest zugeordnet sind. Positionen ohne eigenes Datum bekommen das Datum der Veranstaltung,
Zeilen über „Summe Transparente“ den Bereich „Transparente“. Übersprungen werden die Bankbewegungen
(Wechselgeld, „Bank“, „Bank Einzahlung“) – dafür die Bankbuchungen zuordnen – sowie Summen- und Ergebniszeilen.
Steckt in der Zeile „Bank Einzahlung“ zusätzlich eine Überweisung (z. B. Transparente), diese als eigene Position oder
Bankbuchung (🏦) ergänzen. Erneutes Übernehmen ersetzt die zuvor übernommenen Positionen.

**Abgleich mit der Bank:** Unter dem Festkassabuch vergleicht die App jede Position mit Zahlweg *Überweisung* mit den
Bankbuchungen beider Konten (60 Tage vor bis 120 Tage nach dem Fest) – gleicher Betrag, Summe mehrerer Buchungen
(z. B. drei SumUp-Auszahlungen, sechs Getränke-Einkäufe am selben Tag, zwei Brau-Union-Rechnungen) oder ähnlicher Name mit
abweichendem Betrag. Angezeigt werden Abweichungen (mit „Bankbetrag übernehmen“), Positionen ohne Bankbuchung,
Treffer nur über den Betrag (Name prüfen) und Bankbuchungen, die das Fest nennen, aber im Festkassabuch fehlen
(mit „+ als Position“).

**Feste unterscheiden:** Jedes Fest ist eine eigene Veranstaltung (je Jahr eine neue, z. B. „Wiesnfest 2026“).
Erkannt wird ein Fest in Bank-Texten an den markanten Wörtern seines Namens (ab 5 Buchstaben, ohne Jahreszahl) und an den
**weiteren Suchbegriffen** in der Veranstaltung (mit Komma getrennt, z. B. „Wiesn, Oktoberfest, Frühschoppen“; kurze Begriffe
nur als ganzes Wort). Passen mehrere Feste, gewinnt der längere, genauere Begriff; bei Gleichstand wird nichts automatisch
zugeordnet. Der Dialog zeigt beim Eingeben, wie viele Bankbuchungen des Jahres gefunden werden.

**Bankbuchungen dem Festkassabuch zuordnen** – in beiden Konten:

- Beim Import geschieht das automatisch für Wechselgeld, Erlös und Einzahlungen, wenn der **Name der Veranstaltung**
  oder einer ihrer **weiteren Suchbegriffe** im Bank-Text steht (z. B. „Wechselgeld für Wiesnfest“, „Erlös Sonnwendfeuer“, „Zahlungsreferenz: Wiesnfest“).
- Alles andere (z. B. „Wechselgeld retour“) im Festkassabuch über **🏦 Bankbuchung zuordnen**: Die App schlägt Buchungen
  beider Konten rund um das Fest vor, die wahrscheinlichsten sind schon angehakt.
- Oder beim Kontieren einer Buchung im Feld **„Festkassabuch der Veranstaltung“**.
- Eine Art muss man nicht wählen – eine Bankbuchung ist immer eine Überweisung und zählt zum Ergebnis. Die App erkennt
  selbst, ob es Wechselgeld oder eine Bankeinzahlung ist (Art „Bank“ wie im Excel) oder eine
  andere Einnahme/Ausgabe (Art „Überweisung“).
  - Eine Rechnung entweder als Position mit Art *Überweisung* eintragen **oder** die Bankbuchung dem Fest zuordnen –
    nicht beides. Die App warnt, wenn beides mit demselben Betrag vorkommt.
- In der **Feuerwehrkassa** bleibt die V-P-Kontierung davon unabhängig (Wechselgeld-Abhebung 729, Einzahlung 829 wie bisher).
  Die **Mannschaftskassa** hat keine Kontierung – dort gibt es nur die Zuordnung zum Festkassabuch.
- In der Ansicht **Buchungen** zeigt die Spalte *Festkassabuch* bei jeder Buchung, die im Festkassabuch steht,
  **🏦 Fest** – egal ob direkt zugeordnet, als Sponsor-Zahlung oder als Position (Tooltip zeigt, wie; „?“ = nur über
  den Betrag gefunden). Im Buchungsdialog steht dasselbe Fest in der Auswahl; „— nicht zugeordnet —“ und Speichern
  nimmt die Buchung wieder heraus (Position wird entfernt, Sponsor wird wieder offen).
- Auch einer **direkt zugeordneten Bankbuchung** kann man einen Bereich geben (z. B. *Transparente*, *Getränke*): Zeile im
  Festkassabuch antippen → **Bereich im Festkassabuch**. In der Abrechnung steht sie dann unter diesem Bereich.
- Die Spalte **Bereich** im Festkassabuch zeigt, woher eine Zeile kommt: 🏦 *Feuerwehrkassa* / *Mannschaftskassa*
  (ELBA-Import – direkt zugeordnet, Sponsor-Zahlung oder per Abgleich gefunden; „?“ = nur über den Betrag),
  ✍ *manuell* oder 📄 *Excel*; dahinter der Bereich (z. B. Transparente).
- **Alle zugeordneten Bankbuchungen beider Konten stehen als eigene Zeilen (🏦 mit Kontoname) im Festkassabuch** –
  Alle zählen zum Ergebnis.
- Unter **Mehr ▾** gibt es **+ Wechselgeld / + Bankeinzahlung (bar, ohne Bank)** – nur für Bargeld, das nicht über ein Bankkonto läuft – sowie Excel-Übernahme, CSV-Export und „Veranstaltung bearbeiten“.

## Jahresabschluss

1. Alle Umsätze bis 31.12. importieren und kontieren, bis der Zähler auf 0 steht.
   Für den **Feuerwehr-Rechnungsabschluss** müssen alle Buchungen der Feuerwehrkassa einen V-P haben – sonst erscheint ein Hinweis.
2. Im Reiter **Jahresabschluss** den **Saldo laut Kontoauszug per 31.12.** je Konto eintragen.
   Die Differenz zum Endbestand laut Buchungen muss 0 sein.
3. Die Hinweise abarbeiten (unkontierte Buchungen, offene Festkassen, Umbuchungen).
4. **🏛 Rechnungsabschluss drucken** für die Gemeinde, **🖨 Drucken / PDF** (Übersicht beider Konten) für Kassaprüfung
   und Mitgliederversammlung, **⬇ CSV** für Excel. Das Kassabuch eines Kontos druckt man unter *Buchungen* (Konto wählen → 🖨 Kassabuch).
5. **🔒 Jahr abschließen**. Danach ist das Jahr gesperrt, und die Endbestände werden
   als Anfangsbestände ins neue Jahr übernommen.

## Lokal testen (optional, ohne echte Daten)

```bash
npm i -g firebase-tools
firebase emulators:start --project demo-kassenbuch   # in diesem Ordner
python3 -m http.server 5000                          # zweites Terminal
```

Danach <http://localhost:5000/?emulator> öffnen. Nutzer legst du in der Emulator-Oberfläche an
(<http://localhost:4000>), das Profil in `users` wie unter Schritt 3.

Die Rechen- und Importlogik (`lib.js`) hat eigene Tests: `npm test` (Node 20 oder neuer).

## Datenmodell (Firestore)

```
Firestore (ffpkassa)
├── users/{uid}                  Benutzer und Rolle
├── config/allgemein             Briefkopf, Texte für Rechnung/Dankesschreiben
├── config/kategorien            V-P-Kontenplan
├── config/regeln                Kontierungsregeln
├── konten/{id}                  feuerwehr, mannschaft, …
├── jahre/{jahr}                 Anfangsbestände, Kontoauszug, Sperre, Rechnungsnummern
├── buchungen/{id}               Raika-Umsätze beider Konten (alle Jahre)
├── veranstaltungen/{vid}        Feste
│   ├── posten/{pid}             eigene Festkassabuch-Zeilen
│   └── sponsoring/{sid}         Sponsoren / Transparente
└── log/{id}                     Änderungsprotokoll (nur anhängen)

Storage
└── belege/{jahr}/buchung/{buchungId}/{datei}
    belege/{jahr}/posten/{vid}/{pid | sp_sid}/{datei}
```

| Sammlung | Felder |
|---|---|
| `users/{uid}` | name, email, role (`admin` / `kassier` / `fest` / `pruefer` / `kommando`), active |
| `config/allgemein` | ffName, gemeinde, ort, strasse, plzOrt, email, kommandant, kassier, rechnungKonto, steuerhinweis, rechnungText, dankText |
| `config/kategorien` | `list`: Kontenplan [{id, nr, name, art: E/A/U, konto, vp, inaktiv}] |
| `config/regeln` | `list`: Kontierungsregeln [{muster (mit `\|` getrennt), richtung `+`/`-`, konto, kategorie, fest}] |
| `konten/{id}` | name, iban, order, ohneKontierung (Standard: `feuerwehr`, `mannschaft` mit ohneKontierung) |
| `jahre/{jahr}` | anfang {konto: Cent}, bankEnde {konto: Cent}, gesperrt, gesperrtAm, gesperrtVon, endsalden, rechnungNr (Zähler) |
| `buchungen/{id}` | konto, jahr, datum, valuta, betrag (Cent), text, zeitstempel, seq (Zeile im ELBA-Export), quelle (`import`; neue Buchungen nur per Import, `manuell` nur bei Altbestand), datei, importiertAm, importiertVon, importLauf (hält einen Import zusammen, für „Import löschen“) · kategorie → `config/kategorien` · veranstaltung → `veranstaltungen` (direkt zugeordnet), festArt (`kassa` = Art „Bank“ / `bank` = „Überweisung“), festBereich · splits [{betrag, kategorie, veranstaltung, festArt, festBereich, notiz}] · beleg, notiz, belege · geaendertAm, geaendertVon |
| `veranstaltungen/{vid}` | name, jahr, von, bis, ort, verantwortlich, suchbegriffe, status (`offen`/`abgeschlossen`), abgeschlossenAm, abgeschlossenVon |
| `veranstaltungen/{vid}/posten/{pid}` | art (`einnahme`/`ausgabe`/`wechselgeld`/`ablieferung`), datum, zeit, betrag (Cent), text, bereich, beleg, zahlweg (`bar`/`ueberweisung`), ergebnis (zählt ja/nein), quelle (`excel`), weg (Knopf, über den die Position angelegt wurde), buchungId → `buchungen` („+ als Position“), belege, erfasstAm, erfasstVon |
| `veranstaltungen/{vid}/sponsoring/{sid}` | name, zusatz, strasse, plzOrt, email, leistung, betrag (Cent), zahlweg (`ueberweisung`/`bar`), status (`offen`/`bezahlt`), bezahltAm, buchungId → `buchungen`, rechnungsNr, rechnungsDatum, bereich, belege (Fotos), dankGedruckt |
| `log/{id}` | Änderungsprotokoll: uid, name, wann, aktion, text |

Am Dokument stehen Belege als `belege: [{id, name, pfad, typ, groesse, am, von}]`, die Dateien selbst in Storage.

**Zusammenhänge**

- Eine Bankbuchung kommt auf drei Wegen ins Festkassabuch: **direkt** (`buchungen.veranstaltung`), als **Sponsor-Zahlung**
  (`sponsoring.buchungId`) oder als **Position** (`posten.buchungId`). Sie zählt immer nur einmal – gehört sie zu einem Sponsor
  oder einer Position, über diese.
- Festkassabuch, Kassabestand und Ergebnis werden nicht gespeichert, sondern beim Anzeigen aus Posten, bezahlten Sponsoren
  und zugeordneten Bankbuchungen berechnet.
- Konten mit `ohneKontierung` (Mannschaftskassa) gelten immer als kontiert.
- Ist `jahre/{jahr}.gesperrt` gesetzt, verhindern die Firestore-/Storage-Regeln Änderungen an diesem Jahr.
- Was jemand darf, prüfen die Regeln anhand von `users.role` – nicht nur die App.

Alle Beträge werden als ganze **Cent** gespeichert (12,50 € = 1250), damit keine Rundungsfehler entstehen.

## Mögliche Erweiterungen

- Belege (Rechnungen) als Foto/PDF an Buchungen hängen (Firebase Storage)
- Excel-Export mit Formatierung
- Budget/Voranschlag je Kategorie mit Soll-Ist-Vergleich
