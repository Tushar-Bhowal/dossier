import { CareerProfile, sanitizeCareerText } from '@roleground/core/profile';
import { AutofillAiResponse, FormContext, SavedAnswer, SavedAnswerWrite, FieldDescriptor, answerSignature, fieldContextText, findSavedAnswer, fixedTopic, localMatch, optionIndexes, unsafeField, validateAiResult, type FieldResult, type ProfileKey } from '@roleground/core/autofill';
import { api, ApiFailure } from './api';
import { settings, saveConnection, saveResume, trustedStorage } from './storage';
import { EDUCATION_KEYS, JOB_KEYS, profileValues } from './profileValues';
import { apiOrigin, permissionPattern, type Candidate, type ExtensionState, type FillOutcome, type FrameScan, type PageWrite, type PrepareInput, type ScanSnapshot, type WorkerRequest, type WorkerResponse } from './types';

let profile: CareerProfile | null = null;
let answers: SavedAnswer[] = [];
let snapshot: ScanSnapshot | null = null;
let candidates: Candidate[] = [];
let aiProblem: string | null = null;
let boundTab: number | undefined;
let busy = false;
void trustedStorage();
void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
chrome.action.onClicked.addListener((tab) => { boundTab = tab.id; snapshot = null; candidates = []; void chrome.storage.session.set({ authorizedTab: tab.id }); });
chrome.tabs.onRemoved.addListener((id) => { if (boundTab === id) { boundTab = undefined; snapshot = null; candidates = []; } });

async function state(): Promise<ExtensionState> {
  const config = await settings();
  return { origin: config.origin, connected: !!config.token, profile, answers, scan: snapshot, candidates, aiProblem, ...(config.resume ? { resume: { name: config.resume.name, size: config.resume.size } } : {}) };
}

async function refresh(): Promise<void> {
  const [savedProfile, savedAnswers] = await Promise.all([api<unknown>('/autofill/profile'), api<unknown>('/autofill/saved-answers')]);
  profile = savedProfile === null ? null : CareerProfile.parse(savedProfile);
  answers = SavedAnswer.array().parse(savedAnswers);
  if (!profile) throw new Error('Create and save your career profile in Roleground first.');
}

async function page<T>(frameId: number, message: object): Promise<T> {
  if (!snapshot) throw new Error('Scan the active page first.');
  const frame = snapshot.frames.find((item) => item.frameId === frameId);
  if (!frame) throw new Error('This frame needs to be scanned again.');
  const response = await chrome.tabs.sendMessage(snapshot.tabId, { to: 'roleground-page', token: snapshot.token, nonce: frame.nonce, ...message }, frame.documentId ? { documentId: frame.documentId } : { frameId }) as WorkerResponse<T>;
  if (!response?.ok) throw new Error(response?.error ?? 'This page changed. Scan again.');
  return response.data as T;
}

async function current(token: string): Promise<ScanSnapshot> {
  if (!snapshot || snapshot.token !== token) throw new Error('This review expired. Scan the page again.');
  const tab = await chrome.tabs.get(snapshot.tabId);
  if (tab.url !== snapshot.url) { snapshot = null; candidates = []; throw new Error('The page changed. Scan it again.'); }
  return snapshot;
}

