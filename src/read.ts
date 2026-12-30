import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { Worker as OcrWorker } from 'tesseract.js';
import { layout, type Item, type Row } from './layout';

export const MAX_BYTES = 25 * 1024 * 1024;
export const MAX_PAGES = 20;

/** An error whose message is written for the user. */
export class ReadError extends Error {}

const asset = (path: string) => new URL(`vendor/${path}`, document.baseURI).href;

// A page whose own text is shorter than this may be a scan with a stamp on it.
const SPARSE_TEXT = 200;
const OCR_LONG_SIDE = 2600;

type Progress = (message: string, fraction: number) => void;

export async function readDocument(file: File, onProgress: Progress, signal: AbortSignal): Promise<Row[]> {
  if (file.size > MAX_BYTES) throw new ReadError('This file is larger than 25 MB. Try a smaller one.');
  if (!file.size) throw new ReadError('This file is empty.');

  const head = new TextDecoder('latin1').decode(await file.slice(0, 1024).arrayBuffer());
  // This decoder is really windows-1252, where PNG's first byte is U+2030.
  const isPdf = head.includes('%PDF-');
  const isImage = /^(?:\xff\xd8\xff|\u2030PNG)/.test(head);
  if (!isPdf && !isImage) throw new ReadError('Only PDF, JPG and PNG files are supported.');

  const ocr = new Ocr(signal);
  try {
    return isPdf ? await readPdf(file, ocr, onProgress, signal) : await readImage(file, ocr, onProgress);
  } finally {
    await ocr.close();
  }
}

class Ocr {
  private worker?: Promise<OcrWorker>;
  private report: (fraction: number) => void = () => {};
  private readonly signal: AbortSignal;

  constructor(signal: AbortSignal) {
    this.signal = signal;
  }

  private start() {
    return (this.worker ??= import('tesseract.js').then(({ createWorker, OEM }) =>
      createWorker('eng', OEM.LSTM_ONLY, {
        workerPath: asset('tesseract/worker.min.js'),
        corePath: asset('tesseract'),
        langPath: asset('tesseract'),
        // The default would keep files in the browser's IndexedDB.
        cacheMethod: 'none',
        logger: (m) => {
          if (m.status === 'recognizing text') this.report(m.progress);
        },
      })));
  }

  async read(canvas: HTMLCanvasElement, report: (fraction: number) => void): Promise<Item[]> {
    const worker = await this.start();
    this.signal.throwIfAborted();
    this.report = report;
    const aborted = new Promise<never>((_, reject) =>
      this.signal.addEventListener('abort', () => reject(this.signal.reason), { once: true }));
    const { data } = await Promise.race([
      worker.recognize(canvas, { rotateAuto: true }, { blocks: true, text: false }),
      aborted,
    ]);

    const items: Item[] = [];
    for (const block of data.blocks ?? []) {
      for (const paragraph of block.paragraphs) {
        for (const line of paragraph.lines) {
          for (const word of line.words) {
            // Drop specks and ruled lines read as punctuation.
            if (!/[\p{L}\p{N}]/u.test(word.text) && word.confidence < 60) continue;
            items.push({
              text: word.text,
              conf: word.confidence,
              x0: word.bbox.x0,
              x1: word.bbox.x1,
              // The line's height is steadier than each word's.
              y0: line.bbox.y0,
              y1: line.bbox.y1,
            });
          }
        }
      }
    }
    return items;
  }

  async close() {
    const worker = await this.worker?.catch(() => undefined);
    await worker?.terminate();
  }
}

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

/** Free the pixels now instead of waiting for garbage collection. */
function release(canvas: HTMLCanvasElement) {
  canvas.width = canvas.height = 0;
}

async function readImage(file: File, ocr: Ocr, onProgress: Progress): Promise<Row[]> {
  onProgress('Reading image', 0);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new ReadError('This image couldn’t be opened. It may be damaged.');
  }
  // Small text reads better enlarged; huge photos only slow things down.
  const scale = Math.min(2, OCR_LONG_SIDE / Math.max(bitmap.width, bitmap.height));
  const { canvas, context } = makeCanvas(bitmap.width * scale, bitmap.height * scale);
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  try {
    return layout(await ocr.read(canvas, (f) => onProgress('Reading image', f)));
  } finally {
    release(canvas);
  }
}

