# Privacy Policy

Last updated: December 28, 2026

## 1. Introduction

MoneyMatter ("we", "our", or "us") is committed to protecting your privacy. This Privacy Policy explains how we collect, use, and safeguard your information when you use our personal finance application.

MoneyMatter is operated by Dmytro Svyrydenko, a sole proprietorship registered in Poland (NIP 8993005023), at Tadeusza Kościuszki 130B, 50-439 Wrocław, Poland. The operator is the controller of your personal data.

## 2. Information We Collect

- **Account Information:** Email address and password if you sign up with email. If you add a passkey, we store its public key.
- **Sign-In Providers:** If you sign in with Apple, Google or GitHub, the provider never shares your password with us. We store the tokens it issues for the sign-in, and we receive:
  - Apple: a unique account identifier, your email address (or a private relay address if you choose Hide My Email), whether it is verified, and your name if you share it.
  - Google: a unique account identifier, your name, email address, profile picture and whether the email address is verified.
  - GitHub: a unique account identifier, your name or username, profile picture, and your email addresses and whether they are verified. We keep one of them as your account email.
- **Financial Data:** Transaction records, account balances, categories, and budgets that you enter or sync from connected banks.
- **Precise Location (optional):** If you choose to tag a transaction with your current location, we receive your device's precise coordinates. The iOS app asks for this permission only while the app is in use, and you can decline it and still use the app. We store the coordinates with the transaction, or on a payee if you save them as its default location, to record where a transaction happened. You can remove them at any time.
- **Photos and Files (optional):** Receipt or document photos and PDF files you attach to a transaction, taken with your camera or chosen from your photos or files, along with their file names. We receive only the files you choose to attach.
- **Bank Connection Credentials:** If you connect your own bank data provider, we store encrypted API credentials to maintain your connections. With managed bank sync, you sign in at your bank through Synci. We never see your bank login, and we store only the identifier Synci gives us for you.
- **Session Data:** IP address and browser or device details for each active session, so you can review your sessions and sign them out.
- **Usage Data:** Events about how you use the website and the app, linked to your app user ID and email address once you sign in. If you came from another site or a campaign link, we also record that source when you sign up. Messages you send through the in-app feedback form are stored with this data.
- **Server Logs:** Our servers log requests, including IP address, browser details and the page or endpoint requested. Some log entries include your user ID or email address.
- **Billing Data:** If you subscribe on the web, Stripe collects your email address, payment details and billing address directly; we never receive your card number. We store the Stripe customer and subscription identifiers and the status, plan and renewal date of your subscription. If you subscribe in the iOS app, Apple collects your payment details directly. We receive the signed transaction and Apple's subscription updates, and we store the App Store transaction identifier, the status, plan and renewal date of your subscription, and a random token that links the purchase to your account.
- **Gifts:** If you buy MoneyMatter as a gift, we store your name and email address, the recipient's name and email address, and your message. We use the recipient's details only to deliver the gift.

We need an email address to create your account. Everything else is up to you, but a feature may not work without the data it needs.

## 3. How We Use Your Information

- To provide and maintain the MoneyMatter service
- To sign you in and activate your subscription plan
- To sync your financial data from connected bank accounts
- To categorize and analyze your transactions
- To send important service-related notifications
- To improve and optimize the application

## 4. Legal Basis for Processing

Under the GDPR we need a legal basis for each use of your data:

- **Contract:** to run your account, store and sync your financial data, provide the features you use, handle your subscription and send service emails.
- **Legitimate interests:** to keep the Service secure, fix errors, prevent repeated free trials, understand how the Service is used, and ask for your feedback. You can object to this at any time.
- **Consent:** for optional data such as your precise location and push notifications. You can withdraw it at any time in your device or app settings.
- **Legal obligation:** to keep records the law requires, such as tax records, and to answer valid legal requests.

## 5. Data Storage and Security

