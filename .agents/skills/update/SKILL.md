---
name: update
description: Ein ausdrücklich beauftragtes Update von HomeOrganizer für Development oder Production vorbereiten, ausliefern und prüfen. Bei Fragen zum Ablauf nur erklären.
---

# HomeOrganizer aktualisieren

## Auftrag und Ziel

- Ziel, Art und Quelle aus dem Auftrag und dem tatsächlichen Git-Stand ermitteln. Eine genannte PR oder einen Branch gegen die gewünschte Basis prüfen. Sonst den auftragsbezogenen lokalen Diff einschließlich neuer Dateien verwenden.
- Bei sichtbaren oder großen Änderungen standardmäßig ein Popup zeigen. Kleine unsichtbare Änderungen still ausliefern. Eine ausdrückliche Auswahl hat Vorrang.
- Production läuft auf GitHub Pages unter `https://017pixel.github.io/HomeOrganizer/`. Ein Push auf `master` bei `017pixel/HomeOrganizer` startet `.github/workflows/static.yml`. Der Branch `main` ist kein nachgewiesenes Development-Ziel. Bei unklarem Ziel die Workflows und Pages-Konfiguration prüfen. Für Development ohne eigenes Deployment die lokale Vorschau auf einem freien Port verwenden und den lokalen Status deutlich nennen.
- Vor Commit und Push die Freigabe und `github-infos` beachten. Host, Remote, Branch, Status, lokalen und vorgemerkten Diff sowie den entfernten Branch prüfen. Fremde Änderungen sichern und aus dem Release heraushalten. Bei abweichendem Host oder Remote stoppen.

## Ein gemeinsamer Release-Stand

1. Bisherige Live-Version und Cache-Namen prüfen. Nach `versionierungen` die Zielversion in `index.html` bei `window.APP_VERSION` und in `CHANGELOG.md` abgleichen. Eine bereits vorbereitete neue Version beibehalten. Änderungen an Planung oder Wiederholungen kurz erklären.
2. In `sw.js` für jedes Release die Nummer von `homeorganizer-vN` erhöhen. Die relativen Pfade in `PRECACHE` mit den benötigten Dateien abgleichen. Der Pages-Workflow kopiert nur `index.html`, `manifest.json`, `sw.js`, `assets`, `js` und `styles`. Es gibt keinen Build-Schritt.
3. Für ein Popup im Dialog `#release-notes` die Zielversion in `data-version` und Titel eintragen und den Inhalt durch kurze Hinweise zum neuen Stand ersetzen. Für ein stilles Update das Attribut entfernen. In `js/ui/app.js` vergleicht der Start die bisherige IndexedDB-Einstellung `lastAppVersion` mit der neuen Version. Bei Erststart erscheint die Einführung. Der Hinweis soll nur beim passenden Versionswechsel erscheinen und beim nächsten Start ausbleiben.
4. App, Versionsangabe, Changelog, Popup-Verhalten und Offline-Cache zusammen ausliefern. Die IndexedDB-Version nur bei einer Änderung der Datenstruktur mit passender Migration erhöhen.

## Prüfung und Auslieferung

- Die Prüftiefe folgt dem Diff vor den Release-Metadaten. Die vorhandenen Befehle sind `npm run test:unit` und `npm run test:visual -- --workers=2`. Einzelne Browserfälle lassen sich per `-g` auswählen. Bei belegtem Port 4174 mit `E2E_PORT` einen freien Port wählen. Bei XL einmal die vollständigen Tests samt Datenregression ausführen. Vor dem vollen Lauf Ressourcen prüfen und die eigene Vorschau schließen.
- Die Erwartungen für den Versionswechsel in `tests/regression.spec.js` an die bisherige Version und die gewählte Art anpassen. Den Erststart, den Wechsel mit Bestandsdaten, das zweite Öffnen und bei Cache-Änderungen den Offline-Neustart prüfen. Bei sichtbaren Änderungen `show-me` verwenden. Dafür isolierte Testdaten und einen eigenen lokalen Server nutzen.
- Vor dem freigegebenen Push den vorgemerkten Diff prüfen. Nach dem Push den entfernten Commit, den Pages-Deploy und den unabhängigen Testlauf kontrollieren. Bei blockierter CI die Ursache einmal feststellen und lokal sowie live prüfen. Ein erfolgreicher Push allein bestätigt keine Auslieferung.
- Die tatsächliche Pages-URL mit `gh api repos/017pixel/HomeOrganizer/pages --jq .html_url` ermitteln. Im frischen T3-Browser die Startseite öffnen und `window.APP_VERSION`, `window.__appReady`, Navigation und geladenen Cache prüfen. Bei einem alten Cache die aktive Service-Worker-Version kontrollieren und nach Aktivierung erneut öffnen. Ergänzend HTML, Service Worker und geänderte Dateien per HTTP mit dem Commit vergleichen. Bei Abweichungen die noch fehlende Live-Bestätigung nennen.
- Im Abschluss Ziel, Art, Version, Commit, Live-URL, Tests, Branch, Worktree, gegebenenfalls PR und offene Punkte nennen.