async function scanPage(): Promise<ExtensionState> {
  await refresh();
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!active?.id || !active.url || !/^https?:/.test(active.url)) throw new Error('Open a website, then click the Roleground toolbar icon on that tab.');
  if (boundTab === undefined) { const authorization = await chrome.storage.session.get('authorizedTab'); boundTab = typeof authorization.authorizedTab === 'number' ? authorization.authorizedTab : undefined; }
  if (boundTab !== active.id) throw new Error('Click the Roleground toolbar icon on the tab you want to fill.');
  boundTab = active.id;
  const tabId = active.id;
  let injected: chrome.scripting.InjectionResult[];
  let blockedFrames = false;
  const blockedOrigins = new Set<string>();
  if (await chrome.permissions.contains({ permissions: ['webNavigation'] })) {
    const frames = await chrome.webNavigation.getAllFrames({ tabId }) ?? [];
    const injectionResults = await Promise.allSettled(frames.map(async (frame) => {
      if (frame.frameId !== 0) {
        if (!/^https?:/.test(frame.url)) { blockedFrames = true; return []; }
        const origin = new URL(frame.url).origin;
        if (!await chrome.permissions.contains({ origins: [permissionPattern(origin)] })) { blockedFrames = true; blockedOrigins.add(origin); return []; }
      }
      return chrome.scripting.executeScript({ target: { tabId, frameIds: [frame.frameId] }, files: ['page.js'] });
    }));
    injected = injectionResults.flatMap((result) => result.status === 'fulfilled' ? result.value : []);
    if (injectionResults.some((result) => result.status === 'rejected')) blockedFrames = true;
  } else {
    try { injected = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['page.js'] }); }
    catch { injected = await chrome.scripting.executeScript({ target: { tabId }, files: ['page.js'] }); blockedFrames = true; }
  }
  const token = [...crypto.getRandomValues(new Uint8Array(8))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const results = await Promise.allSettled(injected.map(async (injection) => {
    const response = await chrome.tabs.sendMessage(tabId, { to: 'roleground-page', kind: 'scan', token, frameId: injection.frameId }, injection.documentId ? { documentId: injection.documentId } : { frameId: injection.frameId }) as WorkerResponse<FrameScan>;
    if (!response.ok || !response.data) throw new Error('A frame could not be scanned.');
    return { ...injection, data: response.data };
  }));
  const frames = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
  const top = frames.find((frame) => frame.frameId === 0);
  if (!top) throw new Error('This website blocks extension access. Open its application form in a regular tab and try again.');
  snapshot = { token, tabId, url: active.url, host: new URL(active.url).hostname, title: top.data.title, fields: frames.flatMap((frame) => frame.data.fields), context: top.data.context, unsupported: frames.flatMap((frame) => frame.data.unsupported), frameOrigins: [...new Set(frames.flatMap((frame) => frame.data.frameOrigins))].filter((origin) => !frames.some((frame) => { try { return new URL(frame.data.href).origin === origin; } catch { return false; } })), frames: frames.map((frame) => ({ frameId: frame.frameId, nonce: frame.data.nonce, href: frame.data.href, documentId: frame.documentId })) };
  if (blockedFrames || results.some((result) => result.status === 'rejected')) snapshot.unsupported.push('Some embedded documents were inaccessible. Grant their listed origins or complete those sections manually.');
  snapshot.frameOrigins = [...new Set([...snapshot.frameOrigins, ...blockedOrigins])];
  candidates = []; aiProblem = null;
  return state();
}

function blank(id: string, reason: 'no_facts' | 'fixed_topic' | 'unsupported' | 'ai_unavailable' = 'no_facts'): FieldResult { return { id, kind: 'blank', reason }; }
function resolved(id: string, key: ProfileKey, text: string, field: Candidate['field']): FieldResult {
  if (field.options) { const indexes = optionIndexes(text, field); return indexes ? { id, kind: 'option', indexes } : blank(id, 'unsupported'); }
  return text.length <= Math.min(field.maxLength ?? 4000, 4000) ? { id, kind: 'profile', key, text } : blank(id, 'unsupported');
}

