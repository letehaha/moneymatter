---
title: So nutzt du eine Finanz-App auf deinem Mac
description: Nutze MoneyMatter auf dem Mac ohne Download, lege es als eigene App ins Dock, übernimm deinen Verlauf aus einer anderen App und halte dein iPhone synchron.
published: 2026-11-25
updated: 2026-12-23
related:
  - /features/dashboard
  - /features/import-transactions
  - /features/export-and-backup
docs:
  - label: Schnellstart
    href: https://docs.moneymatter.app/getting-started/quick-start/
  - label: Weitere Importquellen
    href: https://docs.moneymatter.app/import/other-import-sources/
  - label: Zahlungsautomatisierungen auf dem iPhone
    href: https://docs.moneymatter.app/iphone/payment-automations/
---

Finanzsoftware für den Mac hieß früher: ein Download, eine Lizenz und eine Datendatei, die du selbst sichern musstest. MoneyMatter funktioniert anders. Es läuft in deinem Browser, du musst also nichts installieren, und deine Daten liegen in deinem Konto, sodass dein Mac, dein iPhone und jeder andere Computer dieselben Zahlen zeigen.

## In welchen Browsern läuft MoneyMatter auf dem Mac?

Registriere dich auf moneymatter.app in Safari, Chrome, Firefox oder Edge. Es funktioniert auf Macs mit Intel und Apple Silicon gleich, und es gibt keine Updates zu installieren: Du hast immer die aktuelle Version.

MoneyMatter braucht eine Internetverbindung. Einen Offline-Modus gibt es nicht.

![Das MoneyMatter-Dashboard mit Seitenleiste, Liste der Kontosalden und den Widgets „Balance trend“, „Latest Transactions“, „Cash Flow“, „Expenses Structure“ und „Categories Watchlist“](/img/landing/screenshots/features/getting-started/app-overview@2x.webp)

## Kann MoneyMatter als eigene App im Dock laufen?

Du kannst MoneyMatter ein eigenes Fenster und ein eigenes Dock-Symbol geben, sodass es neben deinen anderen Apps liegt, statt sich zwischen Browser-Tabs zu verstecken.

- **Safari** (macOS Sonoma oder neuer): Öffne MoneyMatter und wähle **Ablage** → **Zum Dock hinzufügen**.
- **Chrome**: Öffne MoneyMatter, klicke auf das Menü ⋮ und dann auf **Streamen, speichern und teilen** → **Seite als App installieren**.

Öffne es wie jede andere App über das Dock, Launchpad oder Spotlight. Es öffnet sich ohne die Adressleiste und die Tabs des Browsers.

## Wie bekommst du Zahlungserinnerungen auf deinem Mac?

Öffne **Einstellungen** → **Benachrichtigungen**, schalte **Browser-Benachrichtigungen auf diesem Gerät** ein und klicke auf **Erlauben** oder **Zulassen**, je nach Browser. MoneyMatter kann dich dann an eine anstehende Zahlung, einen Kursalarm deiner Watchlist, eine Warnung vor nicht realisierten Verlusten oder eine Einladung erinnern, auch wenn sein Fenster geschlossen ist.

Wenn du den Browser beendest, hängt das Weitere davon ab, welchen du verwendest:

| Browser                   | Wenn der Browser beendet ist                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------- |
| Safari                    | Benachrichtigungen kommen trotzdem an                                                         |
| Chrome, Edge oder Firefox | Benachrichtigungen warten bis zu 24 Stunden und kommen an, wenn du den Browser wieder öffnest |

Wenn du Chrome nach einem langen Wochenende öffnest, sind die älteren Pop-ups weg, aber jede Benachrichtigung steht weiterhin unter der Glocke in MoneyMatter. Benachrichtigungen schaltest du in jedem Browser separat ein. Klicke auf derselben Seite auf **Testbenachrichtigung senden**, um zu prüfen, ob sie auf deinem Mac ankommen.

## Erfasse Transaktionen per Tastatur

Diese Tastenkombinationen funktionieren, während das Transaktionsformular geöffnet ist:

| Tastenkombination           | Was sie bewirkt                                                          |
| --------------------------- | ------------------------------------------------------------------------ |
| ⌘ + Eingabetaste            | Speichert die Transaktion                                                |
| ⌘ + Umschalt + Eingabetaste | Erstellt die Transaktion und lässt das Formular für die nächste geöffnet |
| ⌘ + D                       | Dupliziert die Transaktion, die du gerade bearbeitest                    |
| ⌥ Wahltaste + T             | Öffnet deine Vorlagen, wenn du eine Ausgabe oder Einnahme hinzufügst     |

Angenommen, du hast fünf Barzahlungsbelege vom Samstag. Klicke oben in der App auf **Transaktion hinzufügen**, fülle die erste Transaktion aus und drücke ⌘ + Umschalt + Eingabetaste. Das Formular wird geleert, behält aber das Konto, das Datum und die Zahlungsart, sodass du für die anderen vier nur noch den Betrag, die Kategorie und den Zahlungsempfänger eingibst.

## Kannst du deinen Verlauf aus einer anderen App übernehmen?

Wenn du von einer anderen Finanz-App wechselst, musst du nicht bei null anfangen:

