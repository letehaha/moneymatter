---
title: Comment utiliser une appli de finances personnelles sur Mac
description: Utilisez MoneyMatter sur Mac sans rien télécharger, ajoutez-le au Dock comme une appli à part, reprenez votre historique et gardez votre iPhone synchronisé.
published: 2026-11-25
updated: 2026-12-23
related:
  - /features/dashboard
  - /features/import-transactions
  - /features/export-and-backup
docs:
  - label: Démarrage rapide
    href: https://docs.moneymatter.app/getting-started/quick-start/
  - label: Autres sources d'import
    href: https://docs.moneymatter.app/import/other-import-sources/
  - label: Automatisations de paiement sur iPhone
    href: https://docs.moneymatter.app/iphone/payment-automations/
---

Un logiciel de finances personnelles pour Mac, c'était autrefois un téléchargement, une licence et un fichier de données à sauvegarder soi-même. MoneyMatter fonctionne autrement. Il tourne dans votre navigateur, donc il n'y a rien à installer, et vos données sont dans votre compte, si bien que votre Mac, votre iPhone et tout autre ordinateur affichent les mêmes chiffres.

## Dans quels navigateurs MoneyMatter fonctionne-t-il sur Mac ?

Inscrivez-vous sur moneymatter.app dans Safari, Chrome, Firefox ou Edge. Il fonctionne de la même façon sur les Mac Intel et sur les Mac à puce Apple, et il n'y a aucune mise à jour à installer : vous avez toujours la version actuelle.

MoneyMatter a besoin d'une connexion internet. Il n'y a pas de mode hors ligne.

![Le tableau de bord MoneyMatter avec la barre latérale, la liste des soldes des comptes et les widgets Évolution du solde, Dernières opérations, Flux de trésorerie, Structure des dépenses et Suivi des catégories](/img/landing/screenshots/features/getting-started/app-overview@2x.webp)

## MoneyMatter peut-il fonctionner comme une appli à part dans le Dock ?

Vous pouvez donner à MoneyMatter sa propre fenêtre et son icône dans le Dock, pour qu'il se trouve à côté de vos autres applis au lieu de se cacher parmi les onglets du navigateur.

- **Safari** (macOS Sonoma ou version ultérieure) : ouvrez MoneyMatter, puis choisissez **Fichier** → **Ajouter au Dock**.
- **Chrome** : ouvrez MoneyMatter, cliquez sur le menu ⋮, puis sur **Cast, save and share** → **Install page as app**.

Ouvrez-le depuis le Dock, le Launchpad ou Spotlight comme n'importe quelle autre appli. Il s'ouvre sans la barre d'adresse ni les onglets du navigateur.

## Comment recevoir des rappels de paiement sur votre Mac ?

Ouvrez **Paramètres** → **Notifications**, activez **Browser notifications on this device** et cliquez sur **Autoriser**. MoneyMatter peut alors vous rappeler un paiement à venir, une alerte de cours de votre liste de suivi, une alerte de perte latente ou une invitation, même quand sa fenêtre est fermée.

Si vous quittez le navigateur, la suite dépend de celui que vous utilisez :

| Navigateur              | Quand le navigateur est quitté                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| Safari                  | Les notifications arrivent quand même                                                       |
| Chrome, Edge ou Firefox | Les notifications patientent jusqu'à 24 heures et arrivent quand vous rouvrez le navigateur |

Si vous ouvrez Chrome après un long week-end, les pop-ups les plus anciens ont disparu, mais chaque notification figure toujours sous la cloche dans MoneyMatter. Vous activez les notifications séparément dans chaque navigateur. Cliquez sur **Send test notification** sur la même page pour vérifier qu'elles parviennent à votre Mac.

## Saisissez des opérations au clavier

Ces raccourcis fonctionnent tant que le formulaire d'opération est ouvert :

| Raccourci        | Ce qu'il fait                                                   |
| ---------------- | --------------------------------------------------------------- |
| ⌘ + Entrée       | Enregistre l'opération                                          |
| ⌘ + Maj + Entrée | Crée l'opération et garde le formulaire ouvert pour la suivante |
| ⌘ + D            | Duplique l'opération que vous êtes en train de modifier         |
| ⌥ Option + T     | Ouvre vos modèles quand vous ajoutez une dépense ou un revenu   |

Imaginons que vous ayez cinq tickets de caisse de samedi, payés en espèces. Cliquez sur **Ajouter une opération** en haut de l'appli, remplissez la première et appuyez sur ⌘ + Maj + Entrée. Le formulaire se vide mais conserve le compte, la date et le moyen de paiement : pour les quatre autres, vous ne saisissez que le montant, la catégorie et le tiers.

## Pouvez-vous reprendre votre historique depuis une autre appli ?

Si vous venez d'une autre appli de finances, inutile de repartir de zéro :

