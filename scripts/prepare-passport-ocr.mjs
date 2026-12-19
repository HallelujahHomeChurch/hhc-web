import {copyFileSync, mkdirSync} from 'node:fs';

// Keep the model and both parts of the OCR runtime on the same origin.
// Generate from lockfile-pinned packages, including their redistribution notices.
const output = 'public/assets/passport-ocr-7-2.0.6';
mkdirSync(output, {recursive: true});
for (const [source, name] of [
  ['tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['tesseract.js/dist/worker.min.js.LICENSE.txt', 'worker.min.js.LICENSE.txt'],
  ['tesseract.js/LICENSE.md', 'tesseract.LICENSE.txt'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'core.wasm.js'],
  ['tesseract.js-core/LICENSE', 'core.LICENSE.txt'],
  ['web-mrz-reader/public/model/mrz.traineddata.gz', 'mrz.traineddata.gz'],
  ['web-mrz-reader/LICENSE', 'model.LICENSE.txt'],
]) copyFileSync('node_modules/' + source, output + '/' + name);
