import { useEffect, useState, type FormEvent } from 'react';
import { answerSignature, fixedTopic, optionIndexes, type FormContext, type SavedAnswerInput } from '@roleground/core/autofill';
import { worker } from '../api';
import { EDUCATION_KEYS, JOB_KEYS } from '../profileValues';
import { localMatch } from '@roleground/core/autofill';
import { apiOrigin, permissionPattern, type Candidate, type ExtensionState, type FillOutcome, type PrepareInput, type ResumeFile } from '../types';

function answerText(candidate: Candidate): string {
  const result = candidate.result;
  if ('text' in result) return result.text;
  if (result.kind === 'option') return result.indexes.map((index) => candidate.field.options?.[index] ?? '').join(', ');
  return '';
}

export function PanelController() {
  const [state, setState] = useState<ExtensionState | null>(null);
  const [origin, setOrigin] = useState('http://localhost:3000');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState('Loading your connection…');
  const [error, setError] = useState('');
  const [context, setContext] = useState<FormContext>({});
  const [description, setDescription] = useState('');
  const [records, setRecords] = useState<Record<string, string>>({});
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [choices, setChoices] = useState<Record<string, number[]>>({});
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [replace, setReplace] = useState<Record<string, boolean>>({});
  const [outcomes, setOutcomes] = useState<FillOutcome[]>([]);
  const [scope, setScope] = useState<'site' | 'employer' | 'global'>('site');
  const [notice, setNotice] = useState('');
  const [reconnect, setReconnect] = useState(false);

  async function run<T>(label: string, action: () => Promise<T>): Promise<T | undefined> {
    setBusy(label); setError(''); setNotice('');
    try { return await action(); } catch (failure) { setError(failure instanceof Error ? failure.message : 'Something went wrong. Try again.'); return undefined; }
    finally { setBusy(''); }
  }
  function adopt(next: ExtensionState, review = false) {
    setState(next); setOrigin(next.origin);
    if (review) {
      setEdits(Object.fromEntries(next.candidates.map((candidate) => [candidate.field.id, answerText(candidate)])));
      setChoices(Object.fromEntries(next.candidates.map((candidate) => [candidate.field.id, candidate.result.kind === 'option' ? candidate.result.indexes : optionIndexes(answerText(candidate), candidate.field) ?? []])));
      setSelected(Object.fromEntries(next.candidates.map((candidate) => [candidate.field.id, candidate.result.kind !== 'blank' && !candidate.field.value.trim()])));
      setReplace({}); setOutcomes([]);
    }
  }
  useEffect(() => { void run('Loading your connection…', async () => adopt(await worker<ExtensionState>({ kind: 'state' }))); }, []);

  function input(scanToken: string, useAi: boolean): PrepareInput { return { scanToken, context, jobDescription: description, records, overrides, useAi }; }
  async function connect(event: FormEvent) {
    event.preventDefault();
    let normalized: string;
    try { normalized = apiOrigin(origin); } catch (failure) { setError((failure as Error).message); return; }
    const permission = chrome.permissions.request({ origins: [permissionPattern(normalized)] });
    await run('Connecting to Roleground…', async () => {
      if (!await permission) throw new Error('Server access is required to connect.');
      const next = await worker<ExtensionState>({ kind: 'connect', origin: normalized, token });
      adopt(next, true); setToken(''); setReconnect(false);
    });
  }
  async function scan() {
    await run('Scanning visible form controls…', async () => {
      const next = await worker<ExtensionState>({ kind: 'scan' });
      setRecords({}); setOverrides({});
      const prepared = await worker<ExtensionState>({ kind: 'prepare', input: { ...input(next.scan!.token, false), records: {}, overrides: {} } });
      adopt(prepared, true);
    });
  }
  async function prepare(useAi: boolean) {
    if (!state?.scan) return;
    await run(useAi ? 'Drafting from your saved career facts…' : 'Refreshing saved profile answers…', async () => adopt(await worker<ExtensionState>({ kind: 'prepare', input: input(state.scan!.token, useAi) }), true));
  }
  async function pickResume(file?: File) {
    if (!file) return;
    await run('Saving PDF in this browser…', async () => {
      if (!file.name.toLowerCase().endsWith('.pdf') || !file.size || file.size > 5 * 1024 * 1024) throw new Error('Choose a PDF under 5 MB.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') throw new Error('This file is not a PDF.');
      let binary = ''; for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
      const resume: ResumeFile = { name: file.name, size: file.size, base64: btoa(binary) };
      adopt(await worker<ExtensionState>({ kind: 'resume', resume }));
      setNotice('PDF saved locally. Refresh the review to use it.');
    });
  }
  async function fill() {
    if (!state?.scan) return;
    await run('Filling selected fields and checking the page…', async () => {
      const fields = state.candidates.filter((candidate) => selected[candidate.field.id]).map((candidate) => ({ id: candidate.field.id, replace: !!replace[candidate.field.id], ...(candidate.result.kind === 'file' ? {} : candidate.field.multiple && candidate.field.options ? { indexes: choices[candidate.field.id] ?? [] } : { text: edits[candidate.field.id] ?? answerText(candidate) }) }));
      const result = await worker<FillOutcome[]>({ kind: 'fill', scanToken: state.scan!.token, fields });
      setOutcomes(result);
      setNotice(`${result.filter((item) => item.status === 'filled').length} fields filled and checked. Review the application before submitting it yourself.`);
    });
  }
  async function readPage() {
    if (!state?.scan) return;
    await run('Reading reviewed fields from the page…', async () => {
      const result = await worker<FillOutcome[]>({ kind: 'read', scanToken: state.scan!.token });
      setOutcomes(result);
      setNotice('Current page values loaded. Save an actual correction below to reuse it.');
    });
  }
  async function save(candidate: Candidate) {
    const actual = outcomes.find((outcome) => outcome.id === candidate.field.id);
    if (!actual || actual.status === 'missing' || !actual.value.trim()) { setError('Read this field from the page after entering your answer, then save it.'); return; }
    await run('Saving your reviewed answer…', async () => {
      const scopeContext = { ...(context.country?.trim() ? { country: context.country.trim() } : {}), ...(context.currency?.trim() ? { currency: context.currency.trim() } : {}) };
      if (scope === 'employer' && !context.employer?.trim()) throw new Error('Enter an employer before saving an employer-scoped answer.');
      const value: SavedAnswerInput = { question: candidate.field.label, section: candidate.field.section, answer: actual.value, fieldType: candidate.field.type, options: candidate.field.options, topic: fixedTopic(candidate.field), scope: scope === 'site' ? { kind: 'site', host: candidate.field.host, ...scopeContext } : scope === 'employer' ? { kind: 'employer', employer: context.employer!.trim(), ...scopeContext } : { kind: 'global', ...scopeContext } };
      const previous = state!.answers.find((answer) => answerSignature(answer) === answerSignature(value));
      adopt(await worker<ExtensionState>({ kind: 'saveAnswer', answer: { ...value, ...(previous ? { id: previous.id, version: previous.version } : { version: 0 }) } }));
      setNotice('Answer saved. Refresh the review to reuse it on matching forms.');
    });
  }
  async function grantFrames() {
    if (!state?.scan?.frameOrigins.length) return;
    const permission = chrome.permissions.request({ origins: state.scan.frameOrigins.map(permissionPattern), permissions: ['webNavigation'] });
    await run('Requesting access to embedded forms…', async () => { if (!await permission) throw new Error('Embedded form access was not granted.'); setNotice('Access granted. Scan the page again to include its embedded form.'); });
  }
  const disabled = !!busy;
  const groups = [...new Set(state?.scan?.fields.map((field) => field.group) ?? [])];
  const count = Object.values(selected).filter(Boolean).length;

  return <main>
    <header><img src="../icons/icon-48.png" width="34" height="34" alt="" /><div><strong>Roleground</strong><span>Autofill, with your approval</span></div></header>
    {busy && <p className="status" role="status" aria-live="polite"><span className="spinner" />{busy}</p>}
    {error && <div className="alert" role="alert">{error}<button disabled={disabled} onClick={() => void run('Refreshing connection…', async () => adopt(await worker<ExtensionState>({ kind: 'state' })))}>Retry connection</button></div>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {(!state?.connected || reconnect) && <form className="card stack" onSubmit={(event) => void connect(event)}>
      <h1>Connect your profile</h1><p>In Roleground, open Profile → Extension and create a connection token. Paste it here once.</p>
      <label>Roleground address<input type="url" value={origin} onChange={(event) => setOrigin(event.target.value)} required disabled={disabled} /></label>
      <label>Connection token<input type="password" autoComplete="off" value={token} onChange={(event) => setToken(event.target.value)} required disabled={disabled} /></label>
      <button className="primary" disabled={disabled || !token.trim()}>Connect</button>{reconnect && <button type="button" onClick={() => setReconnect(false)} disabled={disabled}>Cancel</button>}
    </form>}
    {state?.connected && !reconnect && <>
      <section className="card stack"><div className="row"><div><h1>{state.profile?.contact.name || 'Your saved profile'}</h1><p>{state.profile ? `Saved profile · version ${state.profile.version}` : 'Save a profile in Roleground to start.'}</p></div><a href={`${state.origin}/profile`} target="_blank" rel="noreferrer">Edit profile ↗</a></div>
        <p>Click the toolbar icon on the application tab, then scan. Review and select answers before filling.</p>
        <button className="primary" disabled={disabled} onClick={() => void scan()}>Scan current page</button>
        <details><summary>Resume PDF · {state.resume?.name ?? 'Choose a file'}</summary><p>Kept only in this browser. Up to 5 MB.</p><input aria-label="Choose resume PDF" type="file" accept=".pdf,application/pdf" disabled={disabled} onChange={(event) => { void pickResume(event.target.files?.[0]); event.target.value = ''; }} />{state.resume && <button disabled={disabled} onClick={() => void run('Removing local PDF…', async () => adopt(await worker<ExtensionState>({ kind: 'resume' })))}>Remove PDF</button>}</details>
      </section>
      {state.scan && <>
        <section className="card stack"><h2>{state.scan.host}</h2><p>{state.scan.fields.length} accessible fields · {state.scan.title}</p>
          {state.scan.fields.length === 0 && <p>No supported visible fields were found. Open the relevant form step, then scan again; inaccessible custom controls need manual input.</p>}
          {state.scan.frameOrigins.length > 0 && <div className="hint"><p>Embedded forms need your permission: {state.scan.frameOrigins.join(', ')}</p><button disabled={disabled} onClick={() => void grantFrames()}>Allow listed embedded forms</button></div>}
          {state.scan.unsupported.length > 0 && <details><summary>{state.scan.unsupported.length} manual controls or notices</summary><ul>{state.scan.unsupported.map((item, index) => <li key={index}>{item}</li>)}</ul></details>}
          <details><summary>Form context &amp; saved answer scope</summary><div className="stack inset">
            <p>Confirm these when reusing authorization, sponsorship or salary answers. Leave unknown details empty.</p>
            {(['employer', 'country', 'currency'] as const).map((key) => <label key={key}>{key[0]!.toUpperCase() + key.slice(1)}<input value={context[key] ?? ''} maxLength={key === 'employer' ? 160 : key === 'country' ? 80 : 12} disabled={disabled} onChange={(event) => setContext({ ...context, [key]: event.target.value })} /></label>)}
            <label>Save future answers for<select value={scope} disabled={disabled} onChange={(event) => setScope(event.target.value as typeof scope)}><option value="site">This website</option><option value="employer">This employer</option><option value="global">All matching forms</option></select></label>
          </div></details>
          <details><summary>Job description for AI drafting</summary><label className="inset">Paste the relevant job description<textarea value={description} maxLength={20000} disabled={disabled} onChange={(event) => setDescription(event.target.value)} rows={5} /></label><p>Optional. Drafts use your saved career facts and this pasted context. Private saved answers and contact details are removed before drafting.</p></details>
          <div className="row actions"><button disabled={disabled} onClick={() => void prepare(false)}>Refresh review</button><button disabled={disabled} onClick={() => void prepare(true)}>Draft unanswered questions</button></div>
          {state.aiProblem && <p className="hint">{state.aiProblem} You can fill saved profile fields and enter other answers yourself.</p>}
        </section>
        {groups.map((group) => {
          const fields = state.candidates.filter((candidate) => candidate.field.group === group);
          return <section className="card stack" key={group}><h2>{fields[0]?.field.groupLabel ?? 'Form details'}</h2>
            {(['job', 'education'] as const).filter((kind) => fields.some(({ field, profileKey }) => { const key = localMatch(field) ?? profileKey; return key && (kind === 'job' ? JOB_KEYS : EDUCATION_KEYS).has(key); })).map((kind) => <label key={kind}>Use saved {kind} record<select value={records[`${group}:${kind}`] ?? ''} disabled={disabled} onChange={(event) => setRecords({ ...records, [`${group}:${kind}`]: event.target.value })}><option value="">Choose a record, then refresh review</option>{state.profile?.entries.filter((entry) => entry.kind === kind).map((entry) => <option key={entry.id} value={entry.id}>{entry.title} · {entry.org} {entry.start ? `(${entry.start}${entry.current ? ' – present' : entry.end ? ` – ${entry.end}` : ''})` : ''}</option>)}</select></label>)}
            {fields.map((candidate) => {
              const { field, result } = candidate;
              const actual = outcomes.find((item) => item.id === field.id);
              const key = localMatch(field) ?? candidate.profileKey; const kind = key && JOB_KEYS.has(key) ? 'job' : key && EDUCATION_KEYS.has(key) ? 'education' : undefined;
              const repeated = kind && fields.filter((item) => (localMatch(item.field) ?? item.profileKey) === key).length > 1;
              const choice = field.multiple && field.options ? (choices[field.id] ?? []).map((index) => field.options![index]).join(', ') : edits[field.id] ?? answerText(candidate);
              return <article className="field stack" key={field.id}>
                <div className="row"><label className="check"><input type="checkbox" checked={!!selected[field.id]} disabled={disabled || (result.kind !== 'file' && !choice.trim()) || !!field.value.trim() && !replace[field.id]} onChange={(event) => setSelected({ ...selected, [field.id]: event.target.checked })} /><span>{field.label}{field.required && <span aria-label="required"> *</span>}</span></label><button className="link" disabled={disabled} onClick={() => void run('Locating field…', () => worker({ kind: 'focus', scanToken: state.scan!.token, id: field.id }))}>Locate</button></div>
                {field.value && <p className="existing">Existing: {field.value.slice(0, 240)}{field.value.length > 240 ? '…' : ''}</p>}
                {repeated && <label>Record for this repeated field<select value={overrides[field.id] ?? ''} disabled={disabled} onChange={(event) => setOverrides({ ...overrides, [field.id]: event.target.value })}><option value="">Choose explicitly, then refresh review</option>{state.profile?.entries.filter((entry) => entry.kind === kind).map((entry) => <option key={entry.id} value={entry.id}>{entry.title} · {entry.org}</option>)}</select></label>}
                {result.kind === 'file' ? <p className="source">Local PDF · {result.fileName}</p> : field.options && field.multiple ? <fieldset className="option-list"><legend>Reviewed options</legend>{field.options.map((option, index) => <label className="check" key={option}><input type="checkbox" disabled={disabled} checked={(choices[field.id] ?? []).includes(index)} onChange={(event) => { const next = event.target.checked ? [...choices[field.id] ?? [], index] : (choices[field.id] ?? []).filter((item) => item !== index); setChoices({ ...choices, [field.id]: next }); setSelected({ ...selected, [field.id]: next.length > 0 && (!field.value || !!replace[field.id]) }); }} />{option}</label>)}</fieldset> : <label className="answer-label">Reviewed answer{field.options ? <select value={choice} disabled={disabled} onChange={(event) => { setEdits({ ...edits, [field.id]: event.target.value }); setSelected({ ...selected, [field.id]: !!event.target.value && (!field.value || !!replace[field.id]) }); }}><option value="">Choose an answer</option>{field.options.map((option) => <option key={option} value={option}>{option}</option>)}</select> : <textarea rows={field.type === 'textarea' ? 4 : 2} maxLength={Math.min(field.maxLength ?? 4000, 4000)} value={choice} disabled={disabled} placeholder="Enter your own answer" onChange={(event) => { setEdits({ ...edits, [field.id]: event.target.value }); setSelected({ ...selected, [field.id]: !!event.target.value.trim() && (!field.value || !!replace[field.id]) }); }} />}</label>}
                <p className="source">{result.kind === 'answer' ? `Career facts: ${result.factIds.join(', ')}` : result.kind === 'profile' ? 'Saved profile' : result.kind === 'saved' ? 'Your saved answer' : result.kind === 'option' ? 'Matched available options · review carefully' : result.kind === 'blank' ? candidate.note || 'Needs your answer or more profile details.' : ''}</p>
                {(result.kind === 'answer' || candidate.factIds?.length) && <details><summary>Supporting career facts</summary><ul>{(result.kind === 'answer' ? result.factIds : candidate.factIds ?? []).map((id) => <li key={id}>{state.profile?.facts.find((fact) => fact.id === id)?.text ?? id}</li>)}</ul></details>}
                {field.host !== state.scan!.host && <p className="source">Embedded destination: {field.host}</p>}
                <label className="check small"><input type="checkbox" checked={!!replace[field.id]} disabled={disabled} onChange={(event) => { setReplace({ ...replace, [field.id]: event.target.checked }); if (!event.target.checked && field.value) setSelected({ ...selected, [field.id]: false }); }} />Allow replacing this field, including edits made on the page</label>
                {actual && <p className={`outcome ${actual.status}`} role="status">{actual.status === 'filled' ? 'Filled and checked' : actual.status === 'unchanged' ? 'Current page value' : actual.status === 'missing' ? 'Field changed; scan again' : 'Page rejected this value'}{actual.value ? `: ${actual.value.slice(0, 200)}` : ''}{actual.message ? ` · ${actual.message}` : ''}</p>}
                {actual && actual.status !== 'missing' && actual.value.trim() && actual.value !== field.value && field.type !== 'file' && <button disabled={disabled} onClick={() => void save(candidate)}>Save actual page answer for reuse</button>}
              </article>;
            })}
          </section>;
        })}
        <div className="footer stack"><button className="primary" disabled={disabled || count === 0} onClick={() => void fill()}>Fill {count} selected {count === 1 ? 'field' : 'fields'}</button><button disabled={disabled} onClick={() => void readPage()}>Read corrections from page</button><p>Review every answer on the website. Roleground never submits an application.</p></div>
      </>}
      <section className="connection row"><button className="link" disabled={disabled} onClick={() => setReconnect(true)}>Reconnect</button><button className="link" disabled={disabled} onClick={() => void run('Disconnecting this browser…', async () => { adopt(await worker<ExtensionState>({ kind: 'disconnect' }), true); setOutcomes([]); setToken(''); })}>Disconnect this browser</button></section>
    </>}
  </main>;
}
