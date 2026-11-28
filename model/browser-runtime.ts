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
import { LruCache } from '../shared/lru-cache';
import type { TextInput, TextAssessment } from '../shared/classification';

let loading:
  | Promise<{ extractor: FeatureExtractionPipeline; head: ClassifierHead }>
  | undefined;
const cache = new LruCache<string, TextAssessment>(2000);
let queue = Promise.resolve();
let outstanding = 0;
let generation = 0;

function configureRuntime() {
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
  if (!wasm)
    throw new Error('The WebAssembly inference backend is unavailable.');
  wasm.numThreads = 1;
  wasm.proxy = false;
  wasm.wasmPaths = {
    wasm: browser.runtime.getURL('/wasm/ort-wasm-simd-threaded.wasm'),
  };
}

async function loadClassifier() {
  configureRuntime();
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
  if (
    !isClassifierHead(head, encoder.dimensions) ||
    head.encoderRevision !== encoder.revision
  )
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
    const missing = [
      ...new Set(
        inputs.map((input) => input.text).filter((text) => !cache.has(text)),
      ),
    ];
    if (missing.length) {
      const fresh = new Map<string, TextAssessment>();
      for (const text of missing) {
        if (requestGeneration !== generation)
          throw new Error('The model scan was cancelled.');
        const output = await extractor([text], {
          pooling: 'mean',
          normalize: true,
        });
        fresh.set(
          text,
          assessEmbedding((output.tolist() as number[][])[0]!, head),
        );
      }
      const results = inputs.map(
        (input) => cache.get(input.text) ?? fresh.get(input.text)!,
      );
      if (requestGeneration === generation) {
        for (const [text, result] of fresh) cache.set(text, result);
      }
      return results;
    }
    return inputs.map((input) => cache.get(input.text)!);
  });
  queue = task.then(
    () => undefined,
    () => undefined,
  );
  return task.finally(() => {
    outstanding--;
  });
}
