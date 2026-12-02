const now = new Date();
const end = new Date(now.getFullYear() + (now.getMonth() === 11 ? 1 : 0), 0, 15);

/** Read at build time: a build outside Dec 1 - Jan 14 ships no winter markup, CSS or script. */
export const WINTER = [11, 0].includes(now.getMonth()) && now < end;

/** Epoch ms after which a page built in season turns its own decorations off. */
export const WINTER_END = end.getTime();
