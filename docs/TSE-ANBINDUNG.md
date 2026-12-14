# Tabah Werkstatt und fiskaly SIGN DE v2

Stand der Implementierung 1.77.20 für den geplanten Start im Januar 2027. Vor der ersten echten Barzahlung müssen der Betreiber, die Steuerberatung und fiskaly die TEST-Abnahme abschließen. Die Software enthält weder Anbieterzugänge noch einen TSE-Simulator. Ohne funktionsfähige Anbindung bleibt Bargeld gesperrt. Die Umsatzsteuerdateien sind Arbeitsunterlagen ohne DSFinV-K-Zertifizierung.

## 1. Technische Vorbereitung durch den Plattformbetreiber

1. Datenbank sichern, alle Geräte synchronisieren und alte Barzahlungen abgleichen. Im Testprojekt die vorhandenen Migrationen bis einschließlich 0014 prüfen. Offene Reservierungen vor dem Wechsel mit dem bisherigen System abschließen. Alte Kassen ohne fiskaly-Zuordnung bleiben als Historie erhalten. Für neue Kassen eine freie Kassen-ID wählen.
2. Im Supabase SQL Editor zuerst `supabase/migrations/0015_server_cash_payments.sql` als Ganzes ausführen, sofern sie fehlt. Diese Migration sperrt Tabellen und prüft Zahlungsaltbestände. Bei Abweichungen abbrechen und die Ursachen klären. Anschließend `supabase/migrations/0016_fiskaly.sql` als Ganzes ausführen. Bereits ausgeführte Migrationen nicht wiederholen.
3. In Supabase unter den API-Einstellungen prüfen, dass `wp_edge` **nicht** unter den freigegebenen Schemas steht. Die Anwendung darf diese Funktionen nicht über PostgREST aufrufen. Die alte direkte Ausführung von `wp_cash_begin`, `wp_cash_finish` und `wp_cash_abort` wird entzogen. Alle Geräte auf die neue App-Version aktualisieren.
4. Die Supabase Edge Function `fiscal` einschließlich der beiden lokalen Module für das richtige Projekt bereitstellen. Im verknüpften Projekt ist der CLI-Befehl `supabase functions deploy fiscal`. Die Plattform muss `SUPABASE_URL`, `SUPABASE_ANON_KEY` und `SUPABASE_DB_URL` bereitstellen. Die direkte PostgreSQL-Verbindung muss TLS und Transaktionen unterstützen. Die Function prüft das Benutzer-JWT bei Supabase Auth und die Berechtigung über den Client des Aufrufers. Für die privaten SQL-Aufrufe verwendet sie pro Transaktion die Rolle `authenticated` mit der geprüften Benutzer-ID. Keine Buchung über die Service-Rolle. Zugriff auf den Funktionscode und die Projekt-Secrets streng beschränken.
5. Die Function darf weder Anfragen noch Antworten protokollieren. Kein Payload-Logging in vorgeschalteten Proxys oder Fehlerdiensten einschalten. Supabase-JWT-Verifikation für das Projekt mit einem echten Benutzer prüfen. Bei 401 zuerst Auth-Konfiguration und aktive Sitzung prüfen.
6. Erst nach erfolgter TEST-Abnahme die Produktionsumgebung vorbereiten. Deployment, SQL und Zugangsdaten sind getrennte Arbeitsschritte. Die reine Installation der App aktiviert keine Kasse.

## 2. Am Tag des Vertragsabschlusses

Für jede rechtlich selbstständige Werkstatt im fiskaly HUB die zugehörige Organisation bzw. verwaltete Organisation und das richtige Steuerpflichtigenkonto prüfen. Die Werkstatt benötigt eigene Zugänge, eine eigene TSS und je elektronischem Aufzeichnungssystem einen eigenen Client. TEST und LIVE strikt trennen. Mit fiskaly die zulässige Mandantenstruktur, Kosten, Zertifizierung, Standorte und Aufbewahrung vereinbaren.

