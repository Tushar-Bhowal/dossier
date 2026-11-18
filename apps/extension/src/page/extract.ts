import { academicLevelFor, fieldContextText, fixedTopic, unsafeField } from '@roleground/core/autofill';
import type { FieldType } from '@roleground/core/autofill';
import type { FrameScan, ScannedField } from '../types';

export interface LiveField { field: ScannedField; elements: HTMLElement[]; options: (HTMLOptionElement | HTMLInputElement)[]; container: Element; formRoot: Element; signature: string; initial: string; lastWritten?: string }
export interface PageSession { token: string; nonce: string; href: string; identityStamp: string; fields: Map<string, LiveField> }
export let session: PageSession | null = null;

function text(element: Element | null): string {
  if (!element) return '';
  if (element.matches('input,textarea,select,[contenteditable],[role="combobox"],[aria-haspopup="listbox"],[role="listbox"],[role="textbox"],[role="checkbox"],[role="radio"],[role="switch"],[role="slider"],[role="spinbutton"]')) return '';
  const clone = element.cloneNode(true) as Element;
  clone.querySelectorAll('input,textarea,select,script,style,[contenteditable],[role="combobox"],[aria-haspopup="listbox"],[role="listbox"],[role="textbox"],[role="checkbox"],[role="radio"],[role="switch"],[role="slider"],[role="spinbutton"]').forEach((child) => child.remove());
  return (clone.textContent ?? '').replace(/\s+/g, ' ').trim();
}

export function displayed(element: HTMLElement): boolean {
  if (element.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
  const style = getComputedStyle(element);
  const box = element.getBoundingClientRect();
  if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || Number(style.opacity) === 0 || box.width < 4 || box.height < 4 || box.right <= 0 || style.clipPath === 'inset(50%)') return false;
  for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) if (Number(getComputedStyle(ancestor).opacity) === 0) return false;
  return true;
}

function byId(element: Element, id: string): Element | null {
  const root = element.getRootNode();
  return (root instanceof Document || root instanceof ShadowRoot) ? root.getElementById(id) : null;
}

export function labelFor(element: HTMLElement): string {
  const control = element as HTMLInputElement;
  const labels = control.labels ? [...control.labels].map(text).filter(Boolean).join(' ') : '';
  const labelled = (element.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => text(byId(element, id))).filter(Boolean).join(' ');
  const name = element.getAttribute('name')?.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' ');
  return (labels || text(element.closest('label')) || labelled || element.getAttribute('aria-label') || element.getAttribute('placeholder') || text(element.previousElementSibling) || name || element.id || 'Unlabelled field').slice(0, 300).trim();
}

function groupElement(element: HTMLElement): Element {
  return element.closest('fieldset,section,article,[role="group"]') ?? (element as HTMLInputElement).form ?? element.parentElement ?? document.body;
}

function groupLabel(element: Element): string {
  return (text(element.querySelector(':scope > legend,:scope > h1,:scope > h2,:scope > h3,:scope > h4')) || element.getAttribute('aria-label') || '').slice(0, 120);
}

function helpFor(element: HTMLElement): string {
  return (element.getAttribute('aria-describedby') ?? '').split(/\s+/).map((id) => text(byId(element, id))).join(' ').slice(0, 500);
}

export function valueOf(live: LiveField): string {
  const element = live.elements[0];
  if (!element) return '';
  if (live.field.type === 'radio' || live.field.type === 'checkbox') return live.elements.filter((el) => (el as HTMLInputElement).checked).map(labelFor).join(', ');
  if (element instanceof HTMLSelectElement) return [...element.selectedOptions].map((option) => option.textContent?.trim() ?? '').filter(Boolean).filter((label) => live.field.options?.includes(label)).join(', ');
  if (element instanceof HTMLInputElement && element.type === 'file') return [...(element.files ?? [])].map((file) => file.name).join(', ');
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) return element.value;
  const nestedInput = element.querySelector<HTMLInputElement>('input:not([type="hidden"])');
  if (live.field.type === 'combobox' && nestedInput) return nestedInput.value;
  return element.getAttribute('aria-valuetext') ?? (element.textContent ?? '').replace(/\s+/g, ' ').trim();
}

