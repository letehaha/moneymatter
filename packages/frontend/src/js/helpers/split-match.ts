export interface MatchParts {
  before: string;
  match: string;
  after: string;
}

/** Splits `text` around the first case-insensitive occurrence of `query`; no match leaves `match` empty. */
export const splitMatch = ({ text, query }: { text: string; query: string }): MatchParts => {
  const index = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (index < 0) return { before: text, match: '', after: '' };

  return {
    before: text.slice(0, index),
    match: text.slice(index, index + query.length),
    after: text.slice(index + query.length),
  };
};
