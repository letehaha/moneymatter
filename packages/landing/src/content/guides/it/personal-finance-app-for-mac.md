---
title: Come usare un'app di finanza personale sul tuo Mac
description: Usa MoneyMatter su Mac senza scaricare nulla, aggiungilo al Dock come app a sé, porta lo storico da un'altra app e tieni sincronizzato l'iPhone.
published: 2026-11-25
updated: 2026-12-23
related:
  - /features/dashboard
  - /features/import-transactions
  - /features/export-and-backup
docs:
  - label: Guida rapida
    href: https://docs.moneymatter.app/getting-started/quick-start/
  - label: Altre fonti di importazione
    href: https://docs.moneymatter.app/import/other-import-sources/
  - label: Automazioni dei pagamenti su iPhone
    href: https://docs.moneymatter.app/iphone/payment-automations/
---

Il software di finanza personale per Mac significava un tempo scaricare un programma, avere una licenza e un file di dati di cui fare il backup da soli. MoneyMatter funziona in modo diverso. Gira nel browser, quindi non c'è nulla da installare, e i tuoi dati stanno nel tuo account, così Mac, iPhone e qualsiasi altro computer mostrano gli stessi numeri.

## In quali browser per Mac funziona MoneyMatter?

Registrati su moneymatter.app con Safari, Chrome, Firefox o Edge. Funziona allo stesso modo sui Mac Intel e su quelli con chip Apple, e non ci sono aggiornamenti da installare: hai sempre la versione attuale.

MoneyMatter richiede una connessione a internet. Non esiste una modalità offline.

