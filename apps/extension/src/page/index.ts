import { scan, session } from './extract';
import { fill, focus, read } from './fill';
import type { PageWrite } from '../types';

const marker = '__rolegroundAutofillPage';
const global = globalThis as typeof globalThis & { [marker]?: boolean };
if (!global[marker]) {
  global[marker] = true;
  chrome.runtime.onMessage.addListener((message: { to?: string; kind?: string; token?: string; nonce?: string; readNonce?: string; frameId?: number; writes?: PageWrite[]; id?: string }, sender, respond) => {
    if (sender.id !== chrome.runtime.id || message.to !== 'roleground-page') return;
    void (async () => {
      if (!message.token || !/^[a-f0-9]{16}$/.test(message.token)) throw new Error('Scan this page first.');
      if (message.kind === 'scan') return scan(message.token, message.frameId ?? 0);
      if (!session || message.token !== session.token || message.nonce !== session.nonce || session.href !== location.href) throw new Error('This page changed. Scan again.');
      if (message.kind === 'fill' && Array.isArray(message.writes)) return fill(message.writes);
      if (message.kind === 'read' && typeof message.readNonce === 'string' && /^[a-f0-9-]{36}$/.test(message.readNonce)) return { readNonce: message.readNonce, values: read() };
      if (message.kind === 'focus' && typeof message.id === 'string') { focus(message.id); return null; }
      throw new Error('Unsupported page operation.');
    })().then((data) => respond({ ok: true, data }), (error: unknown) => respond({ ok: false, error: error instanceof Error ? error.message : 'Unable to access this page.' }));
    return true;
  });
}
