---
title: Comment utiliser un calculateur FIRE avec l'inflation
description: Voyez, exemples à l'appui, l'effet de l'inflation sur votre nombre FIRE et votre date, puis réglez rendement, inflation et dépenses dans MoneyMatter.
published: 2026-12-23
related:
  - /features/fire-planner
  - /features/net-worth-tracker
  - /features/investment-tracking
docs:
  - label: Planificateur FIRE
    href: https://docs.moneymatter.app/stats/fire-planner/
  - label: Calcul des statistiques
    href: https://docs.moneymatter.app/stats/how-stats-are-calculated/
---

Vous dépensez 60 000 par an et comptez retirer 4 % de votre épargne chaque année une fois que vous aurez arrêté de travailler. Votre nombre FIRE est 60 000 ÷ 0,04 = 1 500 000. Mais vous ne partez pas à la retraite cette année, et dans 20 ans, 60 000 n'achèteront plus ce qu'ils achètent aujourd'hui.

Ce guide montre à quel point cela déplace votre date, puis comment régler l'inflation dans le planificateur FIRE de MoneyMatter. Le planificateur fait partie de l'offre Plus.

## Un objectif, deux façons de l'écrire

Avec 3 % d'inflation par an, le même train de vie coûte plus cher à chaque décennie, et l'objectif grandit avec lui :

| Retraite    | Dépenses annuelles à ce moment-là | Nombre FIRE à ce moment-là | En valeur actuelle |
| ----------- | --------------------------------- | -------------------------- | ------------------ |
| Aujourd'hui | 60 000                            | 1 500 000                  | 1 500 000          |
| Dans 10 ans | 80 635                            | 2 015 875                  | 1 500 000          |
| Dans 20 ans | 108 367                           | 2 709 167                  | 1 500 000          |
| Dans 30 ans | 145 636                           | 3 640 894                  | 1 500 000          |

Les deux colonnes du nombre FIRE décrivent la même vie. MoneyMatter utilise la dernière. Quand le planificateur affiche 1,5 M, il s'agit de 1,5 M de pouvoir d'achat actuel, que vous pouvez comparer à votre loyer et à vos courses.

## L'erreur qui retire des années à votre date

Un objectif en valeur actuelle demande un rendement lui aussi en valeur actuelle. C'est le rendement réel, c'est-à-dire la croissance après inflation :

**Rendement réel = (1 + rendement) ÷ (1 + inflation) − 1**

Avec un rendement de 8 % et une inflation de 3 %, cela donne 1,08 ÷ 1,03 − 1 = 4,85 %.

Imaginons que vous ayez 200 000 d'épargne et que vous ajoutiez 2 000 par mois pour atteindre 1 500 000 :

- **Croissance à 8 %, inflation ignorée :** 16 ans et 6 mois.
- **Croissance à 4,85 %, après inflation :** 22 ans et 1 mois.

Le premier plan arrive plus de 5 ans trop tôt. Votre compte afficherait 1 500 000 à cette date, mais cette somme achèterait ce qu'environ 921 000 achètent aujourd'hui. Avec un taux de retrait de 4 %, cela représente environ 36 800 par an en valeur actuelle, bien loin des 60 000 que vous aviez prévus.

Si vous utilisez un autre calculateur, vérifiez s'il attend le rendement avant ou après inflation. Saisir 8 % dans un champ qui attend un rendement réel vous donne le premier résultat.

## Régler l'inflation dans le planificateur

1. Dans la barre latérale, ouvrez **Analyses**, puis **FIRE** sous **Investissements**.
2. Trouvez **Rendement annuel (%)** dans le panneau **Hypothèses**. Sur un écran étroit, cliquez sur **Modifier les hypothèses** pour l'ouvrir.
3. Choisissez d'où vient votre rendement.

Votre choix détermine qui fixe le taux d'inflation :

- **Un préréglage de marché**, comme **S&P 500** ou **Actions Monde (global)**. Il intègre 3 % d'inflation américaine, et vous ne pouvez pas la modifier. L'option affiche les deux chiffres, par exemple « ≈4.9% réel (8% nominal, inflation US 3%) ».
- **Un de vos portefeuilles**, avec son propre rendement annuel à ce jour. Vous réglez l'**Inflation** avec un curseur de 0 % à 10 %.
- **Un rendement personnalisé**, de -10 % à 30 %, avec le même curseur.

Saisissez le rendement avant inflation. Le planificateur retire l'inflation pour vous : la soustraire vous-même au préalable la compterait deux fois.

![Le planificateur FIRE sur grand écran, avec le temps restant avant FIRE, la barre de progression, les cartes des types de FIRE, le graphique du patrimoine net et le panneau « Assumptions » à droite](/img/landing/screenshots/features/stats/fire-planner-overview@2x.webp)

