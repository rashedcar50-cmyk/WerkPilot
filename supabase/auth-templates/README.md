# E-Mail-Vorlagen für Supabase Auth (Owner 04.12.2026)

Im Supabase-Dashboard unter Authentication → Emails → Templates eintragen:

| Vorlage | Betreff | Datei |
|---|---|---|
| Invite user | Ihr Zugang zu Tabah Werkstatt – bitte Passwort festlegen | invite.html |
| Reset password | Neues Passwort für Tabah Werkstatt | recovery.html |

Der Link führt auf `https://werkstatt.teiltool24.de/?th=<token hash>&type=invite|recovery`.
Das Öffnen der Seite verbraucht den Link nicht (Mail-Scanner); erst beim Speichern des
Passworts prüft der Server den Token (`verifyOtp`, js/auth.js).
Gültigkeit: Authentication → Providers → Email → "Email OTP Expiration" = 86400 Sekunden (24 h).
Keine Bankdaten in diese Vorlagen (öffentliches Repository).
