'use client';

import {
  RESUME_IMPORT_MAX_BLOCKS,
  RESUME_IMPORT_MAX_CHARS,
  RESUME_IMPORT_MAX_PAGES,
  type ResumeSourceBlock,
} from '@roleground/core/profile';
import type JSZip from 'jszip';
import { loadPdfJs } from '@/lib/resume/pdfText';

export interface ReadResumeResult {
  blocks: ResumeSourceBlock[];
  warnings: string[];
}
export interface ReadResumeOptions {
  signal?: AbortSignal;
  onProgress?: (event: { phase: 'reading' | 'ocr'; message: string }) => void;
}

type PdfPage = import('pdfjs-dist').PDFPageProxy;
type OcrWorker = import('tesseract.js').Worker;
type StreamingZipEntry = JSZip.JSZipObject & {
  internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array>;
};
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_XML_BYTES = 4 * 1024 * 1024;
const MAX_DOCUMENT_XML_BYTES = 12 * 1024 * 1024;
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
let ocrStartupUnavailable = false;

class ResumeCapacityError extends Error {}

function cancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Resume reading cancelled.', 'AbortError');
}

function waitFor<T>(promise: Promise<T>, signal: AbortSignal | undefined, milliseconds: number, message: string, stop: () => void = () => {}): Promise<T> {
  return new Promise((resolve, reject) => {
    let finished = false;
    const finish = (action: () => void) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      action();
    };
    const abort = () => finish(() => {
      stop();
      reject(new DOMException('Resume reading cancelled.', 'AbortError'));
    });
    const timer = setTimeout(() => finish(() => { stop(); reject(new Error(message)); }), milliseconds);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    promise.then((value) => finish(() => resolve(value)), (error: unknown) => finish(() => reject(error)));
  });
}

function addText(result: ReadResumeResult, text: string, page: number | null, method: 'text' | 'ocr'): void {
  const pieces: string[] = [];
  for (const original of text.split(/\r?\n/)) {
    let remaining = original.replace(/[\t ]+/g, ' ').trim();
    while (remaining) {
      let end = Math.min(remaining.length, 1500);
      if (end < remaining.length) {
        const space = remaining.lastIndexOf(' ', end);
        if (space > 750) end = space;
      }
      const value = remaining.slice(0, end).trim();
      pieces.push(value);
      remaining = remaining.slice(end).trim();
    }
  }
  if (result.blocks.length + pieces.length > RESUME_IMPORT_MAX_BLOCKS)
    throw new ResumeCapacityError(`This resume exceeds ${RESUME_IMPORT_MAX_BLOCKS} text blocks. Use a shorter document.`);
  const length = [...result.blocks.map((block) => block.text), ...pieces].reduce((sum, value) => sum + value.length, 0);
  if (length > RESUME_IMPORT_MAX_CHARS)
    throw new ResumeCapacityError(`This resume exceeds ${RESUME_IMPORT_MAX_CHARS.toLocaleString()} readable characters. Use a shorter document.`);
  for (const value of pieces) result.blocks.push({ id: `B${result.blocks.length + 1}`, page, text: value, method });
}

interface PdfWord { text: string; x: number; y: number; width: number; height: number }
function pdfLines(words: PdfWord[], width: number): { text: string; columns: boolean } {
  const rows: PdfWord[][] = [];
  for (const word of [...words].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.at(-1);
    if (!row || Math.abs(row[0]!.y - word.y) > Math.max(2, word.height * 0.25)) rows.push([word]);
    else row.push(word);
  }
  let splitRows = 0;
  const lines = rows.map((row) => {
    let line = '';
    let previous: PdfWord | undefined;
    for (const word of row.sort((a, b) => a.x - b.x)) {
      const gap = previous ? word.x - previous.x - previous.width : 0;
      if (previous && gap > width * 0.18) { line += '\n'; splitRows++; }
      else if (previous && gap > Math.max(1, word.height * 0.12) && !line.endsWith(' ') && !word.text.startsWith(' ')) line += ' ';
      line += word.text;
      previous = word;
    }
    return line;
  });
  return { text: lines.join('\n'), columns: splitRows >= 2 };
}

function poorText(text: string): boolean {
  const readable = text.replace(/\s/g, '');
  const broken = (text.match(/[\uFFFD\u0000-\u0008\u000B\u000C\u000E-\u001F]/g) ?? []).length;
  return readable.length < 80 || broken > Math.max(2, readable.length * 0.02);
}

