import { ProfileData, type ProfileChange } from '../../contracts/profile.js';

export function applyProfileChanges(profile: ProfileData, changes: ProfileChange[]): ProfileData {
  let next = structuredClone(profile);
  for (const change of changes) {
    switch (change.type) {
      case 'set_target':
        next.canonicalRole = change.role || undefined;
        break;
      case 'upsert_entry':
        next.entries = next.entries.some((entry) => entry.id === change.entry.id)
          ? next.entries.map((entry) => entry.id === change.entry.id ? change.entry : entry)
          : [...next.entries, change.entry];
        break;
      case 'remove_entry':
        next.entries = next.entries.filter((entry) => entry.id !== change.id);
        next.facts = next.facts.filter((fact) => fact.entryId !== change.id);
        break;
      case 'upsert_fact':
        next.facts = next.facts.some((fact) => fact.id === change.fact.id)
          ? next.facts.map((fact) => fact.id === change.fact.id ? change.fact : fact)
          : [...next.facts, change.fact];
        break;
      case 'remove_fact':
        next.facts = next.facts.filter((fact) => fact.id !== change.id);
        break;
      case 'set_skills':
        next.skills = change.skills;
        break;
      case 'set_languages':
        next.languages = change.languages;
        break;
    }
  }
  next = ProfileData.parse(next);
  return next;
}

export function describeProfileChanges(changes: ProfileChange[]): string[] {
  return changes.map((change) => {
    switch (change.type) {
      case 'set_target':
        return `Target role: ${change.role || 'cleared'}`;
      case 'upsert_entry':
        return `${change.entry.kind}: ${change.entry.title}${change.entry.org ? ` at ${change.entry.org}` : ''}`;
      case 'remove_entry':
        return 'Remove an entry and its associated facts';
      case 'upsert_fact':
        return `Career fact: ${change.fact.text}`;
      case 'remove_fact':
        return 'Remove a career fact';
      case 'set_skills':
        return `Skills: ${change.skills.map((skill) => skill.name).join(', ') || 'none'}`;
      case 'set_languages':
        return `Languages: ${change.languages.join(', ') || 'none'}`;
    }
  });
}
