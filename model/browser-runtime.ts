import {
  env,
  pipeline,
  type FeatureExtractionPipeline,
} from '@huggingface/transformers';
import { browser } from 'wxt/browser';
import encoder from './encoder.json';
import {
  assessEmbedding,
  isClassifierHead,
  type ClassifierHead,
} from './classifier';
import type { TextInput, TextAssessment } from '../shared/classification';

// All runtime code and model assets come from this extension. Never fetch a
// remote model, tokenizer, registry entry, or WASM file while browsing.
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = new URL(
  './',
  browser.runtime.getURL('/model/head.json'),
).href;
env.useBrowserCache = false;
const wasm = env.backends.onnx.wasm;
if (wasm) {
  wasm.numThreads = 1;
  wasm.proxy = false;
  wasm.wasmPaths = {
    wasm: browser.runtime.getURL('/wasm/ort-wasm-simd-threaded.wasm'),
  };
}

let loading:
  | Promise<{ extractor: FeatureExtractionPipeline; head: ClassifierHead }>
  | undefined;
const cache = new Map<string, TextAssessment>();
let queue = Promise.resolve();
let outstanding = 0;
let generation = 0;

async function loadClassifier() {
  if (!wasm)
    throw new Error('The WebAssembly inference backend is unavailable.');
  const response = await fetch(browser.runtime.getURL('/model/head.json'));
  if (!response.ok)
    throw new Error(
      'Small model assets are not installed. Use Rules or run the model setup command.',
    );
  const text = await response.text();
  if (
    encoder.files.reduce((sum, file) => sum + file.bytes, 0) +
      new TextEncoder().encode(text).length >=
    encoder.maxModelBytes
  )
    throw new Error('Model assets exceed the 200 MB limit.');
  const head: unknown = JSON.parse(text);
  if (!isClassifierHead(head) || head.encoderRevision !== encoder.revision)
    throw new Error('The model head does not match the pinned encoder.');
  const extractor = await pipeline('feature-extraction', 'encoder', {
    dtype: 'q8',
    device: 'wasm',
    local_files_only: true,
  });
  return { extractor, head };
}

export function clearModelTextCache() {
  generation++;
  cache.clear();
}

export function classifyWithModel(
  inputs: TextInput[],
): Promise<TextAssessment[]> {
  if (outstanding >= 12)
    return Promise.reject(
      new Error('The small model is busy. Try rescanning in a moment.'),
    );
  outstanding++;
  const requestGeneration = generation;
  const task = queue.then(async () => {
    if (requestGeneration !== generation)
      throw new Error('The model scan was cancelled.');
    loading ??= loadClassifier().catch((error) => {
      loading = undefined;
      throw error;
    });
    const { extractor, head } = await loading;
    if (requestGeneration !== generation)
      throw new Error('The model scan was cancelled.');
    const key = (input: TextInput) =>
      `${input.language.toLowerCase()}\0${input.text}`;
    const missing = inputs.filter((input) => !cache.has(key(input)));
    if (missing.length) {
      const fresh = new Map<string, TextAssessment>();
      for (const input of missing) {
        if (requestGeneration !== generation)
          throw new Error('The model scan was cancelled.');
        const output = await extractor([input.text], {
          pooling: 'mean',
          normalize: true,
        });
        fresh.set(
          key(input),
          assessEmbedding((output.tolist() as number[][])[0]!, head),
        );
      }
      const results = inputs.map(
        (input) => cache.get(key(input)) ?? fresh.get(key(input))!,
      );
      if (requestGeneration === generation) {
        for (const [textKey, result] of fresh) {
          cache.set(textKey, result);
          if (cache.size > 2000) cache.delete(cache.keys().next().value!);
        }
      }
      return results;
    }
    return inputs.map((input) => cache.get(key(input))!);
  });
  queue = task.then(
    () => undefined,
    () => undefined,
  );
  return task.finally(() => {
    outstanding--;
  });
}
