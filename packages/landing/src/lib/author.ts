export const AUTHOR_NAME = 'Dmytro Svyrydenko';
export const AUTHOR_GITHUB_URL = 'https://github.com/letehaha';

/** schema.org Person. One `@id` on every page, so crawlers read them all as the same author. */
export const AUTHOR_SCHEMA = {
  '@type': 'Person',
  '@id': 'https://moneymatter.app/about#author',
  name: AUTHOR_NAME,
  url: 'https://moneymatter.app/about',
  jobTitle: 'Software engineer',
  worksFor: { '@id': 'https://moneymatter.app/#organization' },
  sameAs: [AUTHOR_GITHUB_URL],
};
