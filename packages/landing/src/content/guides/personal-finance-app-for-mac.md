---
title: How to run a personal finance app on your Mac
description: Use MoneyMatter on a Mac with nothing to download, add it to your Dock as its own app, bring your history from another app and keep your iPhone in sync.
published: 2026-11-25
updated: 2026-12-23
related:
  - /features/dashboard
  - /features/import-transactions
  - /features/export-and-backup
docs:
  - label: Quick start
    href: https://docs.moneymatter.app/getting-started/quick-start/
  - label: Other import sources
    href: https://docs.moneymatter.app/import/other-import-sources/
  - label: Payment automations on iPhone
    href: https://docs.moneymatter.app/iphone/payment-automations/
---

Personal finance software for the Mac used to mean a download, a licence and a data file you had to back up yourself. MoneyMatter works differently. It runs in your browser, so there's nothing to install, and your data sits in your account, so your Mac, your iPhone and any other computer show the same numbers.

## Which Mac browsers does MoneyMatter work in?

Sign up at moneymatter.app in Safari, Chrome, Firefox or Edge. It works the same on Intel and Apple silicon Macs, and there are no updates to install: you always get the current version.

MoneyMatter needs an internet connection. There's no offline mode.

![The MoneyMatter dashboard with the sidebar, account balances list, and the Balance trend, Latest Transactions, Cash Flow, Expenses Structure and Categories Watchlist widgets](/img/landing/screenshots/features/getting-started/app-overview@2x.webp)

## Can MoneyMatter run as its own app in the Dock?

You can give MoneyMatter its own window and Dock icon, so it sits next to your other apps instead of hiding among browser tabs.

- **Safari** (macOS Sonoma or later): open MoneyMatter, then choose **File** → **Add to Dock**.
- **Chrome**: open MoneyMatter, click the ⋮ menu, then **Cast, save and share** → **Install page as app**.

Open it from the Dock, Launchpad or Spotlight like any other app. It opens without the browser's address bar and tabs.

## How do you get payment reminders on your Mac?

Open **Settings** → **Notifications**, switch on **Browser notifications on this device** and click **Allow**. MoneyMatter can then remind you about an upcoming payment, a watchlist price alert, an unrealized loss alert or an invitation, even when its window is closed.

If you quit the browser, what happens next depends on which one you use:

| Browser                 | When the browser is quit                                                     |
| ----------------------- | ---------------------------------------------------------------------------- |
| Safari                  | Notifications still arrive                                                   |
| Chrome, Edge or Firefox | Notifications wait up to 24 hours and arrive when you open the browser again |

If you open Chrome after a long weekend, the older pop-ups are gone, but every notification is still listed under the bell in MoneyMatter. You turn notifications on separately in each browser. Click **Send test notification** on the same page to check that they reach your Mac.

## Enter transactions from the keyboard

These shortcuts work while the transaction form is open:

| Shortcut          | What it does                                                     |
| ----------------- | ---------------------------------------------------------------- |
| ⌘ + Enter         | Saves the transaction                                            |
| ⌘ + Shift + Enter | Creates the transaction and keeps the form open for the next one |
| ⌘ + D             | Duplicates the transaction you're editing                        |
| ⌥ Option + T      | Opens your templates when you're adding an expense or income     |

Say you have five cash receipts from Saturday. Click **Add transaction** at the top of the app, fill in the first one and press ⌘ + Shift + Enter. The form clears but keeps the account, the date and the payment type, so for the other four you only enter the amount, the category and the payee.

## Can you bring your history from another app?

If you're moving from another finance app, you don't have to start from zero:

- **CSV, OFX or QFX files**, which banks and many finance apps can export. You map a CSV file's columns, and MoneyMatter flags likely duplicates before anything is saved.
- **YNAB, Wallet by BudgetBakers and Microsoft Money** have their own importers.
- **PDF statements, banking app screenshots and photos of paper statements** go through AI, which lists the transactions for you to check before anything is saved.

Each import has a size limit. If a CSV file is bigger, split it and import the parts one after another:

| File                               | Limit                          |
| ---------------------------------- | ------------------------------ |
| CSV from a bank or another app     | 10 MB and 50,000 transactions  |
| OFX or QFX                         | 10 MB and 100,000 transactions |
| Microsoft Money (.mny)             | 50 MB and 100,000 transactions |
| PDF statement, screenshot or photo | About 7.5 MB per file          |

Three cases to know about:

- **Your history is in a Numbers spreadsheet.** Export it from Numbers as CSV first, because MoneyMatter can't read the Numbers file itself.
- **Your bank only shows transactions on its website.** Press Control + Shift + ⌘ + 4 and select the list to copy a screenshot of it. Then open **Import from any text source** in MoneyMatter and press ⌘ + V.
- **Your OFX or QFX file comes from a broker.** Only bank account and credit card statements work there, not investment statements.

If an import goes wrong, delete it from **Import history**. That removes the transactions it added, and you can fix the file and try again.

On the Plus plan, you can also connect your bank, and new transactions arrive by themselves twice a day.

## Use the same account on your iPhone

The MoneyMatter iPhone app is in public beta on TestFlight. Sign in with the same account, and everything you enter on your Mac is there, and the other way round.

On Plus, the iPhone app also adds actions to Apple's Shortcuts app. Set up an automation once, and your iPhone logs a payment each time you tap your card in a shop, or when your bank texts you about one.

## Keep your own copy of your data

Your data isn't locked into a file on one Mac, and it isn't locked into MoneyMatter either. From **Settings** you can:

- **Export** transactions, budgets, subscriptions and investments as CSV, Excel or JSON.
- **Download a backup**, a single zip with nearly all your data that can put your account back as it was.

The CSV files open in Numbers, and one export holds up to 250,000 rows.

MoneyMatter also saves a backup by itself every night after a day you used the app, and keeps the latest 7. A backup leaves out your bank connections, your own AI keys and the files attached to your transactions, so you reconnect your banks after restoring one. You can download backups during the free trial, but restoring needs a paid plan.

Nothing is deleted when a trial or subscription ends. Your account becomes read-only, and you can still sign in, view everything and download an export.

## When does a desktop app suit you better?

MoneyMatter isn't the right choice for every Mac user. Look at an app you install if:

- **You work offline**, for example on flights or somewhere with a poor connection. Without internet, MoneyMatter doesn't load your data.
- **You want the only copy of your data on your own disk.** In the cloud version, your data is stored on MoneyMatter's servers.

For the second case there's also a middle way. MoneyMatter is open source, and you can run it yourself with Docker on any computer with at least 2 GB of memory, including Macs with Intel or Apple silicon. It's free, and your data stays in your own database. In return, you handle updates and backups, and bank connections and AI features need your own keys. If you run it on your Mac, your other devices can only reach it while the Mac is awake.