- **CSV-, OFX- oder QFX-Dateien**, die Banken und viele Finanz-Apps exportieren können. Bei einer CSV-Datei ordnest du die Spalten zu, und MoneyMatter markiert wahrscheinliche Duplikate, bevor etwas gespeichert wird.
- **YNAB, Wallet by BudgetBakers und Microsoft Money** haben eigene Importer.
- **PDF-Kontoauszüge, Screenshots von Banking-Apps und Fotos von Papierauszügen** gehen durch die KI, die dir die Transaktionen auflistet, damit du sie prüfst, bevor etwas gespeichert wird.

Jeder Import hat eine Größenbeschränkung. Ist eine CSV-Datei größer, teile sie auf und importiere die Teile nacheinander:

| Datei                                         | Limit                           |
| --------------------------------------------- | ------------------------------- |
| CSV von einer Bank oder aus einer anderen App | 10 MB und 50.000 Transaktionen  |
| OFX oder QFX                                  | 10 MB und 100.000 Transaktionen |
| Microsoft Money (.mny)                        | 50 MB und 100.000 Transaktionen |
| PDF-Kontoauszug, Screenshot oder Foto         | Etwa 7,5 MB pro Datei           |

Drei Fälle, die du kennen solltest:

- **Dein Verlauf liegt in einer Numbers-Tabelle.** Exportiere ihn zuerst aus Numbers als CSV, denn MoneyMatter kann die Numbers-Datei selbst nicht lesen.
- **Deine Bank zeigt Transaktionen nur auf ihrer Website.** Drücke Control + Umschalt + ⌘ + 4 und wähle die Liste aus, um einen Screenshot davon zu kopieren. Öffne dann in MoneyMatter **Aus beliebiger Textquelle importieren** und drücke ⌘ + V.
- **Deine OFX- oder QFX-Datei stammt von einem Broker.** Dort funktionieren nur Auszüge von Bankkonten und Kreditkarten, keine Depotauszüge.

Wenn ein Import schiefgeht, lösche ihn im **Importverlauf**. Dadurch werden die Transaktionen entfernt, die er hinzugefügt hat, und du kannst die Datei korrigieren und es erneut versuchen.

Im Plus-Tarif kannst du außerdem deine Bank verbinden, und neue Transaktionen kommen zweimal am Tag von selbst an.

## Nutze dasselbe Konto auf deinem iPhone

Die MoneyMatter-iPhone-App ist als öffentliche Beta über TestFlight verfügbar. Melde dich mit demselben Konto an, und alles, was du auf dem Mac einträgst, ist dort, und umgekehrt.

Mit Plus ergänzt die iPhone-App außerdem Aktionen in Apples Kurzbefehle-App. Richte eine Automatisierung einmal ein, und dein iPhone erfasst eine Zahlung, jedes Mal wenn du im Laden mit deiner Karte bezahlst oder wenn deine Bank dir eine SMS dazu schickt.

## Behalte deine eigene Kopie deiner Daten

Deine Daten sind weder in einer Datei auf einem einzelnen Mac eingesperrt noch in MoneyMatter. Unter **Einstellungen** kannst du:

- Transaktionen, Budgets, Abos und Investments als CSV, Excel oder JSON **exportieren**.
- Ein **Backup herunterladen**, eine einzelne Zip-Datei mit fast allen deinen Daten, mit der sich dein Konto so wiederherstellen lässt, wie es war.

Die CSV-Dateien lassen sich in Numbers öffnen, und ein Export fasst bis zu 250.000 Zeilen.

MoneyMatter speichert außerdem von selbst jede Nacht nach einem Tag, an dem du die App genutzt hast, ein Backup und behält die neuesten 7. Ein Backup enthält weder deine Bankverbindungen noch deine eigenen KI-Schlüssel noch die Dateien, die an deine Transaktionen angehängt sind. Nach einer Wiederherstellung verbindest du deine Banken also neu. Während der kostenlosen Testphase kannst du Backups herunterladen, für die Wiederherstellung brauchst du aber einen kostenpflichtigen Tarif.

Nichts wird gelöscht, wenn eine Testphase oder ein Abo endet. Dein Konto wird schreibgeschützt, und du kannst dich weiter anmelden, alles ansehen und einen Export herunterladen.

## Wann passt eine Desktop-App besser zu dir?

MoneyMatter ist nicht für jeden Mac-Nutzer die richtige Wahl. Sieh dir eine App zum Installieren an, wenn Folgendes auf dich zutrifft:

- **Du arbeitest offline**, zum Beispiel auf Flügen oder an einem Ort mit schlechter Verbindung. Ohne Internet lädt MoneyMatter deine Daten nicht.
- **Du willst die einzige Kopie deiner Daten auf deiner eigenen Festplatte haben.** In der Cloud-Version werden deine Daten auf den Servern von MoneyMatter gespeichert.

Für den zweiten Fall gibt es auch einen Mittelweg. MoneyMatter ist Open Source, und du kannst es selbst mit Docker auf jedem Computer mit mindestens 2 GB Arbeitsspeicher betreiben, auch auf Macs mit Intel oder Apple Silicon. Es ist kostenlos, und deine Daten bleiben in deiner eigenen Datenbank. Dafür kümmerst du dich selbst um Updates und Backups, und Bankverbindungen und KI-Funktionen brauchen eigene Schlüssel. Wenn du es auf deinem Mac betreibst, können deine anderen Geräte es nur erreichen, solange der Mac nicht schläft.