## Et si vous ne vivez pas aux États-Unis ?

Si vos prix augmentent à un autre rythme qu'aux États-Unis, choisissez un rendement personnalisé et placez le curseur sur le taux de votre pays. Les préréglages associent des rendements américains et mondiaux à l'inflation américaine. Le plan couvre des décennies, donc une moyenne de long terme convient mieux que le chiffre de l'an dernier.

Un point de pourcentage compte plus qu'il n'y paraît. Voici le même exemple, avec 200 000 d'épargne, 2 000 par mois et un rendement de 8 % :

| Inflation | Rendement réel | Temps pour atteindre 1 500 000 en valeur actuelle |
| --------- | -------------- | ------------------------------------------------- |
| 2 %       | 5,88 %         | 19 ans et 10 mois                                 |
| 3 %       | 4,85 %         | 22 ans et 1 mois                                  |
| 4 %       | 3,85 %         | 24 ans et 11 mois                                 |
| 5 %       | 2,86 %         | 28 ans et 7 mois                                  |

Personne ne sait quelle ligne sera la vôtre. Essayez un point au-dessus et au-dessous de votre taux et voyez si vous pourriez vivre avec la date la plus tardive.

## Votre versement mensuel augmente-t-il avec l'inflation ?

Oui, le planificateur part de ce principe : il traite le **Versement mensuel** comme un montant en valeur actuelle. 2 000 par mois signifie que vous épargnez 2 000 maintenant et que vous augmentez ce montant avec l'inflation chaque année, ce qui se fait tout seul si votre salaire suit et que vous en épargnez la même part.

Si vous mettiez en place un virement permanent de 2 000 sans jamais y toucher, l'exemple ci-dessus prendrait 24 ans et 9 mois au lieu de 22 ans et 1 mois. Le planificateur n'a pas de réglage pour un versement fixe : saisissez donc un montant plus faible si le vôtre ne doit pas augmenter.

## Vérifiez les dépenses derrière l'objectif

L'inflation s'applique aux dépenses annuelles dont vous partez, quelles qu'elles soient. En mode **Auto**, le planificateur utilise vos dépenses mensuelles moyennes × 12, calculées sur vos 12 derniers mois complets au maximum. Il lui en faut au moins 3.

Cette moyenne inclut les remboursements de prêts et de crédit immobilier. Si votre crédit immobilier est soldé avant votre retraite, le plan finance une facture que vous n'aurez plus, et l'augmente en plus avec l'inflation. Ajoutez sa catégorie à **Exclu des dépenses**, avec tout ce qui s'arrête, comme la garde d'enfants ou les trajets domicile-travail. Vous pouvez aussi saisir votre propre chiffre, aux prix d'aujourd'hui.

## Pourquoi votre ancien patrimoine net paraît-il plus élevé sur le graphique ?

Le graphique convertit les soldes passés en valeur actuelle, pour qu'ils s'alignent sur la projection. Avec 3 % d'inflation, les 100 000 que vous aviez il y a 10 ans apparaissent comme environ 134 000. Vos comptes conservent les chiffres d'origine.

![Le graphique FIRE avec une ligne pleine du patrimoine net jusqu'à aujourd'hui, une projection en pointillés avec une fourchette ombrée et la ligne de l'objectif FIRE](/img/landing/screenshots/features/stats/fire-planner-chart@2x.webp)

## Et si votre rendement ne bat pas l'inflation ?

Réglez un rendement de 3 % avec une inflation de 4 %, et le planificateur vous avertit que votre solde diminue en valeur actuelle. Vous pouvez encore atteindre un objectif en épargnant, mais la croissance n'aide plus, et le planificateur ne peut pas calculer Coast FIRE, qui repose uniquement sur la croissance.

Cela peut vous arriver si vous gardez l'essentiel de votre épargne en liquidités.

## Que laisse de côté le planificateur ?

- **Une inflation qui change.** Il utilise un seul taux pour tout le plan. Quelques années de forte inflation juste avant ou après votre départ à la retraite feraient plus de dégâts que la moyenne ne le laisse penser.
- **Des rendements qui changent.** Il utilise aussi un seul rendement pour chaque année. La fourchette sous **Temps jusqu'à FIRE** montre votre date avec des rendements supérieurs ou inférieurs de 2 points.
- **Impôts, frais et pensions.** Si une pension de l'État doit couvrir une partie de vos dépenses, le plan ne le sait pas.

Considérez cette date comme une estimation, pas comme un conseil financier. Revérifiez-la quand vos dépenses, votre épargne ou l'inflation de votre pays changent.
