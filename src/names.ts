export interface PersonName {
  prefix: string;
  first: string;
  middle: string;
  last: string;
  suffix: string;
  /** The split is a guess, e.g. several names with no comma to go by. */
  uncertain: boolean;
}

const PREFIX = /^(mr|mrs|ms|miss|mx|dr|doctor|prof|professor|rev|hon|honorable|judge|justice|sir|capt|sgt|lt|col|gen|fr)\.?$/i;
const GENERATION = /^(jr|sr|ii|iii|iv)\.?$/i;
const CREDENTIAL =
  /^(m\.?d|d\.o|ph\.?d|psy\.?d|d\.?d\.?s|d\.?m\.?d|d\.?v\.?m|d\.?p\.?m|d\.?p\.?t|d\.?n\.?p|pharm\.?d|r\.?n|b\.?s\.?n|m\.?s\.?n|l\.?p\.?n|n\.p|f\.?n\.?p(-?[bc]+)?|a\.?p\.?r\.?n|c\.?r\.?n\.?a|c\.?n\.?m|pa-c|r\.?ph|lcsw|m\.?p\.?h|m\.?b\.?a|esq|esquire|j\.?d|c\.?p\.?a|facc|facs|facp|faap|facog)\.?$/i;
// These are also real surnames, so they only count after a comma.
const CREDENTIAL_AFTER_COMMA = /^(do|np|pa|ma|ms|od|rd|pt|ot|v)\.?$/i;
const PARTICLE = /^(de|del|della|di|da|das|do|dos|du|la|las|le|los|van|von|vander|der|den|ter|ten|bin|binti|ibn|al|el|st\.?|san|santa)$/i;
const ORGANIZATION =
  /\b(llc|l\.l\.c|llp|lp|inc|incorporated|corp|corporation|co|company|ltd|limited|plc|pllc|n\.a|bank|trust|estate|hospital|clinic|cent(?:er|re)|health(?:care)?|medical|medicine|associates|group|partners|partnership|insurance|university|college|school|department|dept|state|states|city|county|court|agency|foundation|services|solutions|systems|holdings|properties|pharmacy|laboratory|labs?|office|law|commission|board|people|commonwealth|district|association|society|union|church)\b/i;

export const isOrganization = (text: string) => ORGANIZATION.test(text);

/** Tidy ALL CAPS names; anything with mixed case is left as written. */
function tidy(word: string): string {
  if (word.length < 2 || word !== word.toUpperCase()) return word;
  if (/^(\p{L}\.)+$/u.test(word)) return word;
  return word
    .toLowerCase()
    .replace(/(^|[-'’])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())
    .replace(/^Mc(\p{L})/u, (_, letter: string) => `Mc${letter.toUpperCase()}`);
}

const words = (text: string) => text.split(/\s+/).filter(Boolean);
const join = (list: string[]) => list.map(tidy).join(' ');

/** Split a personal name into its parts, or return null if it isn't one. */
export function parseName(input: string): PersonName | null {
  const raw = input
    .replace(/\([^)]*\)?/g, ' ')
    .replace(/["“”][^"“”]*["“”]/g, ' ')
    .replace(/[|_*<>\[\]{}]/g, ' ')
    .replace(/\s+,/g, ',')
    .replace(/^[\s,.;:–—-]+|[\s,;:–—-]+$/g, '')
    .replace(/\s+/g, ' ');
  if (!raw || /[\d@:/\\]/.test(raw) || isOrganization(raw)) return null;

  const prefix: string[] = [];
  const suffix: string[] = [];
  const parts: string[][] = [];

  raw.split(',').forEach((segment, index) => {
    const kept: string[] = [];
    for (const word of words(segment)) {
      const afterComma = index > 0 && words(segment).every((w) =>
        CREDENTIAL_AFTER_COMMA.test(w) || CREDENTIAL.test(w) || GENERATION.test(w));
      if (GENERATION.test(word) && (index > 0 || kept.length)) suffix.push(word);
      else if (CREDENTIAL.test(word) || afterComma) suffix.push(word);
      else if (PREFIX.test(word) && !kept.length && (index === 0 || parts.length === 1)) prefix.push(word);
      else kept.push(word);
    }
    if (kept.length) parts.push(kept);
  });

  if (!parts.length || parts.length > 2) return null;
  const all = parts.flat();
  if (all.length > 6 || !all.every((w) => /^\p{L}[\p{L}'’.-]*$/u.test(w))) return null;
  // Every word should be capitalised, apart from particles such as "de la".
  if (!all.every((w) => /^\p{Lu}/u.test(w) || PARTICLE.test(w))) return null;

  let first: string[];
  let middle: string[] = [];
  let last: string[];
  let uncertain = false;

  if (parts.length === 2) {
    [last, first] = parts as [string[], string[]];
    middle = first.slice(1);
    first = first.slice(0, 1);
  } else if (all.length === 1) {
    // "Dr. Chen" is a surname; a lone word is only probably one.
    first = [];
    last = all;
    uncertain = !prefix.length;
  } else {
    const particle = all.findIndex((w, i) => i > 0 && i < all.length - 1 && PARTICLE.test(w));
    const split = particle > 0 ? particle : all.length - 1;
    first = all.slice(0, 1);
    middle = all.slice(1, split);
    last = all.slice(split);
    uncertain = middle.length > 1 && !middle.every((w) => /^\p{L}\.?$/u.test(w));
  }

  const fixSuffix = (s: string) => {
    if (/^(ii|iii|iv|v)$/i.test(s)) return s.toUpperCase();
    if (/^(jr|sr|esq)\.?$/i.test(s)) return `${s[0]!.toUpperCase()}${s.slice(1).toLowerCase().replace('.', '')}.`;
    return s;
  };
  return {
    prefix: join(prefix),
    first: join(first),
    middle: join(middle),
    last: join(last),
    suffix: suffix.map(fixSuffix).join(', '),
    uncertain,
  };
}
