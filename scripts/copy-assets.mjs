// Copies the OCR engine, language data and PDF support files out of
// node_modules so the site serves everything itself and never uses a CDN.
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const out = 'public/vendor';
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/tesseract`, { recursive: true });

const copy = (from, to) => cpSync(`node_modules/${from}`, `${out}/${to}`, { recursive: true });

copy('tesseract.js/dist/worker.min.js', 'tesseract/worker.min.js');
for (const build of ['lstm', 'simd-lstm', 'relaxedsimd-lstm']) {
  copy(`tesseract.js-core/tesseract-core-${build}.wasm.js`, `tesseract/tesseract-core-${build}.wasm.js`);
}
copy('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'tesseract/eng.traineddata.gz');
copy('pdfjs-dist/build/pdf.worker.min.mjs', 'pdf/pdf.worker.min.js');
for (const dir of ['cmaps', 'standard_fonts', 'wasm']) copy(`pdfjs-dist/${dir}`, `pdf/${dir}`);
