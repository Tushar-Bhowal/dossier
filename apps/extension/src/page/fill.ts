import { closeOptions, openOptions, session, valid, valueOf, type LiveField } from './extract';
import { validResume } from '../storage';
import type { FillOutcome, PageWrite } from '../types';

function setValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  element.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
}

async function settle(): Promise<void> { await new Promise<void>((resolve) => setTimeout(resolve, 220)); }

function expected(live: LiveField, write: PageWrite): string {
  if (write.file) return write.file.name;
  return write.indexes ? write.indexes.map((index) => live.field.options?.[index] ?? '').join(', ') : write.text ?? '';
}

export async function fill(writes: PageWrite[]): Promise<FillOutcome[]> {
  const outcomes: FillOutcome[] = [];
  for (const write of writes) {
    const live = session?.fields.get(write.id);
    if (!live || !valid(live)) { outcomes.push({ id: write.id, status: 'missing', value: '', message: 'The field changed. Scan this page again.' }); continue; }
    const before = valueOf(live);
    if (!write.replace && (before.trim() || before !== live.initial && before !== live.lastWritten)) { outcomes.push({ id: write.id, status: 'unchanged', value: before, message: 'Existing or changed value preserved.' }); continue; }
    try {
      const element = live.elements[0]!;
      const indexes = write.indexes;
      if (indexes && (!indexes.length || indexes.some((index) => !Number.isInteger(index) || index < 0 || index >= (live.field.options?.length ?? 0)) || !live.field.multiple && indexes.length !== 1)) throw new Error('Choose an available option.');
      if (live.field.type === 'file') {
        if (!(element instanceof HTMLInputElement) || !write.file || !validResume(write.file)) throw new Error('Choose a PDF under 5 MB.');
        const accept = element.accept.toLowerCase();
        if (accept && !accept.split(',').some((item) => ['.pdf', 'application/pdf', 'application/*', '*/*'].includes(item.trim()))) throw new Error('This field does not accept a PDF.');
        const bytes = Uint8Array.from(atob(write.file.base64), (character) => character.charCodeAt(0));
        const transfer = new DataTransfer();
        transfer.items.add(new File([bytes], write.file.name, { type: 'application/pdf' }));
        element.files = transfer.files;
        element.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        element.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      } else if (element instanceof HTMLSelectElement && indexes) {
        for (const option of [...element.options]) option.selected = false;
        indexes.forEach((index) => { (live.options[index] as HTMLOptionElement).selected = true; });
        element.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        element.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      } else if (['radio', 'checkbox'].includes(live.field.type) && indexes) {
        live.elements.forEach((item, index) => { const input = item as HTMLInputElement; if (input.checked !== indexes.includes(index)) { if (input.type === 'checkbox' || indexes.includes(index)) input.click(); } });
      } else if (live.field.type === 'combobox' && indexes) {
        const options = await openOptions(element);
        const labels = options.map((option) => (option.textContent ?? '').replace(/\s+/g, ' ').trim());
        if (JSON.stringify(labels) !== JSON.stringify(live.field.options)) { closeOptions(element); throw new Error('Dropdown options changed. Scan again.'); }
        for (const index of indexes) options[index]!.click();
        closeOptions(element);
      } else if ((element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) && typeof write.text === 'string' && !indexes) {
        if (write.text.length > Math.min(live.field.maxLength ?? 4000, 4000)) throw new Error('This answer is longer than the field allows.');
        setValue(element, write.text);
      } else throw new Error('This control needs manual input.');
      await settle();
      if (!valid(live)) { outcomes.push({ id: write.id, status: 'missing', value: '', message: 'The page replaced this field. Scan again.' }); continue; }
      const actual = valueOf(live);
      const matches = actual.trim() === expected(live, write).trim();
      if (matches) live.lastWritten = actual;
      outcomes.push({ id: write.id, status: matches ? 'filled' : 'rejected', value: actual, ...(matches ? {} : { message: 'The page did not retain this value. Complete it manually.' }) });
    } catch (error) { outcomes.push({ id: write.id, status: 'rejected', value: valueOf(live), message: error instanceof Error ? error.message : 'This control needs manual input.' }); }
  }
  return outcomes;
}

export function read(): FillOutcome[] {
  return [...(session?.fields.values() ?? [])].map((live) => ({ id: live.field.id, status: valid(live) ? 'unchanged' : 'missing', value: valid(live) ? valueOf(live) : '' }));
}

export function focus(id: string): void {
  const live = session?.fields.get(id);
  if (!live || !valid(live)) throw new Error('Scan the page again before opening this field.');
  const element = live.elements[0]!;
  element.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  element.focus({ preventScroll: true });
}
