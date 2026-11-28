import {
  env,
  AutoTokenizer,
  Tensor,
  mean_pooling,
} from '@huggingface/transformers';
import * as ort from 'onnxruntime-web/wasm';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const directory = fileURLToPath(
  new URL('../.cache/model/encoder', import.meta.url),
);
const manifest = JSON.parse(
  await readFile(new URL('../model/encoder.json', import.meta.url), 'utf8'),
);
const cacheDirectory = new URL('../.cache/embeddings/', import.meta.url);
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.useBrowserCache = false;

let runtime;
async function loadRuntime() {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = new Uint8Array(
    await readFile(
      new URL(
        '../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',
        import.meta.url,
      ),
    ),
  );
  const tokenizer = await AutoTokenizer.from_pretrained(directory, {
    local_files_only: true,
  });
  const session = await ort.InferenceSession.create(
    new Uint8Array(
      await readFile(
        new URL(
          '../.cache/model/encoder/onnx/model_quantized.onnx',
          import.meta.url,
        ),
      ),
    ),
    { executionProviders: ['wasm'] },
  );
  return { tokenizer, session };
}
export async function embedTexts(texts) {
  // Cache only the development dataset vectors. Browser page text is never
  // written by this script and is never sent to a remote model service.
  const hash = createHash('sha256')
    .update(
      JSON.stringify({
        revision: manifest.revision,
        backend: ort.env.versions.web,
        batchSize: 1,
        texts,
      }),
    )
    .digest('hex');
  const cacheFile = new URL(`${hash}.json`, cacheDirectory);
  try {
    return JSON.parse(await readFile(cacheFile, 'utf8'));
  } catch {}
  runtime ??= loadRuntime();
  const { tokenizer, session } = await runtime;
  const vectors = [];
  // One text at a time keeps dynamic quantization independent of neighboring
  // passages. Use the same WASM backend, tokenization and pooling as the browser.
  for (let index = 0; index < texts.length; index++) {
    const tokens = tokenizer([texts[index]], {
      padding: true,
      truncation: true,
    });
    const inputs = Object.fromEntries(
      session.inputNames.map((name) => [
        name,
        new ort.Tensor(tokens[name].type, tokens[name].data, tokens[name].dims),
      ]),
    );
    const output = (await session.run(inputs)).last_hidden_state;
    const pooled = mean_pooling(
      new Tensor(output.type, output.data, output.dims),
      tokens.attention_mask,
    ).normalize(2, -1);
    vectors.push(pooled.tolist()[0]);
    if (index % 64 === 0)
      console.log(
        `Embedding ${index + 1}/${texts.length} examples with browser WASM…`,
      );
  }
  await mkdir(cacheDirectory, { recursive: true });
  await writeFile(cacheFile, JSON.stringify(vectors));
  return vectors;
}