Im Supabase Dashboard unter **Edge Functions → Secrets** das passende Paar hinterlegen. Niemals Schlüssel in Tabah Werkstatt, Git, Chat, Screenshots oder der Shell-Historie ablegen.

| Geltungsbereich | Secret-Namen |
|---|---|
| Hauptwerkstatt mit interner ID `de` | `FISKALY_API_KEY` und `FISKALY_API_SECRET` |
| Abweichende Hauptwerkstatt | zusätzlich `FISKALY_COMPANY_ID` mit der tatsächlichen internen ID |
| Eigene Werkstattzugänge | `FISKALY_API_KEY_<HEX>` und `FISKALY_API_SECRET_<HEX>` |

`<HEX>` ist die interne `company_id` als UTF-8-Bytes in Großbuchstaben-Hex, ohne Trennzeichen. Für die ID `de` ist der Suffix `6465`. Die ID ist kein Schlüssel. Bei Bedarf lokal mit `Buffer.from(companyId, 'utf8').toString('hex').toUpperCase()` in Node ermitteln. Die werkstattspezifische Zuordnung hat Vorrang. Ein unvollständiges Paar sperrt den Zugriff. Andere Werkstätten erben das Standardpaar niemals.

Beide Werte zusammen aktualisieren. Bei Rotation aktive Function-Instanzen neu bereitstellen, damit alte Bearer-Token aus dem Speicher verschwinden. Vor dem Wechsel alle offenen Vorgänge aufarbeiten. TEST oder LIVE folgt aus dem Anmeldeergebnis von fiskaly. Es gibt keinen Umschalter, der einen Testschlüssel zu einem Live-Schlüssel macht.

## 3. Einrichtung in Tabah Werkstatt

1. Als Manager oder Entwickler der richtigen Werkstatt anmelden, Steuerdaten, vollständigen Firmennamen und Anschrift prüfen. **Einstellungen → TSE → TSE-Status aktualisieren** aufrufen. Die Umgebung muss vor der Abnahme deutlich als TEST gekennzeichnet sein.
2. **TSS anlegen / PUK abrufen** bestätigen. Die Admin-PUK sofort in einem geeigneten externen Passworttresor der Werkstatt sichern. Keine Ablage in einer Werkstattnotiz. Bei abgerissener Antwort denselben Schritt wiederholen. Die TSS-ID ist bereits reserviert. Solange die TSS im Zustand CREATED ist, erlaubt fiskaly die Wiederherstellung der PUK. Nach der Bereitstellung ist dies nicht mehr möglich.
3. Erst nach bestätigter Sicherung **Bereitstellen** wählen. Der Wechsel nach UNINITIALIZED kann länger als 30 Sekunden dauern. Bei Unterbrechung Status neu laden und den angebotenen Schritt fortsetzen.
4. Über **PIN setzen / zurücksetzen** PUK und neue Admin-PIN mit mindestens sechs Zeichen eingeben. PIN außerhalb der App sicher verwahren. Tabah Werkstatt speichert weder PIN noch PUK. Danach **Initialisieren** mit der PIN wählen. Nach fehlgeschlagener Anmeldung keine PIN durchprobieren. Nach fünf Fehlversuchen kann eine Entsperrung mit der PUK nötig sein.
5. **Kasse anlegen / ersetzen** wählen. Stabile interne Kassen-ID, tatsächliche eindeutige Seriennummer des Aufzeichnungssystems, Name, Standort und PIN eintragen. Im Status REGISTERED und die Zuordnung zur richtigen Kasse prüfen. Bei Unterbrechung **Registrierung fortsetzen** mit unveränderten Daten. Eine andere physische Kasse braucht eine eigene Zuordnung.
6. **Signierten Test ausführen** nur in TEST. Das ist ein Trainingsvorgang mit eigener stabiler UUID, ohne Rechnungszahlung oder Kassenumsatz. Ein erneuter Aufruf zeigt den gespeicherten Testbeleg. Nummer, beide Seriennummern, Signaturzähler, Zeitformat, Signatur, öffentlichen Schlüssel und QR-Code mit fiskaly prüfen. Echte Belege niemals im TEST-System erfassen. Normale Barbuchungen im TEST-System verändern dessen Tabah Werkstatt-Daten. Dafür ausschließlich ein getrenntes Testprojekt mit Testrechnungen verwenden.
7. Zusätzlich im Testprojekt eine aktuelle Barverkaufsrechnung, eine ältere offene Rechnung, Gegenbuchung, zwei Kassen, Zählabschluss, Ausfall und Wiederaufnahme sowie einen Nachdruck prüfen. Einen gedruckten QR-Code mit dem Prüfwerkzeug des Anbieters lesen. Erst nach Abnahme Bargeld freigeben.

