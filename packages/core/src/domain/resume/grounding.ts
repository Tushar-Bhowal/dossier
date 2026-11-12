import type { Fact, Skill } from '../../contracts/resume.js';

export function checkGrounding(
  text: string,
  cited: Pick<Fact, 'text'>[],
  context: { organizations?: string[]; skills?: Skill[] } = {},
): string[] {
  if (!cited.length) return ['No supporting career facts'];
  const source = cited
    .map((fact) => fact.text)
    .join(' ')
    .toLowerCase();
  const issues: string[] = [];
  const quantities = (value: string) =>
    (
      value.match(
        /(?<![\p{L}\p{N}])\d+(?:[.,]\d+)*(?:\s*(?:%|percent\b|years?\b|months?\b|days?\b|weeks?\b|hours?\b|minutes?\b|seconds?\b|ms\b|k\b|m\b|b\b|million\b|billion\b|thousand\b))?/giu,
      ) ?? []
    ).map((quantity) =>
      quantity
        .toLowerCase()
        .replace(/,/g, '')
        .replace(/percent/g, '%')
        .replace(/\s+/g, ' ')
        .trim(),
    );
  const supported = new Set(quantities(source));
  for (const number of quantities(text)) {
    if (!supported.has(number)) issues.push(`Unsupported quantity: ${number}`);
  }
  for (const term of [
    ...(context.organizations ?? []),
    ...(context.skills ?? []).map((skill) => skill.name),
  ]) {
    if (term.length < 2) continue;
    const pattern = new RegExp(
      `(^|[^\\p{L}\\p{N}])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`,
      'iu',
    );
    if (pattern.test(text) && !pattern.test(source))
      issues.push(`Not supported by the cited facts: ${term}`);
  }
  return [...new Set(issues)];
}