export function optionsFor(element: HTMLElement): HTMLElement[] {
  const ids = `${element.getAttribute('aria-controls') ?? ''} ${element.getAttribute('aria-owns') ?? ''}`.trim().split(/\s+/).filter(Boolean);
  const controlled = ids.map((id) => byId(element, id)).filter((item): item is Element => !!item);
  let roots = controlled;
  if (!roots.length) {
    const root = element.getRootNode() as Document | ShadowRoot;
    const lists = [...root.querySelectorAll<HTMLElement>('[role="listbox"]')].filter(displayed);
    if (lists.length === 1) roots = lists;
  }
  return roots.flatMap((root) => [...root.querySelectorAll<HTMLElement>('[role="option"]')]).filter((option) => displayed(option) && option.getAttribute('aria-disabled') !== 'true');
}

export async function openOptions(element: HTMLElement): Promise<HTMLElement[]> {
  if (element.getAttribute('aria-expanded') !== 'true') element.click();
  await new Promise<void>((resolve) => setTimeout(resolve, 180));
  return optionsFor(element);
}

export function closeOptions(element: HTMLElement): void {
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
  element.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', code: 'Escape', bubbles: true }));
}

export function signature(live: LiveField): string {
  const first = live.elements[0];
  if (!first) return '';
  const labels = live.field.type === 'radio' || live.field.type === 'checkbox' ? live.elements.map(labelFor) : first instanceof HTMLSelectElement ? [...first.options].filter((option) => !option.disabled && option.value !== '').map((option) => option.textContent?.trim() ?? '') : live.field.options;
  const controls = live.elements.map((element) => [element.tagName, element.getAttribute('type'), element.getAttribute('name'), ['radio', 'checkbox'].includes(live.field.type) ? (element as HTMLInputElement).value : undefined]);
  const nativeOptions = first instanceof HTMLSelectElement ? [...first.options].map((option) => [option.value, option.textContent?.trim(), option.disabled, option.parentElement instanceof HTMLOptGroupElement && option.parentElement.disabled]) : undefined;
  return JSON.stringify([live.field.type, labelFor(first), first.getAttribute('type'), first.getAttribute('name'), first.getAttribute('autocomplete'), first.getAttribute('maxlength'), first.getAttribute('aria-controls'), labels, controls, nativeOptions, groupLabel(live.container), live.elements.map(helpFor), live.formRoot.id]);
}

export function valid(live: LiveField): boolean {
  const first = live.elements[0];
  if (!first) return false;
  const section = groupLabel(live.container);
  const context = { label: ['radio', 'checkbox'].includes(live.field.type) && live.elements.length > 1 ? section || labelFor(first) : labelFor(first), section, helpText: helpFor(first) };
  return !!session && session.href === location.href && session.identityStamp === identityStamp() && !unsafeField(fieldContextText(context)) && fixedTopic(context) === fixedTopic(live.field) && live.elements.every((element) => element.isConnected && actualForm(element) === live.formRoot && groupElement(element) === live.container && displayed(element) && !(element as HTMLInputElement).disabled && (!(element as HTMLInputElement).readOnly || live.field.type === 'combobox')) && signature(live) === live.signature;
}

function allControls(root: Document | ShadowRoot): HTMLElement[] {
  const result: HTMLElement[] = [];
  for (const element of root.querySelectorAll<HTMLElement>('*')) {
    if (element.matches('input,textarea,select,[role="combobox"],[aria-haspopup="listbox"],[contenteditable="true"],[role="checkbox"],[role="radio"]')) result.push(element);
    if (element.shadowRoot) result.push(...allControls(element.shadowRoot));
  }
  return result;
}

function identityStamp(): string {
  return JSON.stringify([document.title.slice(0, 300), [...document.querySelectorAll<HTMLElement>('h1,h2,[role="heading"][aria-level="1"],[role="heading"][aria-level="2"],[itemprop="hiringOrganization"],[itemprop="legalName"],[data-testid="company-name"]')].filter(displayed).slice(0, 24).map((element) => text(element).slice(0, 300))]);
}

function actualForm(element: HTMLElement): Element {
  let current: Element | null = element;
  while (current) {
    const form = (current as HTMLInputElement).form ?? current.closest('form,[role="form"]');
    if (form) return form;
    const root = current.getRootNode(); current = root instanceof ShadowRoot ? root.host : null;
  }
  return document.body;
}