async function prepare(input: PrepareInput): Promise<ExtensionState> {
  const scan = await current(input.scanToken);
  const context = FormContext.parse(input.context);
  if (typeof input.jobDescription !== 'string' || input.jobDescription.length > 20_000 || !input.records || typeof input.records !== 'object') throw new Error('Review the form context and record choices.');
  await refresh();
  const career = profile!;
  const config = await settings();
  const inferredKeys = new Map(candidates.flatMap((candidate) => candidate.profileKey ? [[candidate.field.id, candidate.profileKey] as const] : []));
  const recordFor = (field: Candidate['field'], key: ProfileKey): string | undefined => {
    const kind = JOB_KEYS.has(key) ? 'job' : EDUCATION_KEYS.has(key) ? 'education' : undefined;
    if (!kind) return undefined;
    const same = scan.fields.filter((other) => other.group === field.group && (localMatch(other) ?? candidates.find((candidate) => candidate.field.id === other.id)?.profileKey ?? inferredKeys.get(other.id)) === key);
    const id = input.overrides?.[field.id] || (same.length <= 1 ? input.records[`${field.group}:${kind}`] : undefined);
    return career.entries.some((entry) => entry.id === id && entry.kind === kind) ? id : undefined;
  };
  candidates = scan.fields.map((field): Candidate => {
    if (unsafeField(fieldContextText(field))) return { field, result: blank(field.id, 'unsupported') };
    const saved = findSavedAnswer(field, answers, field.host, context);
    if (saved && (!field.options || optionIndexes(saved.answer, field))) return { field, result: { id: field.id, kind: 'saved', savedAnswerId: saved.id, text: saved.answer } };
    const topic = fixedTopic(field);
    if (topic) return { field, result: { id: field.id, kind: 'blank', reason: 'fixed_topic', topic }, note: 'Enter your own answer. Save it with a scope to reuse it.' };
    if (field.type === 'file') return { field, result: config.resume && /resume|curriculum vitae|\bcv\b/i.test(field.label) ? { id: field.id, kind: 'file', fileName: config.resume.name } : blank(field.id, 'unsupported'), note: 'PDF files are attached only to fields identified as a resume or CV.' };
    const key = localMatch(field) ?? inferredKeys.get(field.id);
    if (key) {
      const record = recordFor(field, key);
      if ((JOB_KEYS.has(key) || EDUCATION_KEYS.has(key)) && !record) return { field, profileKey: key, result: blank(field.id), note: 'Choose the job or education record for this field.' };
      const value = profileValues(career, record)[key];
      return { field, profileKey: key, result: value ? resolved(field.id, key, value, field) : blank(field.id), note: value ? undefined : 'This detail is not saved in your profile.' };
    }
    return { field, result: blank(field.id) };
  });
  aiProblem = null;
  if (input.useAi) {
    const pending = candidates.filter(({ field, result }) => result.kind === 'blank' && result.reason === 'no_facts' && !localMatch(field) && !fixedTopic(field) && !unsafeField(fieldContextText(field)));
    const factIds = new Set(career.facts.map((fact) => fact.id));
    try {
      for (let start = 0; start < pending.length; start += 60) {
        const chunk = pending.slice(start, start + 60);
        const response = AutofillAiResponse.parse(await api('/autofill/answer', 'POST', { fields: chunk.map(({ field }) => FieldDescriptor.parse(field)), host: scan.host, context, jobDescription: sanitizeCareerText(input.jobDescription, career, answers.map((answer) => answer.answer)) }));
        for (const candidate of chunk) {
          const matches = response.results.filter((result) => result.id === candidate.field.id);
          if (matches.length !== 1) continue;
          const result = validateAiResult(matches[0]!, candidate.field);
          if ((result.kind === 'answer' || result.kind === 'option') && (!result.factIds?.length || result.factIds.some((id) => !factIds.has(id)))) { candidate.result = blank(candidate.field.id); continue; }
          if (result.kind === 'profile') {
            if (!JOB_KEYS.has(result.key) && !EDUCATION_KEYS.has(result.key) && !['skills', 'languages'].includes(result.key)) { candidate.note = 'Personal details require a clear field match or your own answer.'; continue; }
            candidate.profileKey = result.key;
            const record = recordFor(candidate.field, result.key);
            if ((JOB_KEYS.has(result.key) || EDUCATION_KEYS.has(result.key)) && !record) { candidate.note = 'Choose a saved record for this field.'; continue; }
            const value = profileValues(career, record)[result.key];
            candidate.result = value ? resolved(candidate.field.id, result.key, value, candidate.field) : blank(candidate.field.id);
          } else if (result.kind === 'answer') candidate.result = { ...result, factIds: result.factIds };
          else if (result.kind === 'option') { candidate.result = { id: result.id, kind: 'option', indexes: result.indexes }; candidate.factIds = result.factIds; }
          else candidate.result = result;
        }
      }
    } catch (error) {
      aiProblem = error instanceof Error ? error.message : 'AI drafting is unavailable. Saved profile fields still work.';
      pending.forEach((candidate) => { if (candidate.result.kind === 'blank') candidate.result = blank(candidate.field.id, 'ai_unavailable'); });
    }
  }
  for (const candidate of candidates) {
    const key = candidate.profileKey;
    if (!key || !JOB_KEYS.has(key) && !EDUCATION_KEYS.has(key)) continue;
    const repeated = candidates.filter((other) => other.field.group === candidate.field.group && other.profileKey === key).length > 1;
    if (repeated && !input.overrides?.[candidate.field.id]) { candidate.result = blank(candidate.field.id); candidate.note = 'Choose a saved record explicitly for this repeated field, then refresh review.'; }
  }
  return state();
}

