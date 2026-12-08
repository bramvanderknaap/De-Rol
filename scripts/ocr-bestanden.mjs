// Zet de OCR-bestanden (Tesseract en de Nederlandse taaldata) in public/ocr, zodat De Rol ze van
// de eigen site laadt en er geen bestand of tekst naar een andere server gaat.
// Draait vanzelf voor `npm run dev` en `npm run build`.
import { copyFileSync, mkdirSync } from 'node:fs'

const doel = 'public/ocr'
mkdirSync(doel, { recursive: true })
const bestanden = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  // Alleen de LSTM-varianten: De Rol gebruikt alleen de LSTM-herkenning (OEM 1). De browser kiest er één.
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js'],
  ['node_modules/@tesseract.js-data/nld/4.0.0_best_int/nld.traineddata.gz', 'nld.traineddata.gz'],
]
for (const [van, naar] of bestanden) copyFileSync(van, `${doel}/${naar}`)
console.log(`OCR-bestanden in ${doel}`)
