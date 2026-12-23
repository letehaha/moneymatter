---
title: How to use a FIRE calculator with inflation
description: See what inflation does to your FIRE number and date, with worked examples, and set the return, inflation and spending in MoneyMatter's planner to match.
published: 2026-12-23
related:
  - /features/fire-planner
  - /features/net-worth-tracker
  - /features/investment-tracking
docs:
  - label: FIRE planner
    href: https://docs.moneymatter.app/stats/fire-planner/
  - label: How stats are calculated
    href: https://docs.moneymatter.app/stats/how-stats-are-calculated/
---

You spend 60,000 a year and plan to withdraw 4% of your savings each year once you stop working. Your FIRE number is 60,000 ÷ 0.04 = 1,500,000. But you won't retire this year, and in 20 years 60,000 won't buy what it buys now.

This guide shows how much that changes your date, then how to set inflation in MoneyMatter's FIRE planner. The planner is part of the Plus plan.

## One target, two ways to write it

At 3% inflation a year, the same lifestyle costs more each decade, so the target grows with it:

| Retire in | Yearly spending then | FIRE number then | In today's money |
| --------- | -------------------- | ---------------- | ---------------- |
| Today     | 60,000               | 1,500,000        | 1,500,000        |
| 10 years  | 80,635               | 2,015,875        | 1,500,000        |
| 20 years  | 108,367              | 2,709,167        | 1,500,000        |
| 30 years  | 145,636              | 3,640,894        | 1,500,000        |

Both FIRE number columns describe the same life. MoneyMatter uses the last one. When the planner says 1.5M, it means 1.5M of today's buying power, which you can compare with your rent and your groceries.

## The mistake that takes years off your date

A target in today's money needs a return in today's money too. That's the real return, meaning growth after inflation:

**Real return = (1 + return) ÷ (1 + inflation) − 1**

With an 8% return and 3% inflation, that's 1.08 ÷ 1.03 − 1 = 4.85%.

Say you have 200,000 saved and add 2,000 a month towards the 1,500,000:

- **Growing at 8%, with inflation ignored:** 16 years 6 months.
- **Growing at 4.85%, after inflation:** 22 years 1 month.

The first plan is more than 5 years too early. Your account would show 1,500,000 on that date, but it would buy what about 921,000 buys today. At a 4% withdrawal rate, that supports about 36,800 a year in today's money, well short of the 60,000 you planned on.

If you use another calculator, check whether it wants the return before or after inflation. Typing 8% into a field that expects a real return gives you the first answer.

## Set inflation in the planner

1. In the sidebar, open **Analytics**, then **FIRE** under **Investments**.
2. Find **Annual return (%)** in the **Assumptions** panel. On a narrow screen, click **Adjust assumptions** to open it.
3. Pick where your return comes from.

Your choice decides who sets the inflation rate:

- **A market preset**, such as **S&P 500** or **Total world stock**. It has 3% US inflation built in, and you can't change it. The option shows both figures, for example "≈4.9% real (8% nominal, 3% US inflation)".
- **One of your portfolios**, at its own yearly return so far. You set **Inflation** with a slider from 0% to 10%.
- **A custom return**, from -10% to 30%, with the same slider.

Enter the return before inflation. The planner takes inflation off for you, so subtracting it yourself first would count it twice.

![The FIRE planner on a wide screen, with the time to FIRE, progress bar, FIRE type cards, net worth chart and the Assumptions panel on the right](/img/landing/screenshots/features/stats/fire-planner-overview@2x.webp)

## What if you don't live in the US?

If your prices rise at a different pace than in the US, choose a custom return and set the slider to your country's rate. The presets pair US and global returns with US inflation. The plan covers decades, so a long-run average fits better than last year's figure.

One point matters more than it looks. Here's the same example, with 200,000 saved, 2,000 a month and an 8% return:

| Inflation | Real return | Time to 1,500,000 in today's money |
| --------- | ----------- | ---------------------------------- |
| 2%        | 5.88%       | 19 years 10 months                 |
| 3%        | 4.85%       | 22 years 1 month                   |
| 4%        | 3.85%       | 24 years 11 months                 |
| 5%        | 2.86%       | 28 years 7 months                  |

Nobody knows which row you'll get. Try a point either side of your rate and see if you could live with the later date.

## Does your monthly contribution rise with inflation?

Yes, the planner assumes it does: it treats **Monthly contribution** as today's money. 2,000 a month means you save 2,000 now and raise it with inflation each year, which happens by itself if your pay keeps pace and you save the same share of it.

If you'd set up a 2,000 standing order and never touch it, the example above takes 24 years 9 months instead of 22 years 1 month. The planner has no setting for a flat contribution, so enter a lower amount if yours won't grow.

## Check the spending behind the target

Inflation works on whatever yearly spending you start with. On **Auto**, the planner uses your average monthly expenses × 12, from up to your last 12 full months. It needs at least 3.

That average includes loan and mortgage payments. If your mortgage will be paid off before you retire, the plan funds a bill you won't have, and raises it with inflation as well. Add its category to **Not counted as spending**, along with anything else that ends, such as childcare or commuting. You can also type your own figure, in today's prices.

## Why does your old net worth look higher on the chart?

The chart converts past balances to today's money, so they line up with the projection. At 3% inflation, the 100,000 you had 10 years ago shows as about 134,000. Your accounts still hold the original figures.

![The FIRE chart with a solid net worth line up to today, a dashed projection with a shaded range, and the FIRE target line](/img/landing/screenshots/features/stats/fire-planner-chart@2x.webp)

## What if your return doesn't beat inflation?

Set a 3% return with 4% inflation and the planner warns you that your balance shrinks in today's money. You can still reach a target by saving, but growth no longer helps, and the planner can't work out Coast FIRE, which relies on growth alone.

You may see this if you keep most of your savings in cash.

## What does the planner leave out?

- **Inflation that changes.** It uses one rate for the whole plan. A few years of high inflation just before or after you retire would hurt more than the average suggests.
- **Returns that change.** It uses one return for every year too. The range under **Time to FIRE** shows your date with returns 2 points higher or lower.
- **Taxes, fees and pensions.** If a state pension will cover part of your spending, the plan doesn't know.

Treat the date as an estimate, not financial advice. Check it again when your spending, your savings or your country's inflation changes.
