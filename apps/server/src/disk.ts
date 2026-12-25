import { lstat, readdir, stat, statfs } from 'node:fs/promises';
import { join, parse, resolve } from 'node:path';

export interface FileOf {
  /** Inside the folder that was read, with "/". */
  readonly path: string;
  readonly bytes: number;
  /** The same data has a name outside this folder too: it takes no room here. */
  readonly shared: boolean;
  /** Another name in this folder already counts for this data. */
  readonly again: boolean;
  /** Which file this is, to know it again before it is removed. */
  readonly key: string;
}
export interface Tree {
  readonly files: readonly FileOf[];
  /** Links and junctions. They are never followed. */
  readonly links: readonly string[];
}

/** What is asked of disks. One object, so that a test can say how full a disk is. */
export const disk = {
  /** Bytes free for this user, or null when the disk doesn't tell. */
  async free(path: string): Promise<number | null> {
    try {
      const s = await statfs(path);
      return s.bavail * s.bsize;
    } catch {
      return null;
    }
  },
  /** Which disk a path is on: only files of one disk can be linked. */
  device: async (path: string): Promise<string> => String((await stat(path, { bigint: true })).dev),
  name: (path: string): string => parse(resolve(path)).root.replace(/[\\/]+$/, '') || '/',
};

/** Every file of a folder. A few small questions to the disk at a time, and nothing is opened. */
export async function readTree(root: string): Promise<Tree> {
  const found: { path: string; bytes: number; names: number; key: string }[] = [];
  const links: string[] = [];
  const open = [''];
  for (let dir = open.pop(); dir !== undefined; dir = open.pop()) {
    const entries = await readdir(join(root, dir)).catch(() => []);
    for (const n of entries) {
      const path = dir ? `${dir}/${n}` : n;
      // lstat, as the folder's own list calls a file kept in the cloud a link.
      const s = await lstat(join(root, path), { bigint: true }).catch(() => null);
      if (!s) continue;
      if (s.isSymbolicLink()) links.push(path);
      else if (s.isDirectory()) open.push(path);
      else if (s.isFile())
        found.push({
          path,
          bytes: Number(s.size),
          names: Number(s.nlink),
          key: `${s.dev}:${s.ino}`,
        });
    }
  }
  const here = new Map<string, number>();
  for (const f of found) here.set(f.key, (here.get(f.key) ?? 0) + 1);
  const seen = new Set<string>();
  return {
    links,
    files: found.map(({ path, bytes, names, key }) => {
      const again = seen.has(key);
      seen.add(key);
      return { path, bytes, key, again, shared: names > (here.get(key) ?? 1) };
    }),
  };
}
