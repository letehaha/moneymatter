---
title: Come usare un calcolatore FIRE con l'inflazione
description: Scopri con degli esempi come l'inflazione cambia il tuo numero FIRE e la data, e imposta rendimento, inflazione e spese nel pianificatore di MoneyMatter.
published: 2026-12-23
related:
  - /features/fire-planner
  - /features/net-worth-tracker
  - /features/investment-tracking
docs:
  - label: Pianificatore FIRE
    href: https://docs.moneymatter.app/stats/fire-planner/
  - label: Come si calcolano le statistiche
    href: https://docs.moneymatter.app/stats/how-stats-are-calculated/
---

Spendi 60.000 all'anno e, una volta smesso di lavorare, prevedi di prelevare ogni anno il 4% dei tuoi risparmi. Il tuo numero FIRE è 60.000 ÷ 0,04 = 1.500.000. Però non andrai in pensione quest'anno, e tra 20 anni con 60.000 non comprerai quello che compri oggi.

Questa guida mostra quanto tutto ciò sposta la tua data e poi come impostare l'inflazione nel pianificatore FIRE di MoneyMatter. Il pianificatore fa parte del piano Plus.

## Un solo traguardo, due modi di scriverlo

Con un'inflazione del 3% all'anno, lo stesso stile di vita costa di più a ogni decennio, quindi il traguardo cresce di pari passo:

| Pensione tra | Spesa annua a quel punto | Numero FIRE a quel punto | In moneta di oggi |
| ------------ | ------------------------ | ------------------------ | ----------------- |
| Oggi         | 60.000                   | 1.500.000                | 1.500.000         |
| 10 anni      | 80.635                   | 2.015.875                | 1.500.000         |
| 20 anni      | 108.367                  | 2.709.167                | 1.500.000         |
| 30 anni      | 145.636                  | 3.640.894                | 1.500.000         |

Le due colonne del numero FIRE descrivono la stessa vita. MoneyMatter usa l'ultima. Quando il pianificatore dice 1,5M, intende 1,5M del potere d'acquisto di oggi, che puoi confrontare con il tuo affitto e la tua spesa al supermercato.

## L'errore che toglie anni alla tua data

Un traguardo in moneta di oggi richiede anche un rendimento in moneta di oggi. È il rendimento reale, cioè la crescita al netto dell'inflazione:

**Rendimento reale = (1 + rendimento) ÷ (1 + inflazione) − 1**

Con un rendimento dell'8% e un'inflazione del 3%, si ha 1,08 ÷ 1,03 − 1 = 4,85%.

Mettiamo che tu abbia 200.000 da parte e aggiunga 2.000 al mese per arrivare a 1.500.000:

- **Con una crescita dell'8%, ignorando l'inflazione:** 16 anni e 6 mesi.
- **Con una crescita del 4,85%, al netto dell'inflazione:** 22 anni e 1 mese.

Il primo piano anticipa la data di oltre 5 anni. Quel giorno il tuo conto segnerebbe 1.500.000, ma con quella somma compreresti quanto oggi compri con circa 921.000. Con un tasso di prelievo del 4%, sono circa 36.800 all'anno in moneta di oggi, ben lontani dai 60.000 su cui contavi.

Se usi un altro calcolatore, controlla se vuole il rendimento prima o dopo l'inflazione. Scrivendo 8% in un campo che si aspetta un rendimento reale, ottieni la prima risposta.

## Imposta l'inflazione nel pianificatore

1. Nella barra laterale, apri **Dati analitici**, poi **FIRE** sotto **Investimenti**.
2. Trova **Rendimento annuo (%)** nel pannello **Ipotesi**. Su uno schermo stretto, clicca **Modifica ipotesi** per aprirlo.
3. Scegli da dove proviene il tuo rendimento.

La tua scelta stabilisce chi imposta il tasso di inflazione:

- **Una preimpostazione di mercato**, come **S&P 500** o **Azionario globale**. Include un'inflazione USA del 3% che non puoi cambiare. L'opzione mostra entrambi i valori, per esempio «≈4.9% reale (8% nominale, 3% inflazione USA)».
- **Uno dei tuoi portafogli**, con il rendimento annuo ottenuto finora. Imposti **Inflazione** con un cursore da 0% a 10%.
- **Un rendimento personalizzato**, da -10% a 30%, con lo stesso cursore.

Inserisci il rendimento prima dell'inflazione. Il pianificatore la sottrae per te, quindi se la togli tu in anticipo viene contata due volte.