![La bacheca di MoneyMatter con la barra laterale, l'elenco dei saldi dei conti e i widget Balance trend, Latest Transactions, Cash Flow, Expenses Structure e Categories Watchlist](/img/landing/screenshots/features/getting-started/app-overview@2x.webp)

## MoneyMatter può funzionare come app a sé nel Dock?

Puoi dare a MoneyMatter una finestra e un'icona nel Dock tutte sue, così sta accanto alle tue altre app invece di nascondersi tra le schede del browser.

- **Safari** (macOS Sonoma o successivo): apri MoneyMatter, poi scegli **File** → **Aggiungi al Dock**.
- **Chrome**: apri MoneyMatter, clicca il menu ⋮, poi **Trasmetti, salva e condividi** → **Installa pagina come app**.

Aprilo dal Dock, da Launchpad o da Spotlight come qualsiasi altra app. Si apre senza la barra degli indirizzi e le schede del browser.

## Come ricevere i promemoria dei pagamenti sul Mac?

Apri **Impostazioni** → **Notifiche**, attiva **Notifiche del browser su questo dispositivo** e clicca **Consenti**. MoneyMatter può così ricordarti un pagamento in arrivo, un avviso di prezzo della watchlist, un avviso di perdita non realizzata o un invito, anche quando la sua finestra è chiusa.

Se esci dal browser, quello che succede dopo dipende da quale usi:

| Browser                | Quando esci dal browser                                                  |
| ---------------------- | ------------------------------------------------------------------------ |
| Safari                 | Le notifiche arrivano comunque                                           |
| Chrome, Edge o Firefox | Le notifiche aspettano fino a 24 ore e arrivano quando riapri il browser |

Se apri Chrome dopo un lungo weekend, i pop-up più vecchi non ci sono più, ma ogni notifica è ancora elencata sotto la campanella in MoneyMatter. Le notifiche si attivano separatamente in ogni browser. Clicca **Invia notifica di prova** nella stessa pagina per controllare che arrivino sul tuo Mac.

## Inserisci le transazioni da tastiera

Queste scorciatoie funzionano mentre il modulo della transazione è aperto:

| Scorciatoia           | Cosa fa                                                         |
| --------------------- | --------------------------------------------------------------- |
| ⌘ + Invio             | Salva la transazione                                            |
| ⌘ + Maiuscole + Invio | Crea la transazione e lascia il modulo aperto per la successiva |
| ⌘ + D                 | Duplica la transazione che stai modificando                     |
| ⌥ Opzione + T         | Apre i tuoi modelli quando aggiungi una spesa o un'entrata      |

Mettiamo che tu abbia cinque scontrini di sabato, pagati in contanti. Clicca **Aggiungi transazione** in cima all'app, compila la prima e premi ⌘ + Maiuscole + Invio. Il modulo si svuota ma mantiene il conto, la data e il tipo di pagamento, quindi per le altre quattro inserisci solo l'importo, la categoria e il beneficiario.

## Puoi portare lo storico da un'altra app?

Se arrivi da un'altra app di finanza, non devi ripartire da zero:

- **File CSV, OFX o QFX**, che le banche e molte app di finanza sanno esportare. Per un file CSV associ le colonne, e MoneyMatter segnala i probabili duplicati prima di salvare qualsiasi cosa.
- **YNAB, Wallet by BudgetBakers e Microsoft Money** hanno importatori dedicati.
- **Estratti conto in PDF, screenshot dell'app della banca e foto di estratti conto cartacei** passano dall'IA, che elenca le transazioni così le controlli prima che venga salvato qualcosa.

Ogni importazione ha un limite di dimensione. Se un file CSV è più grande, dividilo e importa le parti una dopo l'altra:

| File                                  | Limite                      |
| ------------------------------------- | --------------------------- |
| CSV da una banca o da un'altra app    | 10 MB e 50.000 transazioni  |
| OFX o QFX                             | 10 MB e 100.000 transazioni |
| Microsoft Money (.mny)                | 50 MB e 100.000 transazioni |
| Estratto conto PDF, screenshot o foto | Circa 7,5 MB per file       |

Tre casi da conoscere:

- **Il tuo storico è in un foglio di calcolo Numbers.** Prima esportalo da Numbers in CSV, perché MoneyMatter non sa leggere il file Numbers.
- **La tua banca mostra le transazioni solo sul suo sito web.** Premi Control + Maiuscole + ⌘ + 4 e seleziona l'elenco per copiarne uno screenshot. Poi apri **Importa da qualsiasi fonte di testo** in MoneyMatter e premi ⌘ + V.
- **Il tuo file OFX o QFX arriva da un broker.** Lì funzionano solo gli estratti di conti bancari e carte di credito, non quelli degli investimenti.

Se un'importazione va storta, eliminala dalla **Cronologia delle importazioni**. Così vengono rimosse le transazioni che aveva aggiunto, e puoi correggere il file e riprovare.

Con il piano Plus puoi anche collegare la banca, e le nuove transazioni arrivano da sole due volte al giorno.

## Usa lo stesso account sul tuo iPhone

L'app MoneyMatter per iPhone è in beta pubblica su TestFlight. Accedi con lo stesso account, e tutto ciò che inserisci sul Mac c'è anche lì, e viceversa.

Con Plus, l'app per iPhone aggiunge anche azioni all'app Comandi rapidi di Apple. Configuri un'automazione una volta sola, e il tuo iPhone registra un pagamento ogni volta che avvicini la carta in un negozio, o quando la banca ti manda un SMS su un pagamento.

## Tieni una tua copia dei tuoi dati

I tuoi dati non sono chiusi in un file su un solo Mac, e non sono chiusi nemmeno in MoneyMatter. Da **Impostazioni** puoi:

- **Esportare** transazioni, budget, abbonamenti e investimenti in CSV, Excel o JSON.
- **Scaricare un backup**, un unico file zip con quasi tutti i tuoi dati che può riportare il tuo account com'era.

I file CSV si aprono in Numbers, e una singola esportazione contiene fino a 250.000 righe.

MoneyMatter salva anche un backup da solo ogni notte dopo un giorno in cui hai usato l'app, e conserva gli ultimi 7. Un backup non include i collegamenti bancari, le tue chiavi IA e i file allegati alle transazioni, quindi dopo un ripristino devi ricollegare le banche. Puoi scaricare i backup durante la prova gratuita, ma per il ripristino serve un piano a pagamento.

Non viene eliminato nulla quando finisce una prova o un abbonamento. Il tuo account diventa di sola lettura, e puoi comunque accedere, vedere tutto e scaricare un'esportazione.

## Quando è meglio un'app desktop?

MoneyMatter non è la scelta giusta per tutti gli utenti Mac. Valuta un'app da installare se:

- **Lavori offline**, per esempio in volo o in un posto con una connessione scarsa. Senza internet, MoneyMatter non carica i tuoi dati.
- **Vuoi che l'unica copia dei tuoi dati stia sul tuo disco.** Nella versione cloud, i tuoi dati sono conservati sui server di MoneyMatter.

Per il secondo caso c'è anche una via di mezzo. MoneyMatter è open source, e puoi gestirlo in autonomia con Docker su qualsiasi computer con almeno 2 GB di memoria, compresi i Mac Intel o con chip Apple. È gratis, e i tuoi dati restano nel tuo database. In cambio, agli aggiornamenti e ai backup pensi tu, e i collegamenti bancari e le funzioni IA richiedono chiavi tue. Se lo fai girare sul tuo Mac, gli altri dispositivi possono raggiungerlo solo mentre il Mac è attivo.
