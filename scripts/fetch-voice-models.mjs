// Downloads the Whisper speech-to-text models once, into whisper-files/models,
// and copies the ONNX WebAssembly runtime into whisper-files/ort. They are
// kept out of git and out of public/. The dev server serves them at /whisper/,
// and a production build copies the app's model into dist/whisper/ only when
// built with VITE_ENABLE_WHISPER=true. Voice typing in Firefox and Safari and
// the voice lab
// (voice-lab.html) then loads both from this site, never from Hugging Face or
// a CDN while someone is using it. The files hold no one's words.
// Run: node scripts/fetch-voice-models.mjs
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const root = join(import.meta.dirname, '..');
const MODELS = {
  'onnx-community/whisper-tiny.en': [
    'onnx/encoder_model_quantized.onnx',
    'onnx/encoder_model.onnx',
    'onnx/decoder_model_merged_quantized.onnx',
  ],
  'onnx-community/whisper-base.en': ['onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx'],
};
const SHARED = [
  'config.json',
  'generation_config.json',
  'preprocessor_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'special_tokens_map.json',
  'added_tokens.json',
  'normalizer.json',
  'vocab.json',
  'merges.txt',
];

for (const [model, files] of Object.entries(MODELS)) {
  for (const file of [...SHARED, ...files]) {
    const target = join(root, 'whisper-files/models', model, file);
    if (existsSync(target)) continue;
    const response = await fetch(`https://huggingface.co/${model}/resolve/main/${file}`);
    if (!response.ok) throw new Error(`${model}/${file}: ${response.status}`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, Buffer.from(await response.arrayBuffer()));
    console.log(`downloaded ${model}/${file}`);
  }
}

const ortSource = join(root, 'node_modules/onnxruntime-web/dist');
const ortTarget = join(root, 'whisper-files/ort');
mkdirSync(ortTarget, { recursive: true });
for (const file of readdirSync(ortSource).filter((name) => /^ort-wasm.*\.(wasm|mjs)$/.test(name))) {
  copyFileSync(join(ortSource, file), join(ortTarget, file));
}
console.log('copied the ONNX runtime to whisper-files/ort');
