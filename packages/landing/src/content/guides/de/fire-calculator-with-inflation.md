---
title: So nutzt du einen FIRE-Rechner mit Inflation
description: Sieh an Beispielen, was Inflation mit deiner FIRE-Zahl und deinem Datum macht, und stell Rendite, Inflation und Ausgaben im MoneyMatter-Planer passend ein.
published: 2026-12-23
related:
  - /features/fire-planner
  - /features/net-worth-tracker
  - /features/investment-tracking
docs:
  - label: FIRE-Planer
    href: https://docs.moneymatter.app/stats/fire-planner/
  - label: So werden Statistiken berechnet
    href: https://docs.moneymatter.app/stats/how-stats-are-calculated/
---

Du gibst 60.000 im Jahr aus und willst nach dem Ende deines Berufslebens jedes Jahr 4 % deiner Ersparnisse entnehmen. Deine FIRE-Zahl ist 60.000 ÷ 0,04 = 1.500.000. Aber du gehst nicht schon dieses Jahr in Rente, und in 20 Jahren bekommst du für 60.000 nicht mehr das Gleiche wie heute.

Dieser Ratgeber zeigt, wie stark das dein Datum verschiebt und wie du die Inflation im FIRE-Planer von MoneyMatter einstellst. Der Planer gehört zum Plus-Tarif.

## Ein Ziel, zwei Schreibweisen

Bei 3 % Inflation pro Jahr kostet derselbe Lebensstil mit jedem Jahrzehnt mehr, also wächst das Ziel mit:

| Rentenbeginn | Jährliche Ausgaben dann | FIRE-Zahl dann | In heutigem Geld |
| ------------ | ----------------------- | -------------- | ---------------- |
| Heute        | 60.000                  | 1.500.000      | 1.500.000        |
| In 10 Jahren | 80.635                  | 2.015.875      | 1.500.000        |
| In 20 Jahren | 108.367                 | 2.709.167      | 1.500.000        |
| In 30 Jahren | 145.636                 | 3.640.894      | 1.500.000        |

Beide Spalten mit der FIRE-Zahl beschreiben dasselbe Leben. MoneyMatter verwendet die letzte. Wenn der Planer 1,5 Mio. anzeigt, meint er 1,5 Mio. in heutiger Kaufkraft, die du mit deiner Miete und deinem Einkauf vergleichen kannst.

## Der Fehler, der Jahre von deinem Datum abzieht

Ein Ziel in heutigem Geld braucht auch eine Rendite in heutigem Geld. Das ist die reale Rendite, also das Wachstum nach Inflation:

**Reale Rendite = (1 + Rendite) ÷ (1 + Inflation) − 1**

Bei 8 % Rendite und 3 % Inflation sind das 1,08 ÷ 1,03 − 1 = 4,85 %.

Angenommen, du hast 200.000 gespart und legst jeden Monat 2.000 für das Ziel von 1.500.000 zurück:

- **Wachstum mit 8 %, Inflation ignoriert:** 16 Jahre 6 Monate.
- **Wachstum mit 4,85 %, nach Inflation:** 22 Jahre 1 Monat.

Der erste Plan liegt mehr als 5 Jahre zu früh. Dein Konto würde an diesem Datum 1.500.000 anzeigen, aber damit könntest du nur das kaufen, was du heute für etwa 921.000 bekommst. Bei einer Entnahmerate von 4 % reicht das für etwa 36.800 im Jahr in heutigem Geld, deutlich weniger als die 60.000, mit denen du geplant hast.

Wenn du einen anderen Rechner nutzt, prüfe, ob er die Rendite vor oder nach Inflation erwartet. Trägst du 8 % in ein Feld ein, das eine reale Rendite erwartet, bekommst du das erste Ergebnis.

## Inflation im Planer einstellen

1. Öffne in der Seitenleiste **Analysen** und dann unter **Investitionen** den Punkt **FIRE**.
2. Such im Bereich **Annahmen** das Feld **Jährliche Rendite (%)**. Auf einem schmalen Bildschirm klickst du auf **Annahmen anpassen**, um den Bereich zu öffnen.
3. Wähle aus, woher deine Rendite kommt.

Deine Wahl entscheidet, wer die Inflationsrate festlegt:

- **Eine Markt-Voreinstellung**, etwa **S&P 500** oder **Weltweiter Aktienmarkt**. Darin sind 3 % US-Inflation enthalten, und du kannst sie nicht ändern. Die Option zeigt beide Werte, zum Beispiel „≈4.9% real (8% nominal, 3% US-Inflation)“.
- **Eines deiner Portfolios**, mit seiner bisherigen jährlichen Rendite. Die **Inflation** stellst du mit einem Regler von 0 % bis 10 % ein.
- **Eine benutzerdefinierte Rendite** von -10 % bis 30 %, mit demselben Regler.

Gib die Rendite vor Inflation ein. Der Planer zieht die Inflation für dich ab. Würdest du sie vorher selbst abziehen, würde sie doppelt zählen.

![Der FIRE-Planer auf einem breiten Bildschirm mit der Zeit bis FIRE, dem Fortschrittsbalken, den Karten der FIRE-Varianten, dem Nettovermögensdiagramm und rechts dem Bereich „Assumptions“](/img/landing/screenshots/features/stats/fire-planner-overview@2x.webp)

