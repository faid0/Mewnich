import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, stat, rm, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(
  await readFile(new URL('../model/encoder.json', import.meta.url), 'utf8'),
);
const total = manifest.files.reduce((sum, file) => sum + file.bytes, 0);
// Leave room for our small trained head; the actual combined size is checked
// again by the training script and before the browser model is initialized.
if (total + 1_000_000 >= manifest.maxModelBytes)
  throw new Error('Model assets exceed the strict 200 MB limit.');
console.log(
  `Pinned multilingual encoder: ${(total / 1_000_000).toFixed(2)} MB, below 200 MB.`,
);

async function valid(path, file) {
  if ((await stat(path).catch(() => undefined))?.size !== file.bytes)
    return false;
  const hash = createHash(file.sha256 ? 'sha256' : 'sha1');
  if (file.gitSha1) hash.update(`blob ${file.bytes}\0`);
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex') === (file.sha256 ?? file.gitSha1);
}

for (const file of manifest.files) {
  const destination = resolve(root, '.cache/model/encoder', file.path);
  const temporary = `${destination}.part`;
  await rm(temporary, { force: true });
  if (await valid(destination, file)) {
    console.log(`Verified ${file.path}`);
    continue;
  }
  // Remove an invalid old copy before replacing it, so two large copies of
  // the weights do not coexist inside the model asset directory.
  await rm(destination, { force: true });
  await mkdir(dirname(destination), { recursive: true });
  console.log(
    `Downloading ${file.path} (${(file.bytes / 1_000_000).toFixed(2)} MB)…`,
  );
  try {
    const response = await fetch(
      `https://huggingface.co/${manifest.repository}/resolve/${manifest.revision}/${file.path}`,
      {
        signal: AbortSignal.timeout(10 * 60 * 1000),
      },
    );
    if (!response.ok || !response.body)
      throw new Error(`HTTP ${response.status}`);
    let received = 0;
    let lastPercent = 0;
    const bounded = new Transform({
      transform(chunk, _encoding, callback) {
        received += chunk.length;
        if (received > file.bytes)
          return callback(new Error('File exceeds its pinned size.'));
        const percent = Math.floor((received / file.bytes) * 10) * 10;
        if (file.bytes > 20_000_000 && percent > lastPercent) {
          console.log(`${file.path}: ${percent}%`);
          lastPercent = percent;
        }
        callback(null, chunk);
      },
    });
    await pipeline(
      Readable.fromWeb(response.body),
      bounded,
      createWriteStream(temporary),
    );
    if (!(await valid(temporary, file)))
      throw new Error('Pinned size or checksum does not match.');
    await rename(temporary, destination);
  } catch (error) {
    await rm(temporary, { force: true });
    throw new Error(`Could not download ${file.path}: ${error.message}`, {
      cause: error,
    });
  }
}
console.log(
  'Model files verified. No model downloads are needed by the extension.',
);
