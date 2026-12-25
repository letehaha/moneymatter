type FileIdentity = { filename: string; size: number };

const toKey = ({ filename, size }: FileIdentity) => `${size}:${filename}`;

/** For each of `files`, one entry of `among` with the same name and size; each entry is matched once. */
export const findSameFiles = <T extends FileIdentity>({ files, among }: { files: FileIdentity[]; among: T[] }): T[] => {
  const rest = [...among];
  return files.flatMap((file) => {
    const index = rest.findIndex((candidate) => toKey(candidate) === toKey(file));
    return index === -1 ? [] : rest.splice(index, 1);
  });
};

export const hasSameFiles = ({ from, to }: { from: FileIdentity[]; to: FileIdentity[] }): boolean =>
  from.length === to.length && findSameFiles({ files: from, among: to }).length === from.length;