## Was, wenn du nicht in den USA lebst?

Wenn deine Preise anders schnell steigen als in den USA, wähle eine benutzerdefinierte Rendite und stell den Regler auf die Inflationsrate deines Landes. Die Voreinstellungen kombinieren US- und weltweite Renditen mit der US-Inflation. Der Plan erstreckt sich über Jahrzehnte, daher passt ein langfristiger Durchschnitt besser als der Wert des letzten Jahres.

Ein Prozentpunkt wiegt schwerer, als es aussieht. Hier ist dasselbe Beispiel mit 200.000 Erspartem, 2.000 im Monat und 8 % Rendite:

| Inflation | Reale Rendite | Zeit bis 1.500.000 in heutigem Geld |
| --------- | ------------- | ----------------------------------- |
| 2 %       | 5,88 %        | 19 Jahre 10 Monate                  |
| 3 %       | 4,85 %        | 22 Jahre 1 Monat                    |
| 4 %       | 3,85 %        | 24 Jahre 11 Monate                  |
| 5 %       | 2,86 %        | 28 Jahre 7 Monate                   |

Niemand weiß, welche Zeile bei dir eintritt. Probier einen Prozentpunkt über und unter deiner Rate aus und schau, ob du mit dem späteren Datum leben könntest.

## Steigt deine monatliche Einzahlung mit der Inflation?

Ja, davon geht der Planer aus: Er behandelt die **Monatliche Einzahlung** als heutiges Geld. 2.000 im Monat bedeutet, dass du jetzt 2.000 sparst und den Betrag jedes Jahr mit der Inflation erhöhst. Das passiert von selbst, wenn dein Gehalt Schritt hält und du denselben Anteil davon sparst.

Richtest du dagegen einen Dauerauftrag über 2.000 ein und änderst ihn nie, dauert es im Beispiel oben 24 Jahre 9 Monate statt 22 Jahre 1 Monat. Der Planer hat keine Einstellung für eine gleichbleibende Einzahlung. Gib also einen niedrigeren Betrag ein, wenn deine nicht wachsen wird.

## Prüfe die Ausgaben hinter dem Ziel

Die Inflation wirkt auf die jährlichen Ausgaben, mit denen du startest. Bei **Auto** nimmt der Planer deine durchschnittlichen Monatsausgaben × 12, aus bis zu 12 deiner letzten vollen Monate. Er braucht mindestens 3.

Dieser Durchschnitt enthält auch Kredit- und Immobilienraten. Wenn deine Hypothek vor dem Ruhestand abbezahlt ist, finanziert der Plan eine Rechnung, die du dann nicht mehr hast, und erhöht sie auch noch mit der Inflation. Füge ihre Kategorie unter **Nicht als Ausgaben gezählt** hinzu, ebenso alles andere, was wegfällt, etwa Kinderbetreuung oder den Arbeitsweg. Du kannst auch eine eigene Zahl eingeben, in heutigen Preisen.

## Warum sieht dein früheres Nettovermögen im Diagramm höher aus?

Das Diagramm rechnet frühere Salden in heutiges Geld um, damit sie zur Prognose passen. Bei 3 % Inflation erscheinen die 100.000, die du vor 10 Jahren hattest, als etwa 134.000. Deine Konten enthalten weiterhin die ursprünglichen Zahlen.

![Das FIRE-Diagramm mit einer durchgezogenen Linie des Nettovermögens bis heute, einer gestrichelten Prognose mit schattierter Bandbreite und der FIRE-Ziellinie](/img/landing/screenshots/features/stats/fire-planner-chart@2x.webp)

## Was, wenn deine Rendite die Inflation nicht schlägt?

Stellst du 3 % Rendite bei 4 % Inflation ein, warnt dich der Planer, dass dein Vermögen in heutigem Geld schrumpft. Durch Sparen kannst du ein Ziel trotzdem erreichen, aber das Wachstum hilft nicht mehr, und der Planer kann Coast FIRE nicht berechnen, weil es allein auf Wachstum beruht.

Das kann dir passieren, wenn du den Großteil deiner Ersparnisse als Bargeld oder Kontoguthaben hältst.

## Was berücksichtigt der Planer nicht?

- **Schwankende Inflation.** Er verwendet eine Rate für den ganzen Plan. Ein paar Jahre hoher Inflation kurz vor oder nach deinem Renteneintritt würden stärker schaden, als der Durchschnitt vermuten lässt.
- **Schwankende Renditen.** Er verwendet auch dieselbe Rendite für jedes Jahr. Die Bandbreite unter **Zeit bis zu FIRE** zeigt dein Datum bei um 2 Punkte höheren oder niedrigeren Renditen.
- **Steuern, Gebühren und Renten.** Wenn eine gesetzliche Rente einen Teil deiner Ausgaben decken wird, weiß der Plan davon nichts.

Sieh das Datum als Schätzung, nicht als Finanzberatung. Prüfe es erneut, wenn sich deine Ausgaben, deine Ersparnisse oder die Inflation in deinem Land ändern.