## 4. Betrieb und Fehlerfälle

- Im Kassenbuch vor jeder Buchung die richtige Kasse und Umgebung prüfen. Bei mehreren Kassen die Kasse des Geräts auswählen. Der Tagesabschluss erfordert einen gezählten Bestand und darf keine offene Reservierung haben.
- Bei unklarem Ergebnis keine zweite Zahlung anlegen. Kassenbuch aktualisieren und die vorhandene Reservierung **Abgleichen**. Die ursprüngliche UUID bleibt erhalten. Bei ACTIVE setzt der Abgleich denselben Vorgang fort, bei FINISHED übernimmt er die vorhandene Signatur. Bei unklarer Antwort bleibt die Reservierung offen. Ein bereits signierter Vorgang kann nur über eine fachlich zulässige Gegenbuchung berichtigt werden.
- **Abbruch prüfen** nur mit dokumentiertem Grund. Erst die bestätigte Stornierung beim Anbieter erlaubt den lokalen Abschluss als abgebrochen. Bei widersprüchlichem Status die Kasse sperren und den Betreiber einschalten.
- Für eine vorhandene Reservierung bei erreichbarem Tabah Werkstatt-Server **Ausfall dokumentieren** wählen. Beginn, Ursache, betroffene Kasse und Maßnahmen festhalten. Der vorläufige Beleg zeigt „TSE ausgefallen“. Nach Wiederherstellung abgleichen, Abschluss und Ausfallnachweis gemeinsam aufbewahren. Diese Funktion ersetzt weder eine vollständige Offline-Kasse noch ein genehmigtes Notverfahren. Bei Ausfall des Tabah Werkstatt-Servers oder ohne Reservierung keine ungesicherte Zahlung in Tabah Werkstatt erfassen. Vorab mit Steuerberatung und Anbieter ein Ersatzverfahren vereinbaren.
- Beim Kassenwechsel offene Vorgänge und Zählabschluss erledigen. In den Einstellungen die alte Kasse mit Grund und PIN stilllegen. Danach neue Seriennummer registrieren. Die alte Zuordnung und Belege bleiben erhalten. Bei Stilllegung der letzten Kasse die TSS nur mit ausdrücklicher Freigabe, nach Export und Sicherung, dauerhaft deaktivieren. Das ist unwiderruflich. Bei unterbrochenem Vorgang denselben Schritt fortsetzen.

## 5. Von TEST zu LIVE und neue Kunden

Am sichersten sind getrennte Supabase-Projekte für Test und Produktion. In Produktion die Migrationen und Function prüfen, dann das LIVE-Paar der richtigen Organisation eintragen und die Schritte zur TSS- und Kassenanlage mit einer **neuen** TSS und neuen Client-IDs wiederholen. Den Trainingsbutton gibt es ausschließlich in TEST. In LIVE keine erfundenen Testumsätze buchen. Beim ersten echten Vorgang Signatur und Beleg kontrollieren.

