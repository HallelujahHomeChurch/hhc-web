import {scanPassport as scan, type PassportLighting} from '@hallelujahhomechurch/passport-scanner';

const assets = '/assets/passport-ocr-7-2.0.6';

export function scanPassport(file: File, signal: AbortSignal, onUnreadable?: (issue: PassportLighting) => void) {
  return scan(file, signal, {
    workerPath: assets + '/worker.min.js',
    corePath: assets + '/core.wasm.js',
    langPath: assets,
  }, onUnreadable);
}
