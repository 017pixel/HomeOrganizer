# Wiederholende Aufgaben (Fest vs. Frei)

## Begriffe
- **Freie Aufgabe**: Keine Wiederholung. Wird (wie bisher) über die Dauer in den Tagesplan gemischt und kann über „Tauschen“ oder durch Wischen nach links getauscht werden.
- **Feste Aufgabe**: Hat ein Wiederholungsmuster und damit einen **nächsten Termin**. Feste Aufgaben werden im Tagesplan **vor** freien Aufgaben eingeplant und sind **nicht tauschbar**.

## Wiederholungsmuster
Die App unterstützt folgende Muster:
- Mehrmals pro Woche (Wochentage auswählen)
- Einmal pro Woche (genau ein Wochentag)
- Alle 2 Wochen (genau ein Wochentag)
- Einmal pro Monat (Datum 1–28)
- Einmal pro Quartal
- Einmal pro Halbjahr
- Einmal pro Jahr
- Eigenes Intervall (Tage/Wochen/Monate)

Hinweis: Monatstage sind auf **1–28** begrenzt, um ungültige Termine in kurzen Monaten zu vermeiden.

## Planungslogik (max. 3 Aufgaben pro Tag)
- Pro Tag werden **maximal 3 Aufgaben** geplant.
- Feste Termine haben Vorrang. Pro Tag kommt höchstens eine tägliche Wiederholung in den Plan. Bei sonst gleichen Fälligkeiten wechselt die Auswahl.
- Wenn alle drei Plätze belegt sind, haben übrige feste Termine am Folgetag Vorrang. Die Vorschau verändert die gespeicherten Fälligkeiten nicht.
- Freie Plätze gehen zuerst an seltener genutzte Aufgaben. Bei Gleichstand werden passende Dauern bevorzugt. Das Zeitbudget ist ein Richtwert.

## Datenmodell (IndexedDB)
Aufgaben werden in `tasks` gespeichert und optional um folgende Felder erweitert:
- `repeat`: Wiederholungsdefinition (z.B. wöchentlich/monatlich/custom)
- `nextDue`: nächstes Fälligkeitsdatum als `YYYY-MM-DD`
- `lastCompletedDue`: zuletzt erledigte Fälligkeit als `YYYY-MM-DD`

Zusätzlich existiert ein Index `tasks.nextDue` zur effizienteren Abfrage von fälligen Aufgaben.

## Edge-Cases & Fehlerbehandlung
- Ungültige Wiederholungsdefinitionen werden beim Berechnen abgefangen und als **nicht wiederholend** behandelt; die Aufgabe bleibt nutzbar.
- Uhrzeit ist optional und dient der Anzeige; die Planung bleibt tagebasiert (max. 3/Tag).