async function readPdf(buffer: ArrayBuffer, result: ReadResumeResult, options: ReadResumeOptions): Promise<void> {
  const pdfjs = await loadPdfJs();
  cancelled(options.signal);
  const task = pdfjs.getDocument({ data: new Uint8Array(buffer) });
  let worker: OcrWorker | undefined;
  const terminate = () => { if (worker) { void worker.terminate(); worker = undefined; } };
  const abort = () => { terminate(); void task.destroy(); };
  options.signal?.addEventListener('abort', abort, { once: true });
  try {
    const document = await waitFor(task.promise, options.signal, 30_000, 'The PDF could not be opened within 30 seconds.', abort);
    if (document.numPages > RESUME_IMPORT_MAX_PAGES)
      throw new Error(`Use a resume with no more than ${RESUME_IMPORT_MAX_PAGES} pages.`);
    for (let number = 1; number <= document.numPages; number++) {
      cancelled(options.signal);
      options.onProgress?.({ phase: 'reading', message: `Reading page ${number} of ${document.numPages}…` });
      let page: PdfPage | undefined;
      try {
        page = await waitFor(document.getPage(number), options.signal, 30_000, `Page ${number} could not be opened in time.`, abort);
        const content = await waitFor(page.getTextContent(), options.signal, 30_000, `Page ${number} could not be read in time.`, abort);
        const viewport = page.getViewport({ scale: 1 });
        const words: PdfWord[] = content.items.flatMap((item) => 'str' in item && item.str.trim() ? [{ text: item.str, x: item.transform[4]!, y: item.transform[5]!, width: item.width, height: item.height }] : []);
        const native = pdfLines(words, viewport.width);
        if (native.columns) result.warnings.push(`Page ${number} appears to have columns or widely separated text. Check the reading order and which details belong to each record.`);
        const operators = await waitFor(page.getOperatorList(), options.signal, 30_000, `Page ${number} could not be inspected in time.`, abort);
        const hasImages = operators.fnArray.some((operator) => [pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintImageXObjectRepeat].includes(operator));
        if (!poorText(native.text)) {
          addText(result, native.text, number, 'text');
          if (hasImages) result.warnings.push(`Page ${number} contains images. Text inside those images is not included in the readable text layer; check for information missing from the source review.`);
          continue;
        }
        options.onProgress?.({ phase: 'ocr', message: `Recognizing English text on page ${number} of ${document.numPages}…` });
        try {
          if (!worker) {
            if (ocrStartupUnavailable) throw new Error('English OCR could not initialize earlier in this session. Check the local OCR assets and reload the app before trying again.');
            const { createWorker, PSM } = await import('tesseract.js');
            cancelled(options.signal);
            let stopped = false;
            let failStartup: (error: Error) => void = () => {};
            const startupFailure = new Promise<never>((_resolve, reject) => { failStartup = reject; });
            const starting = createWorker('eng', 1, {
              workerPath: '/vendor/ocr/worker.min.js',
              corePath: '/vendor/ocr/core',
              langPath: '/vendor/ocr/lang',
              workerBlobURL: false,
              cacheMethod: 'none',
              errorHandler: () => failStartup(new Error('The local English OCR engine could not initialize. Check the installed OCR assets.')),
            }).then(async (created) => {
              if (stopped || options.signal?.aborted) { await created.terminate(); throw new DOMException('Resume reading cancelled.', 'AbortError'); }
              return created;
            });
            try {
              worker = await waitFor(Promise.race([starting, startupFailure]), options.signal, 60_000, 'English text recognition could not start. Check that the local OCR assets are installed.', () => { stopped = true; ocrStartupUnavailable = true; });
            } catch (error) {
              stopped = true;
              ocrStartupUnavailable = true;
              throw error;
            }
            await waitFor(worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, preserve_interword_spaces: '1' }), options.signal, 30_000, 'The English OCR engine did not finish configuration.', terminate);
          }
          const ocr = await recognizePage(page, worker, number, options.signal, terminate);
          result.warnings.push(`Page ${number} used English OCR. Check names, dates, contact details and scores against the original; recognition is not a factual accuracy guarantee.`);
          if (ocr.confidence < 80) result.warnings.push(`Page ${number} has uncertain OCR text. Review it carefully before analysis; another scan may be needed.`);
          if (!ocr.text.trim()) {
            if (native.text.trim()) addText(result, native.text, number, 'text');
            result.warnings.push(`Page ${number} could not be fully read. OCR found no text; any available text layer was retained.`);
          } else {
            addText(result, ocr.text, number, 'ocr');
            if (native.text.trim() && poorText(ocr.text)) result.warnings.push(`Page ${number} still contains sparse text after OCR. Compare the source review with the original page.`);
          }
        } catch (error) {
          cancelled(options.signal);
          if (error instanceof ResumeCapacityError) throw error;
          terminate();
          if (native.text.trim()) addText(result, native.text, number, 'text');
          result.warnings.push(`Page ${number} could not be fully recognized. ${error instanceof Error ? error.message : 'Try a clearer English scan.'} Any available text layer was retained.`);
        }
      } catch (error) {
        cancelled(options.signal);
        if (error instanceof ResumeCapacityError) throw error;
        result.warnings.push(`Page ${number} could not be read and is missing from the extracted text. ${error instanceof Error ? error.message : 'Try a clearer document.'}`);
      } finally {
        page?.cleanup();
      }
    }
  } finally {
    options.signal?.removeEventListener('abort', abort);
    if (worker) await worker.terminate();
    await task.destroy();
  }
}

