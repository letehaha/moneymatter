import { findSameFiles, hasSameFiles } from './same-files';

const file = (filename: string, size = 1) => ({ filename, size });

describe('same files', () => {
  it('matches each file once by name and size', () => {
    const among = [
      { ...file('a.pdf'), id: 1 },
      { ...file('a.pdf'), id: 2 },
      { ...file('a.pdf', 9), id: 3 },
    ];

    expect(findSameFiles({ files: [file('a.pdf'), file('b.pdf')], among }).map(({ id }) => id)).toEqual([1]);
    expect(findSameFiles({ files: [file('a.pdf'), file('a.pdf')], among }).map(({ id }) => id)).toEqual([1, 2]);
  });

  it.each([
    ['both empty', [], [], true],
    ['another order', [file('a'), file('b')], [file('b'), file('a')], true],
    ['another size', [file('a')], [file('a', 2)], false],
    ['an extra copy', [file('a')], [file('a'), file('a')], false],
    ['the same count of different files', [file('a'), file('a')], [file('a'), file('b')], false],
  ])('compares lists: %s', (_, from, to, expected) => {
    expect(hasSameFiles({ from, to })).toBe(expected);
  });
});
