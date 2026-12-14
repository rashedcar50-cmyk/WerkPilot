# Edge Functions (Tabah Werkstatt)

## Dokumentenerkennung: `expense-ocr`, `purchase-ocr`, `vehicle-ocr`, `schein-ocr`, `autosiastik-scan`

Stand 14.12.2026 (Prüfung H24):

- **Im Repository:** Jede Funktion beantwortet nur Anfragen eines angemeldeten Benutzers von Tabah Werkstatt
  (`signedIn`). Die App sendet dafür ab Version 1.77.45 das Sitzungs-Token im Anfragetext (`userToken`).
  Der öffentliche Schlüssel allein genügt nicht mehr.
- **In Produktion (Supabase-Projekt WerkPilot):** läuft noch der Stand **ohne** diese Prüfung.
  `expense-ocr`, `purchase-ocr`, `vehicle-ocr` entsprechen Commit `765cf80` (aus dem Dashboard abgeschrieben,
  Leerzeilen und Einrückung normalisiert). Ob `schein-ocr` und `autosiastik-scan` in Produktion dem
  Repository entsprechen, ist vor dem Veröffentlichen zu vergleichen.

## Reihenfolge beim Veröffentlichen

1. App 1.77.45 (oder neuer) ist veröffentlicht und die Geräte der Werkstätten haben sie geladen (ältere Versionen senden
   kein `userToken` und bekämen nach Schritt 3 die Antwort 401).
2. Funktionen im Projekt WerkPilot-TEST veröffentlichen und prüfen: ohne Token 401, mit dem Token eines
   angemeldeten Benutzers die normale Antwort.
3. Erst danach in Produktion veröffentlichen. Schlüssel (OPENAI_API_KEY, AUTOSIASTIK_ACCESS_KEY) bleiben
   Supabase-Secrets und werden nur vom Inhaber eingetragen.

Noch offen: Begrenzung der Anfragen je Werkstatt (braucht eine Tabelle, also eine Migration).