async function handle(message: WorkerRequest): Promise<unknown> {
  if (message.kind === 'state') { const config = await settings(); if (config.token && !profile) { try { await refresh(); } catch (error) { aiProblem = error instanceof Error ? error.message : 'Reconnect to Roleground.'; } } return state(); }
  if (message.kind === 'connect') {
    const origin = apiOrigin(message.origin); const token = message.token.trim();
    if (!token || token.length > 512 || /\s/.test(token)) throw new Error('Paste the connection token from Roleground settings.');
    if (!await chrome.permissions.contains({ origins: [permissionPattern(origin)] })) throw new Error('Allow access to your Roleground server before connecting.');
    const saved = await api<unknown>('/autofill/profile', 'GET', undefined, { origin, token });
    profile = saved === null ? null : CareerProfile.parse(saved);
    await saveConnection(origin, token); answers = []; snapshot = null; candidates = []; aiProblem = null;
    await refresh(); return state();
  }
  if (message.kind === 'disconnect') { await chrome.storage.local.clear(); await chrome.storage.session.remove('authorizedTab'); boundTab = undefined; profile = null; answers = []; snapshot = null; candidates = []; aiProblem = null; return state(); }
  if (message.kind === 'scan') return scanPage();
  if (message.kind === 'prepare') return prepare(message.input);
  if (message.kind === 'resume') { await saveResume(message.resume); return state(); }
  if (message.kind === 'saveAnswer') {
    const answer = SavedAnswerWrite.parse(message.answer);
    const duplicate = answers.find((item) => answerSignature(item) === answerSignature(answer));
    if (duplicate && (answer.id !== duplicate.id || answer.version !== duplicate.version)) throw new Error('This saved answer already exists. Refresh the review before updating it.');
    await api('/autofill/saved-answers', 'PUT', answer); await refresh(); return state();
  }
  const scan = await current(message.scanToken);
  if (message.kind === 'focus') { const field = scan.fields.find((item) => item.id === message.id); if (!field) throw new Error('Field unavailable.'); await page(field.frameId, { kind: 'focus', id: field.id }); return null; }
  if (message.kind === 'read') return (await Promise.all(scan.frames.map((frame) => page<FillOutcome[]>(frame.frameId, { kind: 'read' })))).flat();
  if (message.kind === 'fill') {
    if (!Array.isArray(message.fields) || !message.fields.length || message.fields.length > scan.fields.length || new Set(message.fields.map((field) => field.id)).size !== message.fields.length) throw new Error('Select the fields to fill.');
    const config = await settings();
    const writes = message.fields.map((choice): PageWrite & { frameId: number } => {
      const candidate = candidates.find((item) => item.field.id === choice.id);
      if (!candidate) throw new Error('Review answers before filling this page.');
      const { field, result } = candidate;
      if (unsafeField(fieldContextText(field))) throw new Error('Security fields need manual input.');
      const base = { id: field.id, frameId: field.frameId, replace: choice.replace === true };
      if (result.kind === 'file' && config.resume && result.fileName === config.resume.name) return { ...base, file: config.resume };
      const text = typeof choice.text === 'string' ? choice.text : ['answer', 'profile', 'saved'].includes(result.kind) ? (result as { text: string }).text : undefined;
      if (text !== undefined && (text.length > Math.min(field.maxLength ?? 4000, 4000) || !text.trim())) throw new Error('Enter an answer within the field length limit.');
      if (field.options) {
        const indexes = choice.indexes ?? (text !== undefined ? optionIndexes(text, field) : result.kind === 'option' ? result.indexes : null);
        if (!indexes?.length || !Array.isArray(indexes) || indexes.some((index) => !Number.isInteger(index) || index < 0 || index >= field.options!.length) || new Set(indexes).size !== indexes.length || !field.multiple && indexes.length !== 1) throw new Error('Select exact available options for this field.');
        return { ...base, indexes: [...indexes].sort((a, b) => a - b) };
      }
      if (text === undefined) throw new Error('An unanswered field was selected.');
      return { ...base, text };
    });
    const outcomes: FillOutcome[] = [];
    for (const frame of scan.frames) {
      const selected = writes.filter((write) => write.frameId === frame.frameId).map(({ frameId: _, ...write }) => write);
      if (!selected.length) continue;
      try { outcomes.push(...await page<FillOutcome[]>(frame.frameId, { kind: 'fill', writes: selected })); }
      catch { outcomes.push(...selected.map((write): FillOutcome => ({ id: write.id, status: 'missing', value: '', message: 'The document changed. Scan again.' }))); }
    }
    return outcomes;
  }
  throw new Error('Unsupported extension operation.');
}

chrome.runtime.onMessage.addListener((message: WorkerRequest & { to?: string }, sender, respond) => {
  if (message?.to === 'roleground-page') return;
  if (sender.id !== chrome.runtime.id || sender.tab || sender.url !== chrome.runtime.getURL('panel/index.html')) { respond({ ok: false, error: 'This request is not allowed.' }); return; }
  if (busy) { respond({ ok: false, error: 'Wait for the current operation to finish.' }); return; }
  busy = true;
  void handle(message).then((data) => respond({ ok: true, data }), (error: unknown) => respond({ ok: false, error: error instanceof Error ? error.message : 'Unable to complete this operation.', ...(error instanceof ApiFailure ? { code: error.code } : {}) })).finally(() => { busy = false; });
  return true;
});