async function recognizePage(page: PdfPage, worker: OcrWorker, number: number, signal: AbortSignal | undefined, stop: () => void): Promise<{ text: string; confidence: number }> {
  const original = page.getViewport({ scale: 1 });
  const scale = Math.min(2.5, 2400 / Math.max(original.width, original.height), Math.sqrt(6_000_000 / (original.width * original.height)));
  if (!Number.isFinite(scale) || scale <= 0) throw new Error(`Page ${number} has invalid dimensions.`);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const render = page.render({ canvas, viewport });
  try {
    await waitFor(render.promise, signal, 30_000, `Page ${number} could not be rendered for OCR in time.`, () => render.cancel());
    const { data } = await waitFor(worker.recognize(canvas), signal, 90_000, `Text recognition on page ${number} took too long.`, stop);
    return { text: data.text, confidence: data.confidence };
  } finally {
    render.cancel();
    canvas.width = 0;
    canvas.height = 0;
  }
}

function xmlDocument(xml: string): Document {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('The Word document contains unsupported XML declarations.');
  const parsed = new DOMParser().parseFromString(xml, 'application/xml');
  if (parsed.getElementsByTagName('parsererror').length) throw new Error('Part of this Word document could not be read.');
  return parsed;
}

async function zipText(entry: JSZip.JSZipObject, signal?: AbortSignal): Promise<{ text: string; bytes: number }> {
  const stream = (entry as StreamingZipEntry).internalStream('uint8array');
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    let finished = false;
    const finish = (action: () => void) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      stream.pause();
      action();
    };
    const abort = () => finish(() => reject(new DOMException('Resume reading cancelled.', 'AbortError')));
    const timer = setTimeout(() => finish(() => reject(new Error('The Word document took too long to decompress.'))), 30_000);
    signal?.addEventListener('abort', abort, { once: true });
    stream.on('data', (chunk) => {
      if (finished) return;
      bytes += chunk.byteLength;
      if (bytes > MAX_XML_BYTES) { finish(() => reject(new Error('This Word document contains a text part too large to read safely.'))); return; }
      chunks.push(chunk);
    }).on('error', (error) => finish(() => reject(error))).on('end', () => finish(() => {
      const data = new Uint8Array(bytes);
      let offset = 0;
      for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.byteLength; }
      try {
        const encoding = data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : 'utf-8';
        resolve({ text: new TextDecoder(encoding, { fatal: true }).decode(data), bytes });
      } catch {
        reject(new Error('Part of this Word document has invalid text encoding.'));
      }
    }));
    if (signal?.aborted) abort();
    else stream.resume();
  });
}

function ownerParagraph(node: Node): Element | null {
  let owner = node.parentElement;
  while (owner && !(owner.namespaceURI === W && owner.localName === 'p')) owner = owner.parentElement;
  return owner;
}

function paragraphs(xml: Document, links: Map<string, string>): string[] {
  const lines: string[] = [];
  for (const paragraph of Array.from(xml.getElementsByTagNameNS(W, 'p'))) {
    let text = '';
    for (const node of Array.from(paragraph.getElementsByTagName('*'))) {
      if (ownerParagraph(node) !== paragraph) continue;
      if (node.namespaceURI === W) {
        if (node.localName === 't') text += node.textContent ?? '';
        else if (node.localName === 'tab') text += ' ';
        else if (node.localName === 'br' || node.localName === 'cr') text += '\n';
      }
    }
    const urls = Array.from(paragraph.getElementsByTagNameNS(W, 'hyperlink')).flatMap((link) => {
      if (ownerParagraph(link) !== paragraph) return [];
      const url = links.get(link.getAttributeNS(R, 'id') ?? '');
      return url && !text.includes(url) ? [url] : [];
    });
    if (text.trim() || urls.length) lines.push([text.trim(), ...new Set(urls)].filter(Boolean).join(' '));
  }
  return lines;
}

