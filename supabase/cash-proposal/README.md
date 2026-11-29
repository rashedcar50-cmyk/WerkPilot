# Vorschlag: Tabellen für das Kassenbuch (NICHT angewendet)

Das Kassenbuch (`js/cash.js`) braucht einen dauerhaften, je Werkstatt getrennten Speicher.
Diese SQL-Datei ist ein Vorschlag und wurde nicht ausgeführt. Sie wird erst nach Freigabe
durch den Inhaber angewendet (Schemaänderungen sind von der Dauerfreigabe ausgenommen).

- `cash_entries`: eine Zeile je Kassenbewegung, fortlaufende Nummer je Werkstatt, nur Einfügen
  (kein UPDATE, kein DELETE), TSE-Daten in `tse`.
- `cash_closings`: eine Zeile je Tagesabschluss, nur Einfügen.
- Zugriff wie bei den übrigen Tabellen: nur Mitglieder der Werkstatt (`company_memberships`).
