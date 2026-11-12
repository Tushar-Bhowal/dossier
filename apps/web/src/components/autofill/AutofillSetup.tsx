'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { NewExtensionConnection, ExtensionConnection } from '@roleground/core/autofill';
import { Copy, Eye, EyeOff, LoaderCircle, Plug, Trash2 } from 'lucide-react';
import {
  getProfile,
  listConnections,
  createConnection,
  revokeConnection,
  PROFILE_KEY,
  CONNECTIONS_KEY,
} from '@/lib/profile/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

const panel = 'rounded-lg border border-white/10 bg-[#111111] p-5 sm:p-6';
const date = (iso: string) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );

export function AutofillSetup() {
  const client = useQueryClient();
  const profile = useQuery({ queryKey: PROFILE_KEY, queryFn: getProfile });
  const connections = useQuery({ queryKey: CONNECTIONS_KEY, queryFn: listConnections });
  const [label, setLabel] = React.useState('My desktop browser');
  const [fresh, setFresh] = React.useState<NewExtensionConnection | null>(null);
  const [revealed, setRevealed] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [revoking, setRevoking] = React.useState<ExtensionConnection | null>(null);
  const tokenInput = React.useRef<HTMLInputElement>(null);

  async function connect(event: React.FormEvent) {
    event.preventDefault();
    if (busy || fresh || !profile.data || !label.trim()) return;
    setBusy(true);
    setError('');
    try {
      const connection = await createConnection(label.trim());
      setFresh(connection);
      setRevealed(false);
      setCopied(false);
      await client.invalidateQueries({ queryKey: CONNECTIONS_KEY });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Unable to create a connection. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!fresh) return;
    try {
      await navigator.clipboard.writeText(fresh.token);
      setCopied(true);
    } catch {
      setRevealed(true);
      tokenInput.current?.focus();
      tokenInput.current?.select();
      setError('Clipboard access is unavailable. Select and copy the connection token manually.');
    }
  }

  async function revoke() {
    if (!revoking) return;
    setError('');
    try {
      await revokeConnection(revoking.id);
      if (fresh?.id === revoking.id) setFresh(null);
      await client.invalidateQueries({ queryKey: CONNECTIONS_KEY });
      setRevoking(null);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Unable to revoke this connection. Try again.',
      );
      throw cause;
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-[32px] font-semibold tracking-[-0.035em]">Autofill applications</h1>
        <p className="mt-2 max-w-3xl text-base leading-relaxed text-white/65">
          Connect the desktop extension to your saved profile. Scan a form, review the proposed
          answers, then choose what to fill. You control every step and submit applications
          yourself.
        </p>
      </header>
      <ol className="grid gap-4 lg:grid-cols-3">
        <li className={panel}>
          <h2 className="text-lg font-semibold">1. Prepare your profile</h2>
          <p className="mt-2 text-sm leading-relaxed text-white/65">
            Save your career facts and contact details. Add reusable answers for work authorization,
            salary and other private questions.
          </p>
          {profile.isLoading ? (
            <Skeleton className="mt-4 h-11 w-40" />
          ) : profile.isError ? (
            <div role="alert" className="mt-4 text-sm text-amber-100">
              <p>
                {profile.error instanceof Error
                  ? profile.error.message
                  : 'Could not load your profile.'}
              </p>
              <Button
                variant="outline"
                className="mt-2 h-11"
                onClick={() => void profile.refetch()}
              >
                Try again
              </Button>
            </div>
          ) : (
            <Button asChild variant="outline" className="mt-4 h-11">
              <Link href="/profile">
                {profile.data ? 'Edit your profile' : 'Create your profile'}
              </Link>
            </Button>
          )}
        </li>
        <li className={panel}>
          <h2 className="text-lg font-semibold">2. Install locally</h2>
          <p className="mt-2 text-sm leading-relaxed text-white/65">
            From this repository, build the extension:
          </p>
          <code className="my-3 block break-all rounded-md bg-black/30 p-3 text-sm">
            npm run build -w @roleground/extension
          </code>
          <p className="text-sm leading-relaxed text-white/65">
            Open <code>chrome://extensions</code> or <code>edge://extensions</code>, enable
            Developer mode, choose Load unpacked and select{' '}
            <code className="break-all">apps/extension/dist</code>. Keep the local Roleground web
            app and API running.
          </p>
        </li>
        <li className={panel}>
          <h2 className="text-lg font-semibold">3. Connect your browser</h2>
          <p className="mt-2 text-sm leading-relaxed text-white/65">
            Create a token below. Open the extension, enter the local web address you use for this
            Roleground app and paste the token. Use the address origin, without a page path. Each
            browser connection can be revoked separately.
          </p>
        </li>
      </ol>
      <section className={panel} aria-labelledby="connection-heading">
        <h2 id="connection-heading" className="text-xl font-semibold">
          Connect an extension
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-white/65">
          Tokens grant access to autofill using your profile. Copy yours now: it cannot be retrieved
          later. If you lose it, revoke the connection and create a new one.
        </p>
        <form
          className="mt-5 flex flex-wrap items-end gap-3"
          onSubmit={(event) => void connect(event)}
        >
          <label
            className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-medium"
            htmlFor="connection-label"
          >
            Browser name
            <Input
              id="connection-label"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              maxLength={80}
              required
              disabled={busy || !!fresh}
              className="h-11"
            />
          </label>
          <Button
            type="submit"
            className="h-11"
            disabled={busy || !!fresh || !profile.data || !label.trim()}
          >
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Plug className="size-4" />}
            {busy ? 'Creating…' : 'Create connection'}
          </Button>
        </form>
        {!profile.isLoading && !profile.isError && !profile.data && (
          <p className="mt-3 text-sm text-white/65">
            Create and save your profile before connecting a browser.
          </p>
        )}
        {fresh && (
          <div className="mt-5 flex flex-col gap-3 rounded-lg border border-primary/30 bg-primary/5 p-4">
            <label htmlFor="connection-token" className="text-sm font-semibold">
              Your connection token · shown once
            </label>
            <div className="flex flex-wrap gap-2">
              <Input
                ref={tokenInput}
                id="connection-token"
                value={fresh.token}
                type={revealed ? 'text' : 'password'}
                readOnly
                autoComplete="off"
                className="h-11 min-w-0 flex-1 font-mono"
              />
              <Button
                type="button"
                className="h-11"
                variant="outline"
                onClick={() => setRevealed(!revealed)}
                aria-label={revealed ? 'Hide token characters' : 'Show token characters'}
              >
                {revealed ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </Button>
              <Button type="button" className="h-11" onClick={() => void copy()}>
                <Copy className="size-4" />
                {copied ? 'Copied' : 'Copy token'}
              </Button>
            </div>
            <p className="text-sm text-white/65">
              Expires {date(fresh.expiresAt)}. Paste it into the extension before hiding it here.
            </p>
            <Button
              type="button"
              variant="outline"
              className="h-11 self-start"
              onClick={() => setFresh(null)}
            >
              I copied it · hide token
            </Button>
          </div>
        )}
        {error && (
          <p role="alert" className="mt-4 text-sm text-amber-100">
            {error}
          </p>
        )}
      </section>
      <section className={panel} aria-labelledby="browsers-heading">
        <h2 id="browsers-heading" className="text-xl font-semibold">
          Browser connections
        </h2>
        {connections.isLoading ? (
          <Skeleton className="mt-4 h-20 w-full" />
        ) : connections.isError ? (
          <div role="alert" className="mt-4 text-sm text-amber-100">
            <p>
              {connections.error instanceof Error
                ? connections.error.message
                : 'Unable to load connections.'}
            </p>
            <Button
              variant="outline"
              className="mt-3 h-11"
              onClick={() => void connections.refetch()}
            >
              Try again
            </Button>
          </div>
        ) : !connections.data?.length ? (
          <p className="mt-3 text-sm text-white/65">No browsers connected yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-white/10">
            {connections.data.map((connection) => (
              <li
                key={connection.id}
                className="flex flex-wrap items-center justify-between gap-3 py-4"
              >
                <div>
                  <p className="font-medium">{connection.label}</p>
                  <p className="mt-1 text-sm text-white/65">
                    Created {date(connection.createdAt)} · Expires {date(connection.expiresAt)}
                  </p>
                </div>
                <Button
                  variant="outline"
                  className="h-11"
                  onClick={() => {
                    setError('');
                    setRevoking(connection);
                  }}
                >
                  <Trash2 className="size-4" />
                  Revoke<span className="sr-only"> {connection.label}</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={panel}>
        <h2 className="text-xl font-semibold">Use it on an application form</h2>
        <p className="mt-3 text-sm leading-relaxed text-white/65">
          Open a form and the extension panel, then scan the page. Review the answers and select the
          fields to fill. Correct missing answers in the panel; save reusable answers with an
          appropriate site, employer or global scope. Re-scan after advancing to another page.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-white/65">
          Custom widgets, inaccessible frames and protected fields may need manual entry. Check
          filled values before continuing. The extension does not press Next, submit, solve CAPTCHAs
          or select consent for you.
        </p>
        <Button asChild variant="outline" className="mt-4 h-11">
          <Link href="/profile?view=answers">Manage saved answers</Link>
        </Button>
      </section>
      <ConfirmDialog
        open={!!revoking}
        onOpenChange={(open) => {
          if (!open) setRevoking(null);
        }}
        title={`Revoke ${revoking?.label ?? 'this browser'}?`}
        description="This browser will lose access immediately. To reconnect it, create and paste a new token."
        confirmLabel="Revoke connection"
        confirmingLabel="Revoking…"
        onConfirm={revoke}
      >
        {error && (
          <p role="alert" className="text-sm text-amber-100">
            {error}
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}