async function readDocx(buffer: ArrayBuffer, result: ReadResumeResult, options: ReadResumeOptions): Promise<void> {
  const { default: Zip } = await import('jszip');
  cancelled(options.signal);
  const zip = await waitFor(Zip.loadAsync(buffer), options.signal, 30_000, 'The Word document could not be opened in time.');
  if (Object.keys(zip.files).length > 2000) throw new Error('This Word document contains too many archive parts.');
  const body = zip.file('word/document.xml');
  if (!body) throw new Error('Choose a valid .docx Word document.');
  const parts = [
    ...zip.file(/^word\/header\d*\.xml$/).sort((a, b) => a.name.localeCompare(b.name)),
    body,
    ...zip.file(/^word\/footer\d*\.xml$/).sort((a, b) => a.name.localeCompare(b.name)),
    ...['word/footnotes.xml', 'word/endnotes.xml'].flatMap((name) => zip.file(name) ? [zip.file(name)!] : []),
  ];
  const repeated = new Set<string>();
  let totalBytes = 0;
  for (const part of parts) {
    cancelled(options.signal);
    options.onProgress?.({ phase: 'reading', message: 'Reading Word document text…' });
    const source = await zipText(part, options.signal);
    totalBytes += source.bytes;
    if (totalBytes > MAX_DOCUMENT_XML_BYTES) throw new Error('The Word document contains too much expanded text.');
    const xml = xmlDocument(source.text);
    const relsName = part.name.replace(/([^/]+)$/, '_rels/$1.rels');
    const rels = zip.file(relsName);
    const links = new Map<string, string>();
    if (rels) {
      const relationships = await zipText(rels, options.signal);
      totalBytes += relationships.bytes;
      if (totalBytes > MAX_DOCUMENT_XML_BYTES) throw new Error('The Word document contains too much expanded text.');
      for (const relation of Array.from(xmlDocument(relationships.text).getElementsByTagName('Relationship'))) {
        if (!relation.getAttribute('Type')?.endsWith('/hyperlink')) continue;
        const target = relation.getAttribute('Target') ?? '';
        try { const url = new URL(target); if (['http:', 'https:'].includes(url.protocol)) links.set(relation.getAttribute('Id') ?? '', url.href); } catch { /* A relative or invalid link is not a contact URL. */ }
      }
    }
    for (const line of paragraphs(xml, links)) {
      const isRepeatedPart = part !== body;
      if (isRepeatedPart && repeated.has(line)) continue;
      if (isRepeatedPart) repeated.add(line);
      addText(result, line, null, 'text');
    }
    if (xml.getElementsByTagNameNS(W, 'tbl').length) result.warnings.push('The Word document contains tables. Check that values are associated with the correct records in the source review.');
    if (xml.getElementsByTagNameNS(W, 'altChunk').length) result.warnings.push('The Word document contains embedded external content that was not read.');
    if (xml.getElementsByTagNameNS(W, 'delText').length) result.warnings.push('Deleted text from tracked changes was not imported. Check that the current revision is the one you intended.');
    if (xml.getElementsByTagNameNS(W, 'vanish').length) result.warnings.push('The Word document contains hidden text. Review the extracted source against the visible resume.');
  }
  if (zip.file(/^word\/media\//).length) result.warnings.push('The Word document contains images. Text inside embedded images is not read; use an English scanned PDF to recognize that text.');
  if (zip.file(/^word\/embeddings\//).length) result.warnings.push('Embedded files in the Word document were not read.');
  result.warnings.push('Word text is identified by source blocks; physical page numbers are unavailable.');
}

export async function readResume(file: File, options: ReadResumeOptions = {}): Promise<ReadResumeResult> {
  cancelled(options.signal);
  if (!file.size || file.size > MAX_FILE_BYTES) throw new Error('Choose a non-empty PDF or Word (.docx) file under 5 MB.');
  const extension = file.name.toLowerCase().split('.').at(-1);
  if (extension !== 'pdf' && extension !== 'docx') throw new Error('Choose a PDF or .docx file.');
  const buffer = await file.arrayBuffer();
  cancelled(options.signal);
  const signature = new TextDecoder('latin1').decode(buffer.slice(0, 1024));
  if (extension === 'pdf' && !signature.includes('%PDF-')) throw new Error('This file is not a readable PDF.');
  if (extension === 'docx' && (buffer.byteLength < 4 || new DataView(buffer).getUint16(0, true) !== 0x4b50)) throw new Error('This file is not a Word (.docx) archive.');
  const result: ReadResumeResult = { blocks: [], warnings: [] };
  if (extension === 'pdf') await readPdf(buffer, result, options);
  else await readDocx(buffer, result, options);
  cancelled(options.signal);
  result.warnings = [...new Set(result.warnings)];
  if (!result.blocks.length) throw new Error('No readable text was found. Use a clearer English scan or a PDF/Word file with selectable text.');
  return result;
}
