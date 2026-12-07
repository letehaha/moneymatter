export interface SearchableSetting {
  label: string;
  description?: string;
}

export interface SettingMatch<T extends SearchableSetting> {
  item: T;
  /** Where every term was found. `description` means at least one term is missing from the label. */
  matchedIn: 'label' | 'description';
}

export interface TextSegment {
  text: string;
  isMatch: boolean;
}

const EXCERPT_LEAD_CHARS = 40;

export const getSearchTerms = ({ query }: { query: string }): string[] =>
  query.toLowerCase().split(/\s+/).filter(Boolean);

const rankLabel = ({ label, term }: { label: string; term: string }): number => {
  if (label.startsWith(term)) return 0;
  if (label.split(/\s+/).some((word) => word.startsWith(term))) return 1;
  return 2;
};

const DESCRIPTION_RANK = 3;

/**
 * Every term must appear in the label or the description. Label matches rank first (prefix, then
 * word start, then anywhere), description matches last; ties keep the input order.
 */
export const matchSettings = <T extends SearchableSetting>({
  items,
  query,
}: {
  items: T[];
  query: string;
}): SettingMatch<T>[] => {
  const terms = getSearchTerms({ query });
  if (!terms.length) return [];

  const ranked: { match: SettingMatch<T>; rank: number; index: number }[] = [];

  items.forEach((item, index) => {
    const label = item.label.toLowerCase();
    const description = item.description?.toLowerCase() ?? '';
    const missingFromLabel = terms.filter((term) => !label.includes(term));
    if (!missingFromLabel.every((term) => description.includes(term))) return;

    const isLabelMatch = !missingFromLabel.length;
    ranked.push({
      match: { item, matchedIn: isLabelMatch ? 'label' : 'description' },
      rank: isLabelMatch ? rankLabel({ label, term: terms[0]! }) : DESCRIPTION_RANK,
      index,
    });
  });

  return ranked.sort((a, b) => a.rank - b.rank || a.index - b.index).map(({ match }) => match);
};

/** Splits `text` into matched and unmatched runs, merging overlapping term hits. */
export const splitByTerms = ({ text, terms }: { text: string; terms: string[] }): TextSegment[] => {
  const lower = text.toLowerCase();
  const ranges: [number, number][] = [];

  for (const term of terms) {
    let from = lower.indexOf(term);
    while (from !== -1) {
      ranges.push([from, from + term.length]);
      from = lower.indexOf(term, from + term.length);
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);

  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (end <= cursor) continue;
    const from = Math.max(start, cursor);
    const previous = segments.at(-1);
    if (from > cursor) segments.push({ text: text.slice(cursor, from), isMatch: false });
    else if (previous?.isMatch) {
      previous.text += text.slice(from, end);
      cursor = end;
      continue;
    }
    segments.push({ text: text.slice(from, end), isMatch: true });
    cursor = end;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), isMatch: false });

  return segments;
};

/** Trims the start of a long text so the first matched term shows near the beginning. */
export const excerptAroundMatch = ({ text, terms }: { text: string; terms: string[] }): string => {
  const lower = text.toLowerCase();
  const first = Math.min(...terms.map((term) => lower.indexOf(term)).filter((index) => index !== -1));
  if (!Number.isFinite(first) || first <= EXCERPT_LEAD_CHARS) return text;

  const wordStart = text.indexOf(' ', first - EXCERPT_LEAD_CHARS);
  const start = wordStart === -1 || wordStart >= first ? first : wordStart + 1;
  return `…${text.slice(start)}`;
};
