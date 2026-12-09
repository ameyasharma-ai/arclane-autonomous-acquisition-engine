---
name: symmetrical-grid-layout
description: Mandatory UI layout standard ensuring every card grid, bento layout, photo gallery, and multi-column panel across all websites is 100% symmetrical with zero orphan cards or dangling empty columns on any breakpoint.
---

# Symmetrical Grid & Panel Layout Standard

Whenever designing, generating, or editing any multi-column UI (card grids, bento grids, photo galleries, pricing packs, review grids, feature panels):

## 1. Zero Orphan Cards Rule
- **Never** leave a dangling single card or partially empty last row on desktop (`lg`/`xl`) or tablet (`md`/`sm`).
- Before choosing `grid-cols-*` or `col-span-*`, count the rendered items `N` and verify that every row sums cleanly to the full grid track count:
  - `N = 2` -> `grid-cols-1 sm:grid-cols-2`
  - `N = 3` -> `grid-cols-1 md:grid-cols-3`
  - `N = 4` -> `grid-cols-1 sm:grid-cols-2 lg:grid-cols-4` (or `sm:grid-cols-2` for 2x2)
  - `N = 6` -> `grid-cols-1 md:grid-cols-2 lg:grid-cols-3` (3x2 on tablet, 2x3 on desktop — **never** 2 wide + 3 narrow + 1 orphan!)
  - `N = 8` -> `grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`
  - `N = 12` -> `grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4`

## 2. Dynamic / Database-Driven Lists
- If item count `N` comes from a database and could vary, either:
  1. Compute last-row `col-span` dynamically in a `6`-column or `12`-column grid so the final row stretches evenly across all columns, OR
  2. Cap or slice preview grids cleanly (e.g. `.slice(0, 3)` for a 3-col preview, `.slice(0, 4)` for a 4-col preview) with a `"View All"` link.

## 3. Equal Card Heights & Mobile Image Aspect Ratios
- Always use `flex flex-col` on grid cards with `flex-1 flex flex-col justify-between` on the card body so action buttons/footers align horizontally across every card in the row.
- **Never** use tiny fixed heights like `h-20` or `h-24` on full-width mobile cards (`grid-cols-1`), which squash photos into thin horizontal strips; use `aspect-[16/10] sm:aspect-auto sm:h-28` (or `aspect-[4/3]`) so photos stay well-proportioned on mobile.

## 4. Mandatory Visual Check
- After building or editing any multi-panel section, inspect the rendered layout (or verify item counts vs `grid-cols-*` / `col-span-*` classes) across mobile, tablet, and desktop widths to confirm zero asymmetric trailing gaps.
