import type { ProfileData } from '@roleground/core/profile';

export function cleanProfile(data: ProfileData): unknown {
  const clean = (value: unknown): unknown => {
    if (typeof value === 'string') return value.trim() || undefined;
    if (Array.isArray(value)) return value.map(clean);
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).flatMap(([key, item]) => {
          const next = clean(item);
          return next === undefined ? [] : [[key, next]];
        }),
      );
    return value;
  };
  return clean({
    ...data,
    skills: data.skills.filter((skill) => skill.name.trim()),
    languages: data.languages.filter((language) => language.trim()),
    skillsToLearn: data.skillsToLearn.filter((skill) => skill.trim()),
    contact: {
      ...data.contact,
      links: data.contact.links.filter((link) => link.label.trim() || link.url.trim()),
    },
  });
}
