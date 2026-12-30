# JailCheck: Statusdaten

`status.json` enthält die gepflegten Bewertungen der App JailCheck. Die App lädt sie beim Öffnen und bei der Hintergrundprüfung.

Dieses Repository enthält nur Texte und Verweise, keine Exploits, keine Jailbreak-Software und keine IPAs.

## Ändern

1. `status.json` öffnen und bearbeiten.
2. `updated` auf das heutige Datum setzen (`JJJJ-MM-TT`). Eine Datei mit älterem Datum als die in der App mitgelieferte ignoriert die App.
3. Speichern (Commit). Bis die App den neuen Stand sieht, können einige Minuten vergehen.

## Regeln

- Jeder Text steht auf Deutsch (`de`) und Englisch (`en`).
- `state` ist `documented` (Belegt), `partial` (Teilweise belegt) oder `unverified` (Nicht überprüfbar). Ohne Beleg gilt immer `unverified`.
- Belege dürfen nur von `apple.com` oder `github.com` stammen. Sonst lehnt die App die ganze Datei ab und behält den letzten gültigen Stand.
