'use client';

import * as React from 'react';
import type { CareerProfile, Entry, ProfileProposal } from '@roleground/core/profile';
import { Button } from '@/components/ui/button';

function entryText(entry: Entry): string {
  return [
    `${entry.kind}: ${entry.title}`,
    `Organization: ${entry.org || 'None'}`,
    `Location: ${entry.place || 'None'}`,
    `Dates: ${entry.start || 'None'} – ${entry.current ? 'Present' : entry.end || 'None'}`,
    `Grade: ${entry.grade || 'None'}`,
    `Link: ${entry.link || 'None'}`,
    `Credential ID: ${entry.credentialId || 'None'}`,
    ...(entry.academic
      ? [
          `Academic level: ${entry.academic.level === 'class10' ? 'Class 10' : entry.academic.level === 'class12' ? 'Class 12' : 'College'}`,
          `Board: ${entry.academic.board || 'None'}`,
          `University: ${entry.academic.university || 'None'}`,
          `Branch: ${entry.academic.branch || 'None'}`,
          `Result: ${entry.academic.result ? (entry.academic.result.kind === 'percentage' ? `${entry.academic.result.value}%` : `${entry.academic.result.value} CGPA out of ${entry.academic.result.scale}`) : 'None'}`,
        ]
      : ['Structured academics: None']),
  ].join('\n');
}

export function ChangesCard({
  current,
  proposal,
  busy,
  blocked,
  onApply,
  onCancel,
}: {
  current: CareerProfile;
  proposal: ProfileProposal;
  busy: boolean;
  blocked: boolean;
  onApply: () => void;
  onCancel: () => void;
}) {
  const [expiredId, setExpiredId] = React.useState<string | null>(null);
  React.useEffect(() => {
    const timer = setTimeout(
      () => setExpiredId(proposal.id),
      Math.max(0, Date.parse(proposal.expiresAt) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [proposal.id, proposal.expiresAt]);
  const stale = current.version !== proposal.baseVersion || expiredId === proposal.id;
  return (
    <section
      className="rounded-lg border border-[#ff7a5c]/30 bg-[#ff7a5c]/5 p-5"
      aria-label="Proposed profile changes"
    >
      <h2 className="text-lg font-semibold">Review before saving</h2>
      <p className="mt-1 text-sm text-white/65">
        These are proposals. Your saved profile has not changed.
      </p>
      <ul className="mt-4 flex flex-col gap-3">
        {proposal.changes.map((change, index) => {
          let before = '';
          let after = proposal.summary[index] ?? '';
          switch (change.type) {
            case 'upsert_entry': {
              const entry = current.entries.find((entry) => entry.id === change.entry.id);
              before = entry ? entryText(entry) : 'New entry';
              after = entryText(change.entry);
              break;
            }
            case 'remove_entry':
              before = current.entries.find((entry) => entry.id === change.id)?.title ?? 'Entry';
              after = 'Remove this entry and its associated facts';
              break;
            case 'upsert_fact':
              before = current.facts.find((fact) => fact.id === change.fact.id)?.text ?? 'New fact';
              after = `${change.fact.text}\nAttached to: ${change.fact.entryId ? (proposal.preview.entries.find((entry) => entry.id === change.fact.entryId)?.title ?? 'Career entry') : 'General career facts'}`;
              break;
            case 'remove_fact':
              before = current.facts.find((fact) => fact.id === change.id)?.text ?? 'Career fact';
              after = 'Remove this fact';
              break;
            case 'set_skills':
              before = current.skills.map((skill) => skill.name).join(', ');
              break;
            case 'set_languages':
              before = current.languages.join(', ');
              break;
            case 'set_target':
              before = current.canonicalRole ?? 'No target role';
              break;
          }
          return (
            <li
              key={index}
              className="grid gap-2 rounded-lg border border-white/10 bg-black/15 p-3 text-sm sm:grid-cols-2"
            >
              <div>
                <span className="block font-semibold text-white/50">Before</span>
                <p className="mt-1 whitespace-pre-wrap break-words text-white/70">
                  {before || 'None'}
                </p>
              </div>
              <div>
                <span className="block font-semibold text-[#ff9b83]">Proposed</span>
                <p className="mt-1 whitespace-pre-wrap break-words">{after}</p>
                {change.type === 'upsert_fact' && change.fact.originalText && (
                  <p className="mt-2 text-white/55">Your words: “{change.fact.originalText}”</p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {(stale || blocked) && (
        <p role="alert" className="mt-4 text-sm text-amber-200">
          {stale
            ? 'This proposal is no longer current. Request a new proposal.'
            : 'Save or discard your manual draft before applying chat changes.'}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button className="h-11" disabled={busy || stale || blocked} onClick={onApply}>
          {busy ? 'Saving…' : 'Apply changes'}
        </Button>
        <Button variant="outline" className="h-11" disabled={busy} onClick={onCancel}>
          Keep my profile unchanged
        </Button>
      </div>
    </section>
  );
}
