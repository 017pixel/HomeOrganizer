# HomeOrganizer 2.1.0

## Messung am 23.12.2026

Ausgangsstand 8b57444 und lokaler Arbeitsstand auf demselben Rechner im T3-Browser (Chromium 158, Linux). Die Werte sind Mediane aus sieben Läufen nach einem Aufwärmdurchgang. Jeder Durchgang verwendet eine neue IndexedDB. Die Testdaten enthalten 100 freie Aufgaben, 365 vergangene Tage mit je drei erledigten Aufgaben und 35 Tage Vorschau.

| Vorgang | Vorher in ms | Jetzt in ms | Faktor |
| --- | ---: | ---: | ---: |
| 35 Tage planen | 307,0 | 7,9 | 38,9× |
| 35 Tage neu planen | 351,3 | 8,9 | 39,5× |
| Startlogik | 171,6 | 7,4 | 23,2× |
| Wochenansicht | 23,4 | 1,7 | 13,8× |
| 100 Aufgaben anzeigen | 9,3 | 0,8 | 11,6× |
| 35 Pläne prüfen | 22,7 | 2,0 | 11,3× |
| Sicherung importieren | 175,1 | 19,9 | 8,8× |
| Statistik öffnen | 159,0 | 19,8 | 8,0× |
| Tagesplan anzeigen | 2,2 | 1,1 | 2,0× |
| Statistik erneut öffnen | 152,3 | < 0,1 | unter Messauflösung |
| Liste erneut öffnen | 9,3 | < 0,1 | unter Messauflösung |

Die Startzeit läuft von DOMContentLoaded bis zur Einsatzbereitschaft mit den Beispielaufgaben. Danach folgen Import, Planung, erneute Prüfung, Neuplanung, Statistik, Woche, Liste und Tagesplan. Zuletzt werden Statistik und Liste ohne Änderung der Daten erneut geöffnet. Diese Ansichten können die vorhandenen Elemente wiederverwenden. Bei der ersten Anzeige der Liste steht der Aufgabenbestand aus der Neuplanung bereits zur Verfügung.

Gemessen wird die Ausführungszeit der jeweiligen Funktion inklusive Datenbankzugriff und Aufbau der Elemente. Netzwerk, Bildaufbau und die Dauer sichtbarer Übergänge sind ausgeschlossen. Die Messung im ausgeblendeten Testfenster ist keine Aussage über die Bildrate auf einem Mobilgerät. Beim erneuten Öffnen lagen die Mediane unterhalb der Messauflösung. Dafür ist kein belastbarer Faktor berechenbar.

Das Ziel einer zehnfachen Beschleunigung wurde bei sechs von neun messbaren Vorgängen erreicht. Für den Import, die erste Statistik und den Tagesplan bleibt es offen. Der unkomprimierte Umfang der beim Installieren vorgeladenen Dateien ist von 1.763.336 auf rund 325.000 Byte gesunken. Die Symbolgrößen entsprechen den Dateinamen.

## Wiederholen

1. Lokal die jeweilige Version auf einem freien Port unter 127.0.0.1 starten und die Startseite öffnen.
2. Den Inhalt von [test/benchmark.js](../test/benchmark.js) in der Browserkonsole ausführen. Für beide Stände dasselbe Skript verwenden.
3. Das Ergebnis enthält die Einzelwerte unter `samples` und die Mediane unter `median`. Die Testdatenbanken werden nach jedem Lauf geschlossen und gelöscht.

## Abnahme

36 Logiktests und 19 Browser-Tests unter Chromium, darunter Offline-Neustart, Bestandsdaten, abgebrochene Importe, volle Tage, kurze Pläne, Wischabbruch, Mehrfachtippen und Kalendergrenzen. Die visuelle Prüfung umfasste beide Farbschemata, 320, 390 und 768 Pixel sowie kurze Ansichten und Querformat. Die Bildschirmtastatur wurde über eine reduzierte Höhe angenähert. Installation unter iOS und Android auf echten Geräten sowie eine produktive Auslieferung wurden nicht geprüft.
