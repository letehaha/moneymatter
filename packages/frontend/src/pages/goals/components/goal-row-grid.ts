// Rows are subgrids of one list grid, so content-sized tracks line up across every row.
// Padding lives in the logo and menu tracks: padding on a subgrid row shifts its edge items without widening fixed tracks.
// Tracks: logo, name, progress, needed monthly, target date, status, amount, menu (progress/status from @2xl, the two after progress from @6xl).
export const GOAL_LIST_GRID =
  'grid grid-cols-[44px_minmax(0,1fr)_fit-content(120px)_44px] gap-x-2 @2xl/goals:grid-cols-[48px_minmax(0,1.6fr)_minmax(0,1fr)_fit-content(180px)_fit-content(140px)_44px] @2xl/goals:gap-x-3 @6xl/goals:grid-cols-[48px_minmax(0,1.6fr)_minmax(0,1fr)_minmax(88px,max-content)_minmax(88px,max-content)_fit-content(196px)_fit-content(140px)_44px] @6xl/goals:gap-x-4';

export const GOAL_ROW_GRID = 'col-span-full grid min-h-13 grid-cols-subgrid items-center py-3';