The hosted version of MoneyMatter runs on servers in Germany, provided by Hetzner. Traffic between you and our servers is encrypted with HTTPS. Bank API credentials and your own AI keys are also stored encrypted. Transactions and balances are not end-to-end encrypted, because our servers read them to build your reports.

No system is completely secure. If a data breach is likely to put you at high risk, we will tell you without undue delay.

If you self-host MoneyMatter, your data remains entirely on your own infrastructure and never touches our servers.

## 6. Third-Party Services

We don't sell your personal data, and we don't share it for advertising. We share it only with the services that help run MoneyMatter, or that you choose to connect:

- Hosting (Hetzner), for our servers and database
- Payments and subscriptions on the web: Stripe, acting as merchant of record under Stripe Managed Payments. Stripe processes your payment, collects applicable taxes and issues receipts under its own [privacy policy](https://stripe.com/privacy)
- Payments and subscriptions in the iOS app: Apple In-App Purchase (StoreKit). Apple processes your payment under its own [privacy policy](https://www.apple.com/legal/privacy/), and our backend receives the signed transaction to activate your plan
- Sign-in (Apple, Google, GitHub), if you choose one of them
- Bank data aggregation (Monobank API, Enable Banking, Lunch Flow, SimpleFIN, Walutomat, Akahu, Synci), if you connect them. When you start a sync yourself, Enable Banking also receives your IP address and browser details, because banks ask for them
- Managed bank sync (Synci and GoCardless), if you use it. See "Managed Bank Sync" below
- AI features, such as transaction categorization, invoice matching, statement import and spending tracker scans. We send the transaction details these features need (such as amount, note, payee and account name) and any files you run through them to OpenAI, Anthropic, Google or TypeSafe, or to your own AI provider or custom endpoint if you configure one
- The question box on our website. We send your question to Anthropic or Google to answer it
- Email (Resend), for sign-in, verification, account notices and feedback requests
- File storage (Cloudflare R2), for transaction attachments, uploaded logos, your stored backups and our database backups
- Brand logos (logo.dev). It receives payee and subscription names when we look up a logo, and your IP address and the brand's domain when a logo loads
- Push notifications, if you turn them on. They go through your browser's push service, run by Apple, Google, Mozilla or Microsoft
- Server logs (Grafana Cloud), to find and fix problems
- Maps and address search (OpenStreetMap), only if you turn on the map picker. Your device then sends coordinates, search text and your IP address directly to OpenStreetMap
- Error monitoring (Sentry). It receives your app user ID and error reports. A report can include details of the request that failed, and a replay of the session with text and media masked
- Product analytics (PostHog). It receives your app user ID, email address, product usage events, account properties such as your plan, and messages from the feedback form. Sessions are recorded only in demo accounts, which hold generated data
- AI assistants and other apps you connect to your account. They receive the data you allow them to access, until you revoke them in settings

If you share an account or other data with another MoneyMatter user, they see what you share. We may also disclose data when the law requires it.

These services have their own privacy policies. When you connect a bank data provider with your own account or API credentials, that provider handles your data under its agreement with you, and we act only as an intermediary.

## 7. Managed Bank Sync

Managed bank sync lets you connect a bank without your own provider account or API keys. We are the data controller for the financial data we receive this way.

- **Where the data comes from:** We get it through Synci, which reaches your bank through its connectivity provider, GoCardless. You choose your bank and approve access on pages run by Synci, GoCardless and your bank. Both Synci and GoCardless receive and process your financial data to provide the connection.
- **What we receive:** Account details, balances and transactions from every account you connect, including accounts you connect later.
- **What we send to Synci:** Your email address, your app user ID and your language. Synci may email you when a bank connection needs your attention, for example when your bank's consent is about to expire.
- **What happens when access ends:** If you disconnect managed bank sync or delete your MoneyMatter account, we delete your connections and the data Synci holds for you through MoneyMatter. If your plan or trial stops including managed bank sync, syncing stops and we do the same, usually within 7 days. Accounts and transactions already imported stay in MoneyMatter until you delete them or delete your account.

Read the [Synci portal privacy notice](https://synci.io/portal/privacy) and the [GoCardless end-user terms](https://gocardless.com/legal/payers) and [privacy policy](https://gocardless.com/privacy/).

## 8. International Transfers

Our servers are in Germany, but some of the services above are based outside the European Economic Area, mainly in the United States. They include Stripe, Apple, Google, GitHub, OpenAI, Anthropic, TypeSafe, Resend, Cloudflare, Grafana Labs, Sentry, PostHog and logo.dev.

When your data goes to a country outside the EEA, we rely on a European Commission adequacy decision, such as the EU-US Data Privacy Framework, or on the Commission's standard contractual clauses. Email us to ask which one covers a service, or for a copy.

## 9. Cookies and Local Storage

- **Sign-in:** cookies that keep you signed in and protect your session. The app doesn't work without them.
- **App data:** your browser stores preferences, such as language and theme, and a copy of some of your data so the app loads faster.
- **Analytics:** PostHog stores an identifier in a cookie and in local storage, on our website and in the app.
- **Sign-up source:** if you arrive from another site or a campaign link, a cookie remembers that source for up to 90 days.

We don't use advertising cookies. If your browser sends a Do Not Track signal, we don't send analytics from your browser or set the sign-up source cookie. Our servers still record some events, such as sign-ups and sign-ins.

## 10. Data Retention

We keep your data for as long as you have an account. You can delete your account and its data at any time in the app settings. Some data has its own limits:

- **Database backups:** 60 days. Deleted data can stay in them until then.
- **Your stored backups:** the 7 latest daily ones, and the 3 latest made before a restore. If your plan no longer includes backups, we delete them after 30 days.
- **Server logs:** 14 days.

After you delete your account, we keep a one-way hash of your email address and the date it was first seen, so that a new account cannot restart the free trial. Transactions you added to an account shared with you stay on that account, with your username and profile picture. Attachment files and stored backups are removed from storage by a periodic cleanup. Records already sent to Sentry and PostHog are not removed automatically; email us to request their removal.

Deleting your account cancels a Stripe subscription, but it cannot cancel an App Store subscription. Cancel that one in your Apple account.

## 11. Your Rights

You have the right to:

- **Access** your personal data and get a copy of it
- **Correct** data that is wrong or incomplete
- **Delete** your data
- **Export** your data in a format other services can read
- **Restrict** how we use your data
- **Object** to uses based on our legitimate interests
- **Withdraw consent** at any time. This doesn't affect what we did before you withdrew it

You can edit, export and delete your data and disconnect your banks in the app. For anything else, email [support@moneymatter.app](mailto:support@moneymatter.app). We reply within one month. If a request is complex, we may need up to two more months, and we will tell you why. We may ask you to confirm who you are.

You can also complain to a data protection authority, in the country where you live or in Poland, where we are based. The Polish authority is the [Personal Data Protection Office (UODO)](https://uodo.gov.pl/en).

## 12. AI and Automated Decisions

AI features suggest or fill in things like categories and matches, and you can change the results. We don't make automated decisions that have legal or similarly significant effects on you.

## 13. Children

MoneyMatter is not meant for children under 16. If you think a child has given us personal data, email us and we will delete it.

## 14. Open Source

MoneyMatter is open source software. You can review exactly how we handle your data by examining our source code on [GitHub](https://github.com/letehaha/moneymatter).

## 15. Changes to This Policy

We may update this Privacy Policy from time to time. We will post the new version on this page and update the "Last updated" date. If a change significantly affects how we use your data, we will also tell you by email or in the app before it takes effect.

## 16. Contact Us

If you have questions about this Privacy Policy, email us at [support@moneymatter.app](mailto:support@moneymatter.app) or open an issue on our [GitHub repository](https://github.com/letehaha/moneymatter/issues).