![Il pianificatore FIRE su uno schermo largo, con il tempo per il FIRE, la barra di avanzamento, le schede dei tipi di FIRE, il grafico del patrimonio netto e il pannello Assumptions a destra](/img/landing/screenshots/features/stats/fire-planner-overview@2x.webp)

## E se non vivi negli Stati Uniti?

Se da te i prezzi salgono a un ritmo diverso da quello degli Stati Uniti, scegli un rendimento personalizzato e porta il cursore sul tasso del tuo paese. Le preimpostazioni abbinano rendimenti statunitensi e globali all'inflazione USA. Il piano copre decenni, quindi una media di lungo periodo è più adatta del dato dell'anno scorso.

C'è un punto che conta più di quanto sembri. Ecco lo stesso esempio, con 200.000 da parte, 2.000 al mese e un rendimento dell'8%:

| Inflazione | Rendimento reale | Tempo per 1.500.000 in moneta di oggi |
| ---------- | ---------------- | ------------------------------------- |
| 2%         | 5,88%            | 19 anni e 10 mesi                     |
| 3%         | 4,85%            | 22 anni e 1 mese                      |
| 4%         | 3,85%            | 24 anni e 11 mesi                     |
| 5%         | 2,86%            | 28 anni e 7 mesi                      |

Nessuno sa quale riga ti toccherà. Prova un punto in più e uno in meno rispetto al tuo tasso e chiediti se potresti accettare la data più lontana.

## Il versamento mensile aumenta con l'inflazione?

Sì, il pianificatore lo dà per scontato: considera il **Versamento mensile** in moneta di oggi. 2.000 al mese significa che ora risparmi 2.000 e che aumenti la cifra con l'inflazione ogni anno, cosa che avviene da sé se il tuo stipendio tiene il passo e ne risparmi la stessa quota.

Se imposti un bonifico ricorrente di 2.000 e non lo tocchi più, nell'esempio qui sopra servono 24 anni e 9 mesi invece di 22 anni e 1 mese. Il pianificatore non ha un'opzione per un versamento fisso, quindi inserisci un importo più basso se il tuo non crescerà.

## Controlla la spesa dietro il traguardo

L'inflazione agisce sulla spesa annua da cui parti, qualunque sia. Con **Automatico**, il pianificatore usa le tue spese mensili medie × 12, calcolate al massimo sugli ultimi 12 mesi completi. Ne servono almeno 3.

Quella media include le rate di prestiti e mutui. Se il mutuo sarà estinto prima della pensione, il piano finanzia una rata che non avrai, e la aumenta anche con l'inflazione. Aggiungi la sua categoria a **Non conteggiato come spesa**, insieme a tutto ciò che finirà, come l'asilo o il tragitto per il lavoro. Puoi anche inserire una cifra tua, ai prezzi di oggi.

## Perché sul grafico il tuo vecchio patrimonio netto sembra più alto?

Il grafico converte i saldi passati in moneta di oggi, così si allineano con la proiezione. Con un'inflazione del 3%, i 100.000 che avevi 10 anni fa compaiono come circa 134.000. Nei tuoi conti restano le cifre originali.

![Il grafico FIRE con una linea continua del patrimonio netto fino a oggi, una proiezione tratteggiata con una fascia ombreggiata e la linea del traguardo FIRE](/img/landing/screenshots/features/stats/fire-planner-chart@2x.webp)

## E se il rendimento non batte l'inflazione?

Imposta un rendimento del 3% con un'inflazione del 4% e il pianificatore ti avvisa che il saldo si riduce in moneta di oggi. Puoi comunque raggiungere un traguardo risparmiando, ma la crescita non aiuta più, e il pianificatore non riesce a calcolare il Coast FIRE, che si basa sulla sola crescita.

Può capitarti se tieni la maggior parte dei risparmi in contanti.

## Cosa lascia fuori il pianificatore?

- **L'inflazione che cambia.** Usa un solo tasso per tutto il piano. Qualche anno di inflazione alta appena prima o dopo la pensione farebbe più danni di quanto la media lasci pensare.
- **I rendimenti che cambiano.** Usa anche un solo rendimento per tutti gli anni. L'intervallo sotto **Tempo per FIRE** mostra la tua data con rendimenti di 2 punti più alti o più bassi.
- **Imposte, commissioni e pensioni.** Se una pensione pubblica coprirà parte delle tue spese, il piano non lo sa.

Considera la data una stima, non una consulenza finanziaria. Ricontrollala quando cambiano le tue spese, i tuoi risparmi o l'inflazione del tuo paese.
