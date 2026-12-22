---
name: design-interface
description: Rules and process for deciding what goes on a screen in the MoneyMatter web app – text, layout, density, behavior. Use when asked to design a new feature's UI, redesign or rework an existing page, dialog or section, propose layout options, or make mockups for packages/frontend. Trigger on "design", "redesign", "rework this page", "how should X look", "/design-interface". Not a review checklist, and not for the landing page.
---

# Design interface

This skill decides **what** goes on a screen. `.claude/skills/frontend-rules/SKILL.md` decides **how** it is built (components, tokens, sizes, casing); read it before mocking up or coding. When both cover a topic, this skill settles whether an element exists and `frontend-rules` settles how it looks.

**Scope:** the rules apply to the UI being designed or redesigned now. Existing screens may break them. Don't fix those, and don't copy the violation into new work.

## Process

1. **Read what exists.** Open the current page, its sibling pages and the components they share. For a new pattern, look up how established products solve it (Mobbin or similar).
2. **Name the job.** State in one sentence what the user comes to this view to do. That picks the dominant element and the primary action.
3. **Large redesign or new page: offer options first.** Make about 3 mockups that differ in structure, not in styling, then wait for the user to choose before coding. Small changes skip this step.
4. **Critique, then delete.** Before showing anything, go through the rules below and remove more. For each element ask what the user could no longer do without it. If the answer is nothing, delete it.
5. **Build it** with `frontend-rules`.
6. **Clean up.** When UI is removed, remove what only it used: components, composables, API calls, queries, translation keys. If a backend endpoint is left without a web caller, tell the user instead of deleting it, because the iOS app may use it.

## Text

- Delete all text the user can act without. Don't over-explain, especially with sublabels.
- Use words customers understand, with one term per concept on every surface. Don't leak codebase details or tech jargon into the UI.
- Put helpful but secondary explanations in tooltips (`components/common/responsive-tooltip.vue`, which also opens on tap), not on the page as sublabels or walls of text.
- Show each fact once per page.
- An input needs one label. Don't add a sublabel except to display an error. The placeholder that `frontend-rules` requires stays.
- Write plain, literal copy. No slogans, cute headings, or "X, not Y" phrasing.
- Buttons name the exact action ("Create budget", not "Submit").
- No eyebrow labels or zero-padded numbering ("01", "02").
- Never join words with separator characters (`word · word`, `a | b`). Use a layout that fits the content.

## Less UI

- Be as minimal as reasonably possible. A page shouldn't feel busy or overwhelm the user.
- Delete low-value data: unnecessary counts, timestamps, KPI tiles and share bars, unless the user can act on them.
- Use the fewest borders possible, and never nest them.
- Never use a colored left border as an accent.
- Use a badge only for an exception the user must notice, never for the default case or plain metadata.
- Use color only for meaning.
- No glows, gradients, pulsing dots, or decorative icons. Pick icons that match the meaning.
- Hide a section that doesn't apply. Show an empty state with an action only when the user can add the missing data.

## Layout

- Use proximity: related items sit close together, and larger gaps between groups give the page visual breaks.
- Put each control next to the thing it changes.
- Keep the main content above the fold on a 14-inch laptop, and account for narrow container widths.
- Give each view one dominant element. Simple, but not bland.
- Use the shared page container (`components/common/page-wrapper.vue`). Inside it, use the available width before wrapping or truncating, and don't add extra max widths to text.
- Align items exactly, and give sibling controls the same size.
- No layout shift: reserve space for loading, hover and selected states, and never change font weight on selection.

## Behavior

- Make the full row clickable, with a cue that is visible before hover.
- Show a summary first, and cap long lists with "Show more".
- Use one skeleton that matches the final layout. Never chain skeletons or flash an empty state while loading.
- Use one filled primary button per view.
- Never nest modals. Find or propose a different mechanism.
- Keep tabs and filters in the URL so views are shareable and survive a refresh.

## Consistency

- Reuse the existing component before designing a new one.
- If the new design makes sibling pages inconsistent, name those pages to the user. Don't change them unasked.
- Show logos instead of words whenever possible for brands, banks and integrations.
- Use monospace only for literal machine text (code, commands, IDs). Dropdown and menu options use the body font.
