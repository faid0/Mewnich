import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

// Count every model file, including unexpected additions, rather than only the
// expected encoder. A second set of weights must not bypass the asset limit.
export async function inspectModelAssets(
  directory: string,
  maxBytes = 200_000_000,
): Promise<number> {
  async function total(path: string): Promise<number> {
    let bytes = 0;
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const child = join(path, entry.name);
      if (entry.isDirectory()) bytes += await total(child);
      else if (entry.isFile()) bytes += (await stat(child)).size;
      else
        throw new Error('Model assets must be ordinary files, not symlinks.');
      if (bytes >= maxBytes)
        throw new Error('Combined model assets must be strictly below 200 MB.');
    }
    return bytes;
  }
  return total(directory);
}