async function readPdf(file: File, ocr: Ocr, onProgress: Progress, signal: AbortSignal): Promise<Row[]> {
  onProgress('Opening PDF', 0);
  const pdfjs = await import('pdfjs-dist');

  // Started from a blob so the worker inherits this page's security policy.
  const source = URL.createObjectURL(
    new Blob([`import ${JSON.stringify(asset('pdf/pdf.worker.min.js'))};`], { type: 'text/javascript' }));
  const port = new Worker(source, { type: 'module' });
  const worker = pdfjs.PDFWorker.create({ port });
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    worker,
    cMapUrl: asset('pdf/cmaps/'),
    standardFontDataUrl: asset('pdf/standard_fonts/'),
    wasmUrl: asset('pdf/wasm/'),
  });

  try {
    let pdf: PDFDocumentProxy;
    try {
      pdf = await task.promise;
    } catch (error) {
      if ((error as Error).name === 'PasswordException') {
        throw new ReadError('This PDF is password-protected. Remove the password and try again.');
      }
      if ((error as Error).name === 'InvalidPDFException') {
        throw new ReadError('This PDF couldn’t be opened. It may be damaged.');
      }
      throw error;
    }
    if (pdf.numPages > MAX_PAGES) {
      throw new ReadError(`This PDF has ${pdf.numPages} pages. The limit is ${MAX_PAGES}.`);
    }

    const rows: Row[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      signal.throwIfAborted();
      const message = pdf.numPages > 1 ? `Reading page ${n} of ${pdf.numPages}` : 'Reading page';
      const report = (f: number) => onProgress(message, (n - 1 + f) / pdf.numPages);
      report(0);
      const page = await pdf.getPage(n);
      let items = await textItems(page, pdfjs.Util.transform);
      const length = items.reduce((sum, i) => sum + i.text.trim().length, 0);
      if (length < SPARSE_TEXT && (await hasImage(page, pdfjs.OPS))) {
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: OCR_LONG_SIDE / Math.max(base.width, base.height) });
        const { canvas } = makeCanvas(viewport.width, viewport.height);
        try {
          await page.render({ canvas, viewport }).promise;
          items = await ocr.read(canvas, report);
        } finally {
          release(canvas);
        }
      }
      rows.push(...layout(items, n));
      page.cleanup();
    }
    return rows;
  } finally {
    await task.destroy();
    worker.destroy();
    port.terminate();
    URL.revokeObjectURL(source);
  }
}

async function textItems(page: PDFPageProxy, transform: (a: number[], b: number[]) => number[]): Promise<Item[]> {
  const viewport = page.getViewport({ scale: 1 });
  const items: Item[] = [];
  for (const item of (await page.getTextContent()).items) {
    if (!('str' in item) || !item.str.trim()) continue;
    const [, slant, c, d, x, y] = transform(viewport.transform, item.transform) as [number, number, number, number, number, number];
    const height = Math.hypot(c, d);
    if (Math.abs(slant) > height * 0.1) continue; // sideways text and watermarks
    items.push({ text: item.str, conf: 100, x0: x, x1: x + item.width, y0: y - height * 0.8, y1: y + height * 0.2 });
  }
  // What people typed into a fillable form is stored apart from the page text.
  for (const field of await page.getAnnotations()) {
    const value = Array.isArray(field.fieldValue) ? field.fieldValue.join(', ') : field.fieldValue;
    if (!['Tx', 'Ch'].includes(field.fieldType) || typeof value !== 'string' || !value.trim() || field.password) continue;
    const [ax, ay] = viewport.convertToViewportPoint(field.rect[0], field.rect[1]) as [number, number];
    const [bx, by] = viewport.convertToViewportPoint(field.rect[2], field.rect[3]) as [number, number];
    const top = Math.min(ay, by);
    const lines = value.split(/\r\n?|\n/);
    const height = Math.min(12, Math.abs(ay - by) / lines.length);
    const start = lines.length > 1 ? top : (ay + by) / 2 - height / 2;
    lines.forEach((text, i) => {
      const y0 = start + i * height * 1.2;
      items.push({ text, conf: 100, x0: Math.min(ax, bx), x1: Math.max(ax, bx), y0, y1: y0 + height });
    });
  }
  return items;
}

async function hasImage(page: PDFPageProxy, ops: Record<string, number>): Promise<boolean> {
  const images = new Set([ops.paintImageXObject, ops.paintInlineImageXObject, ops.paintImageMaskXObject]);
  return (await page.getOperatorList()).fnArray.some((fn) => images.has(fn));
}