- **Les fichiers CSV, OFX ou QFX**, que les banques et de nombreuses applis de finances savent exporter. Vous associez les colonnes d'un fichier CSV, et MoneyMatter signale les doublons probables avant que quoi que ce soit ne soit enregistré.
- **YNAB, Wallet by BudgetBakers et Microsoft Money** ont leurs propres outils d'import.
- **Les relevés PDF, les captures d'écran d'applis bancaires et les photos de relevés papier** passent par l'IA, qui liste les opérations pour que vous les vérifiiez avant que quoi que ce soit ne soit enregistré.

Chaque import a une taille limite. Si un fichier CSV est plus gros, découpez-le et importez les parties l'une après l'autre :

| Fichier                               | Limite                      |
| ------------------------------------- | --------------------------- |
| CSV d'une banque ou d'une autre appli | 10 Mo et 50 000 opérations  |
| OFX ou QFX                            | 10 Mo et 100 000 opérations |
| Microsoft Money (.mny)                | 50 Mo et 100 000 opérations |
| Relevé PDF, capture d'écran ou photo  | Environ 7,5 Mo par fichier  |

Trois cas à connaître :

- **Votre historique est dans une feuille de calcul Numbers.** Exportez-le d'abord au format CSV depuis Numbers, car MoneyMatter ne sait pas lire le fichier Numbers lui-même.
- **Votre banque n'affiche les opérations que sur son site web.** Appuyez sur Contrôle + Maj + ⌘ + 4 et sélectionnez la liste pour en copier une capture d'écran. Ouvrez ensuite **Importer depuis du texte libre** dans MoneyMatter et appuyez sur ⌘ + V.
- **Votre fichier OFX ou QFX vient d'un courtier.** Seuls les relevés de compte bancaire et de carte de crédit y fonctionnent, pas les relevés d'investissement.

Si un import se passe mal, supprimez-le depuis **Historique des imports**. Cela retire les opérations qu'il a ajoutées, et vous pouvez corriger le fichier et réessayer.

Avec l'offre Plus, vous pouvez aussi connecter votre banque, et les nouvelles opérations arrivent toutes seules deux fois par jour.

## Utilisez le même compte sur votre iPhone

L'appli MoneyMatter pour iPhone est en bêta publique sur TestFlight. Connectez-vous avec le même compte, et tout ce que vous saisissez sur votre Mac y est, et inversement.

Avec Plus, l'appli iPhone ajoute aussi des actions à l'app Raccourcis d'Apple. Configurez une automatisation une fois, et votre iPhone enregistre un paiement chaque fois que vous payez avec votre carte dans un magasin, ou quand votre banque vous envoie un SMS à ce sujet.

## Gardez votre propre copie de vos données

Vos données ne sont pas enfermées dans un fichier sur un seul Mac, ni dans MoneyMatter. Depuis **Paramètres**, vous pouvez :

- **Exporter** les opérations, les budgets, les abonnements et les investissements en CSV, Excel ou JSON.
- **Télécharger une sauvegarde**, un seul fichier zip contenant la quasi-totalité de vos données, qui peut remettre votre compte tel qu'il était.

Les fichiers CSV s'ouvrent dans Numbers, et un export contient jusqu'à 250 000 lignes.

MoneyMatter enregistre aussi de lui-même une sauvegarde chaque nuit après un jour où vous avez utilisé l'appli, et conserve les 7 dernières. Une sauvegarde ne contient pas vos connexions bancaires, vos propres clés d'IA ni les fichiers joints à vos opérations : vous reconnectez donc vos banques après en avoir restauré une. Vous pouvez télécharger des sauvegardes pendant l'essai gratuit, mais la restauration nécessite une offre payante.

Rien n'est supprimé à la fin d'un essai ou d'un abonnement. Votre compte passe en lecture seule, et vous pouvez toujours vous connecter, tout consulter et télécharger un export.

## Quand une appli de bureau vous convient-elle mieux ?

MoneyMatter n'est pas le bon choix pour tous les utilisateurs de Mac. Tournez-vous vers une appli à installer si :

- **Vous travaillez hors ligne**, par exemple en avion ou dans un endroit où la connexion est mauvaise. Sans internet, MoneyMatter ne charge pas vos données.
- **Vous voulez que l'unique copie de vos données soit sur votre propre disque.** Dans la version cloud, vos données sont stockées sur les serveurs de MoneyMatter.

Pour le second cas, il existe aussi une voie intermédiaire. MoneyMatter est open source, et vous pouvez l'héberger vous-même avec Docker sur n'importe quel ordinateur disposant d'au moins 2 Go de mémoire, y compris les Mac Intel ou à puce Apple. C'est gratuit, et vos données restent dans votre propre base de données. En contrepartie, vous vous chargez des mises à jour et des sauvegardes, et les connexions bancaires comme les fonctions d'IA nécessitent vos propres clés. Si vous le faites tourner sur votre Mac, vos autres appareils ne peuvent y accéder que lorsque le Mac est éveillé.