**Regel für Testbuchungen (Prüfung 13.12.2026):** Eine TEST-Signatur ist kein Steuernachweis. Die Function verweigert deshalb in TEST jede Buchung, die eine echte Rechnung ausgleicht (`TEST_INVOICE_REFUSED`). Im Produktionsprojekt zusätzlich das Secret `FISCAL_REQUIRE_LIVE=1` setzen: dann verweigert die Function jedes TEST-Schlüsselpaar vollständig (`LIVE_REQUIRED`), es können keine Testbuchungen in den Produktivbestand gelangen. Vollständige Testläufe (Verkauf, Rückgabe, Einzahlung, Entnahme, Abschluss) gehören in ein **eigenes Test-Projekt**. Das kostenlose Supabase-Konto erlaubt zwei aktive Projekte.

Falls dasselbe Projekt verwendet wird, zuerst mit den bisherigen TEST-Zugängen alle Testkassen stilllegen und die TEST-TSS deaktivieren. Erst dann das Paar wechseln. Keine Testumsätze in den Produktivbestand übernehmen. Historische Daten werden nicht automatisch gelöscht oder umklassifiziert. Bei einer Abweichung zwischen gespeicherter und gemeldeter Umgebung blockiert die Function. Zuerst die alte Zuordnung mit dem bisherigen Zugang abschließen.

Für jeden neuen Werkstattkunden die interne ID und Mitgliedschaften prüfen, eigene fiskaly-Organisation und eigenes Secret-Paar einrichten und die Abnahme je Werkstatt wiederholen. Die Werkstatt verwaltet PIN und PUK selbst. Keine Zugangsdaten einer anderen Werkstatt weitergeben oder wiederverwenden.

## 6. Finanzamt und fachliche Abnahme

Für 2027 gilt nach [§ 146a Abs. 4 AO](https://www.gesetze-im-internet.de/ao_1977/__146a.html) grundsätzlich die elektronische Mitteilung **innerhalb eines Monats nach Anschaffung oder Außerbetriebnahme**. Je Steuerpflichtigem und Betriebsstätte in Mein ELSTER das Formular „Mitteilung über elektronische Aufzeichnungssysteme (§ 146a Absatz 4 AO)“ verwenden. Die vollständige Zuordnung aller betroffenen Systeme der Betriebsstätte prüfen und das Übertragungsprotokoll aufbewahren. Tabah Werkstatt meldet nichts automatisch.

Benötigt werden insbesondere Name, Steuernummer, Betriebsstätte, Art und Anzahl der Aufzeichnungssysteme, deren Seriennummern, Anschaffungs- und gegebenenfalls Außerbetriebnahmedaten sowie TSE-Art, Seriennummer und Zertifizierungsangaben aus den Anbieterunterlagen. Miet- und Leasingfälle, Fristbeginn, Änderungen und die aktuellen Formularanforderungen mit der Steuerberatung klären.

Vor Freigabe [§ 6 KassenSichV](https://www.gesetze-im-internet.de/kassensichv/__6.html), Beleglayout, elektronische Zustimmung, Prüfwert und Ausfallverfahren prüfen. Die vorgeschlagene Zuordnung in `process.mjs` behandelt spätere Forderungseingänge und reine Ein-/Auszahlungen im NULL-Betragsfeld ohne erneute Umsatzsteuer. Belegart, Teilzahlungen, Rückzahlungen, Geldtransit, Anzahlungen, Sondersteuersätze und Kassenbewegungen einer UG fachlich bestätigen lassen. Keine automatische Privatentnahme. Freie Rückzahlungen ohne Gegenbuchungsbezug sind bis zur Klärung gesperrt. DSFinV-K 2.4 ist voreingestellt. Der getrennte 3.0-Entwurf signiert keine Vorgänge, bis die endgültige V2-Prozesskodierung und Anbieterunterstützung geprüft wurden.

API-Referenzen: [SIGN DE v2](https://workspace.fiskaly.com/api/sign-de/) und [OpenAPI-Spezifikation](https://workspace.fiskaly.com/specs/sign-de-v2.json). Die technische Implementierung ersetzt keine steuerliche oder rechtliche Abnahme.