function formIdentity(fields: ScannedField[], state: PageSession): Pick<FrameScan, 'title' | 'companyHints' | 'forms'> {
  const values = fields.map((field) => field.value.trim()).filter((value) => value.length >= 2).sort((a, b) => b.length - a.length);
  const withoutValues = (value: string) => {
    let result = value.replace(/https?:\/\/\S+/gi, '').replace(/\s+/g, ' ').trim();
    for (const current of values) result = result.replace(new RegExp(current.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '');
    return result.replace(/\s+/g, ' ').trim().slice(0, 200);
  };
  const title = withoutValues(document.title) || 'Application form';
  const headings = [...document.querySelectorAll<HTMLElement>('h1,h2,[role="heading"][aria-level="1"],[role="heading"][aria-level="2"]')].filter(displayed).slice(0, 12).map((heading) => withoutValues(text(heading)));
  const explicit = [...document.querySelectorAll<HTMLElement>('[itemprop="hiringOrganization"],[itemprop="legalName"],[data-testid="company-name"]')].filter(displayed).slice(0, 8).map((element) => withoutValues(text(element)));
  const inferred = [title, ...headings].flatMap((heading) => {
    const match = heading.match(/^(?:apply (?:to|at)|careers at|join (?:the team at )?|company\s*[:–-]|organi[sz]ation\s*[:–-])\s*(.{2,120})$/i) ?? heading.match(/^(.{2,120}?)\s+(?:careers|job application|employment application)$/i);
    return match?.[1] ? [match[1]] : [];
  });
  const companyHints = [...new Set([...explicit, ...inferred].map((value) => value.trim().replace(/[|–-]\s*(?:apply|application|careers).*$/i, '').trim()).filter((value) => value.length >= 2 && value.length <= 120 && !/^(?:google forms?|microsoft forms?|forms?|workday|greenhouse|lever|job application|application|careers|apply|our team|us)$/i.test(value)))].slice(0, 6);
  const roots = new Map<Element, ScannedField[]>();
  for (const field of fields) { const root = actualForm(state.fields.get(field.id)!.elements[0]!); const existing = roots.get(root) ?? []; existing.push(field); roots.set(root, existing); }
  const forms = [...roots].map(([root, members], index) => {
    const heading = [...root.querySelectorAll<HTMLElement>('h1,h2,[role="heading"],legend')].filter(displayed).find((element) => !element.closest('fieldset') && actualForm(element) === root);
    const formTitle = heading ? withoutValues(text(heading)) || title : title;
    const rawIdentity = [root.id, heading ? text(heading) : '', document.title].join(' ').toLocaleLowerCase('en');
    const redactedIdentity = values.some((value) => rawIdentity.includes(value.toLocaleLowerCase('en')));
    const identity = JSON.stringify([withoutValues(root.id).slice(0, 120), formTitle, title, companyHints, members.map((field) => [withoutValues(field.label), withoutValues(field.section ?? ''), field.type, field.options, field.academicLevel])]);
    const id = `f${index + 1}`;
    members.forEach((field) => { field.formId = id; field.formTitle = formTitle; });
    return { id, title: formTitle, identity, ambiguous: redactedIdentity || !!(location.search || location.hash) };
  });
  for (const form of forms) {
    if (forms.filter((other) => other.identity === form.identity).length > 1) form.ambiguous = true;
    fields.filter((field) => field.formId === form.id).forEach((field) => { field.formAmbiguous = form.ambiguous; });
  }
  return { title, companyHints, forms };
}

export async function scan(token: string, frameId: number): Promise<FrameScan> {
  const nonce = crypto.randomUUID();
  const state: PageSession = { token, nonce, href: location.href, identityStamp: '', fields: new Map() };
  session = state;
  const controls = allControls(document).filter(displayed);
  const used = new Set<HTMLElement>();
  const groups = new Map<Element, string>();
  const fields: ScannedField[] = [];
  const unsupported: string[] = [];
  for (const element of controls) {
    if (used.has(element)) continue;
    if (element.parentElement?.closest('[role="combobox"],[aria-haspopup="listbox"]')) continue;
    if (element instanceof HTMLButtonElement && element.type === 'submit') { unsupported.push('A dropdown implemented as a submit button needs manual input.'); continue; }
    if ((element as HTMLInputElement).disabled || ((element as HTMLInputElement).readOnly && !element.matches('[role="combobox"],[aria-haspopup="listbox"]'))) continue;
    const rawType = (element.getAttribute('type') ?? 'text').toLowerCase();
    const label = labelFor(element);
    if (element instanceof HTMLInputElement && ['hidden', 'button', 'submit', 'reset', 'image'].includes(rawType)) continue;
    if (rawType === 'password' || /one-time-code|cc-/i.test(element.getAttribute('autocomplete') ?? '') || unsafeField(`${label} ${element.getAttribute('name') ?? ''}`)) { unsupported.push('A security, payment or credential field was left for you.'); continue; }
    if (element.isContentEditable || element.matches('[role="checkbox"],[role="radio"]') && !(element instanceof HTMLInputElement)) { unsupported.push(`${label}: this custom control needs manual input.`); continue; }
    const group = groupElement(element);
    if (!groups.has(group)) groups.set(group, `g${groups.size + 1}`);
    const section = groupLabel(group);
    if (unsafeField(fieldContextText({ label, section, helpText: helpFor(element) }))) { unsupported.push('A security, payment or credential field was left for you.'); continue; }
    let type: FieldType;
    let elements: HTMLElement[] = [element];
    let optionNodes: LiveField['options'] = [];
    let options: string[] | undefined;
    if (element instanceof HTMLSelectElement) {
      type = 'select';
      optionNodes = [...element.options].filter((option) => !option.disabled && !(option.parentElement instanceof HTMLOptGroupElement && option.parentElement.disabled) && option.value !== '');
      options = optionNodes.map((option) => option.textContent?.trim() ?? '');
    } else if (element instanceof HTMLTextAreaElement) type = 'textarea';
    else if (element.matches('[role="combobox"],[aria-haspopup="listbox"]')) {
      type = 'combobox';
      try { options = (await openOptions(element)).map((option) => text(option)); }
      finally { closeOptions(element); }
      if (!options.length) { unsupported.push(`${label}: the dropdown options could not be read safely.`); continue; }
    } else if (element instanceof HTMLInputElement && ['radio', 'checkbox'].includes(rawType)) {
      type = rawType as 'radio' | 'checkbox';
      const name = element.name;
      elements = controls.filter((other) => other instanceof HTMLInputElement && !other.disabled && !other.readOnly && other.type === rawType && (name ? other.name === name && other.form === element.form && groupElement(other) === group : other === element));
      optionNodes = elements as HTMLInputElement[];
      options = elements.map(labelFor);
    } else if (element instanceof HTMLInputElement && ['email', 'tel', 'url', 'number', 'date', 'file', 'text', 'search'].includes(rawType)) type = rawType === 'search' ? 'text' : rawType as FieldType;
    else { unsupported.push(`${label}: this field type needs manual input.`); continue; }
    if (options && (options.length > 200 || options.some((option) => !option.trim() || option.length > 200) || new Set(options.map((option) => option.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim())).size !== options.length)) { unsupported.push(`${label}: dropdown options are too long, numerous or ambiguous.`); continue; }
    const field: ScannedField = {
      id: `${token}:${frameId}:${fields.length + 1}`, type,
      label: (type === 'radio' || type === 'checkbox') && elements.length > 1 ? section || label : label,
      section: section || undefined, group: `${frameId}:${groups.get(group)}`, groupLabel: section || 'Form details',
      frameId, host: location.hostname, value: '', required: elements.some((item) => (item as HTMLInputElement).required || item.getAttribute('aria-required') === 'true'),
      formKey: '', formTitle: '', formId: '', formAmbiguous: false,
      ...(options ? { options } : {}), helpText: helpFor(element) || undefined,
      autocomplete: element.getAttribute('autocomplete') ?? undefined,
      multiple: type === 'checkbox' && elements.length > 1 || element instanceof HTMLSelectElement && element.multiple,
      ...((element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) && element.maxLength > 0 ? { maxLength: element.maxLength } : {}),
    };
    field.academicLevel = academicLevelFor(field);
    if (field.id.length > 40) { unsupported.push(`${label}: this frame identifier cannot be represented safely.`); continue; }
    const live: LiveField = { field, elements, options: optionNodes, container: group, formRoot: actualForm(element), signature: '', initial: '' };
    live.signature = signature(live);
    live.initial = valueOf(live);
    field.value = live.initial;
    state.fields.set(field.id, live);
    elements.forEach((item) => used.add(item));
    fields.push(field);
  }
  const frameOrigins = [...document.querySelectorAll<HTMLIFrameElement>('iframe[src]')].flatMap((frame) => { try { const url = new URL(frame.src, location.href); return /^https?:$/.test(url.protocol) && url.origin !== location.origin ? [url.origin] : []; } catch { return []; } });
  const identity = formIdentity(fields, state);
  if (identity.forms.some((form) => form.ambiguous)) unsupported.push('Some forms lack a distinct identity. Confirm the company before saving or reusing company/form answers there.');
  state.identityStamp = identityStamp();
  return { nonce, href: location.href, host: location.hostname, ...identity, fields, frameOrigins: [...new Set(frameOrigins)], context: '', unsupported: [...new Set(unsupported)] };
}
