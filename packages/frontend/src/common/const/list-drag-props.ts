/** Base `VueDraggable` options for reorderable lists. The touch delay lets a swipe still scroll the list. */
export const LIST_DRAG_PROPS = {
  animation: 200,
  delay: 150,
  delayOnTouchOnly: true,
  ghostClass: 'opacity-40',
} as const;
