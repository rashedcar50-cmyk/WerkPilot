# Tabellen für das Kassenbuch (angewendet am 29.11.2026 nach Freigabe des Inhabers)

Das Kassenbuch (`js/cash.js`) braucht einen dauerhaften, je Werkstatt getrennten Speicher.
Die SQL-Datei wurde am 29.11.2026 im Supabase-Projekt ausgeführt (Freigabe
des Inhabers im Chat, 16:21 Uhr).

- `cash_entries`: eine Zeile je Kassenbewegung, fortlaufende Nummer je Werkstatt, nur Einfügen
  (kein UPDATE, kein DELETE), TSE-Daten in `tse`.
- `cash_closings`: eine Zeile je Tagesabschluss, nur Einfügen.
- Zugriff wie bei den übrigen Tabellen: nur Mitglieder der Werkstatt (`company_memberships`).
