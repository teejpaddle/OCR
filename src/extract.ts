import { confidence, type Cell, type Row } from './layout';
import { isOrganization, parseName, type PersonName } from './names';

export interface Field {
  label: string;
  value: string;
  check: boolean;
}
export interface Person {
  role: string;
  name: PersonName;
  check: boolean;
}
export interface Result {
  people: Person[];
  medical: Field[];
  legal: Field[];
  contact: Field[];
}

const CHECK_BELOW = 75;

type Kind = 'person' | 'namepart' | 'date' | 'sex' | 'id' | 'list' | 'text' | 'stop';
interface Label {
  re: string;
  kind: Kind;
  /** Role for people, field label for everything else. */
  name: string;
  group?: 'medical' | 'legal';
}

const NUMBER = String.raw`(?:\s*(?:no|number|num|id|#)\.?)`;

// Longest match wins, so order doesn't matter.
const LABELS: Label[] = [
  // People
  { re: String.raw`patient(?:'s|’s)?(?:\s+(?:full\s+)?name)?|name\s+of\s+patient`, kind: 'person', name: 'Patient' },
  { re: String.raw`(?:full\s+|legal\s+)?name(?:\s*\(last,?\s*first[^)]*\))?`, kind: 'person', name: 'Name' },
  { re: String.raw`(?:(?:attending|referring|ordering|treating|primary\s+care|rendering|consulting)\s+)?(?:provider|physician|doctor|clinician)(?:'s|’s)?(?:\s+name)?|pcp|seen\s+by|attending`, kind: 'person', name: 'Provider' },
  { re: String.raw`(?:electronically\s+)?signed\s+by`, kind: 'person', name: 'Signed by' },
  { re: String.raw`(?:policy\s*holder|subscriber|insured)(?:'s|’s)?(?:\s+name)?`, kind: 'person', name: 'Policyholder' },
  { re: String.raw`guarantor(?:\s+name)?`, kind: 'person', name: 'Guarantor' },
  { re: String.raw`emergency\s+contact(?:\s+name)?`, kind: 'person', name: 'Emergency contact' },
  { re: String.raw`(?:parent|guardian)(?:\s*/\s*guardian)?(?:\s+name)?`, kind: 'person', name: 'Guardian' },
  { re: String.raw`plaintiffs?(?:\s+name)?`, kind: 'person', name: 'Plaintiff' },
  { re: String.raw`petitioners?`, kind: 'person', name: 'Petitioner' },
  { re: String.raw`claimants?(?:\s+name)?`, kind: 'person', name: 'Claimant' },
  { re: String.raw`defendants?(?:\s+name)?`, kind: 'person', name: 'Defendant' },
  { re: String.raw`respondents?`, kind: 'person', name: 'Respondent' },
  { re: String.raw`(?:attorneys?|counsel|lawyer)(?:\s+for\s+(?:the\s+)?(?:plaintiffs?|defendants?|petitioners?|respondents?))?(?:\s+name)?`, kind: 'person', name: 'Attorney' },
  { re: String.raw`(?:presiding\s+)?judge`, kind: 'person', name: 'Judge' },
  { re: String.raw`client(?:\s+name)?`, kind: 'person', name: 'Client' },
  { re: String.raw`witness(?:\s+name)?`, kind: 'person', name: 'Witness' },
  { re: String.raw`first\s+name|given\s+name`, kind: 'namepart', name: 'first' },
  { re: String.raw`middle(?:\s+(?:name|initial))?|m\.?i\.?`, kind: 'namepart', name: 'middle' },
  { re: String.raw`last\s+name|surname|family\s+name`, kind: 'namepart', name: 'last' },
  { re: String.raw`suffix`, kind: 'namepart', name: 'suffix' },
  // Medical
  { re: String.raw`date\s+of\s+birth|birth\s*date|d\.?o\.?b\.?`, kind: 'date', name: 'Date of birth', group: 'medical' },
  { re: String.raw`sex(?:\s+at\s+birth)?|gender`, kind: 'sex', name: 'Sex', group: 'medical' },
  { re: String.raw`mrn${NUMBER}?|medical\s+record${NUMBER}|chart${NUMBER}|patient${NUMBER}`, kind: 'id', name: 'MRN', group: 'medical' },
  { re: String.raw`(?:member|subscriber|insurance)${NUMBER}`, kind: 'id', name: 'Member ID', group: 'medical' },
  { re: String.raw`policy${NUMBER}`, kind: 'id', name: 'Policy ID', group: 'medical' },
  { re: String.raw`date\s+of\s+(?:service|visit)|visit\s+date|service\s+date|encounter\s+date|appointment\s+date|d\.?o\.?s\.?`, kind: 'date', name: 'Visit date', group: 'medical' },
  { re: String.raw`(?:date\s+of\s+admission|admission\s+date|date\s+admitted|admitted)`, kind: 'date', name: 'Admission date', group: 'medical' },
  { re: String.raw`(?:date\s+of\s+discharge|discharge\s+date|date\s+discharged|discharged)`, kind: 'date', name: 'Discharge date', group: 'medical' },
  { re: String.raw`(?:(?:primary|secondary|final|admitting|discharge|working)\s+)?diagnos[ie]s(?:\s+codes?)?|assessment(?:\s*(?:and|&|/)\s*plan)?|impression`, kind: 'list', name: 'Diagnosis', group: 'medical' },
  { re: String.raw`(?:(?:current|active|discharge|home)\s+)?(?:medications?|meds)(?:\s+list)?|prescriptions?|rx`, kind: 'list', name: 'Medication', group: 'medical' },
  // Legal
  { re: String.raw`(?:case|docket|cause|index|civil\s+action|matter|file)(?:\s*(?:no|number|#)\.?)`, kind: 'id', name: 'Case number', group: 'legal' },
  { re: String.raw`court`, kind: 'text', name: 'Court', group: 'legal' },
  { re: String.raw`(?:date\s+)?filed(?:\s+on)?|filing\s+date|date\s+of\s+filing`, kind: 'date', name: 'Filing date', group: 'legal' },
  { re: String.raw`effective(?:\s+date|\s+as\s+of)?`, kind: 'date', name: 'Effective date', group: 'legal' },
  // Known labels we don't report, but which end the value before them.
  { re: String.raw`address|phone|telephone|tel|fax|cell|mobile|e-?mail|age|allerg(?:y|ies)|insurance|group${NUMBER}|ssn|plan|notes?|history|vitals?|chief\s+complaint|follow[\s-]?up|procedures?|treatment(?:\s+plan)?|instructions|recommendations|lab(?:s|\s+results)|date|title|re|subject|signature|relationship|race|height|weight|blood\s+pressure|reason\s+for\s+visit|physical\s+exam(?:ination)?|review\s+of\s+systems|npi`, kind: 'stop', name: '' },
];

const compiled = LABELS.map((label) => ({ ...label, whole: new RegExp(`^(?:${label.re})$`, 'i') }));
const ANY_LABEL = LABELS.map((l) => l.re).sort((a, b) => b.length - a.length).join('|');
const LABEL_WITH_COLON = new RegExp(String.raw`(?<![\p{L}\p{N}])(${ANY_LABEL})\s*:\s*`, 'giu');
const NUMBER_LABEL = new RegExp(
  String.raw`(?<![\p{L}\p{N}])((?:case|docket|cause|index|civil\s+action|medical\s+record|member|policy)\s*(?:no|number|id|#)\.?|mrn\s*#?|dob)\s+(?=\S*\d)`, 'giu');
// Any other "Something:" also ends a value.
const GENERIC_LABEL = /(?<=\s)\p{Lu}[\p{L}/]*(?:\s+\p{L}[\p{L}/]*){0,2}\s*:(?=\s|$)/gu;

const identify = (text: string) =>
  compiled.find((l) => l.whole.test(text.trim().replace(/[:.,]+$/, '').replace(/\s+/g, ' ')));

const MONTH = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?`;
const DATE = String.raw`(?:\d{1,2}\s?[/.-]\s?\d{1,2}\s?[/.-]\s?(?:\d{4}|\d{2})(?!\d)|\d{4}-\d{2}-\d{2}|${MONTH}\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{1,2}(?:st|nd|rd|th)?\s+(?:day\s+of\s+)?${MONTH},?\s+\d{4})`;
const DATE_RE = new RegExp(DATE, 'i');

interface Value {
  text: string;
  conf: number;
}

interface Hit {
  label: Label;
  value: Value;
  row: number;
  cell: number;
  /** Nothing followed the label on its own line. */
  bare: boolean;
}

const trimValue = (text: string) => text.replace(/^[\s:;,|_–—-]+|[\s;,|_–—-]+$/g, '').trim();

function slice(cell: Cell, start = 0, end = cell.text.length): Value {
  return { text: trimValue(cell.text.slice(start, end)), conf: confidence(cell, start, end) };
}

const startsWithLabel = (text: string) => {
  LABEL_WITH_COLON.lastIndex = 0;
  return LABEL_WITH_COLON.exec(text)?.index === 0 || /^[\p{Lu}][\p{L} /]{1,30}:/u.test(text);
};

/** The cell to the right, or failing that the one underneath. */
function neighbour(rows: Row[], r: number, c: number): Value | null {
  const row = rows[r]!;
  const cell = row.cells[c]!;
  const right = row.cells[c + 1];
  if (right && !identify(right.text) && !startsWithLabel(right.text)) return slice(right);
  const below = rows[r + 1];
  if (!below || below.page !== row.page || below.y0 - row.y1 > (row.y1 - row.y0) * 2.5) return null;
  const under = below.cells.find((b) => b.x0 < cell.x1 && b.x1 > cell.x0);
  if (!under || identify(under.text) || startsWithLabel(under.text)) return null;
  return slice(under);
}

function findHits(rows: Row[]): Hit[] {
  const hits: Hit[] = [];
  rows.forEach((row, r) =>
    row.cells.forEach((cell, c) => {
      const alone = identify(cell.text);
      if (alone) {
        const value = neighbour(rows, r, c) ?? { text: '', conf: 100 };
        hits.push({ label: alone, value, row: r, cell: c, bare: true });
        return;
      }
      const marks: { start: number; end: number; label?: Label }[] = [];
      for (const re of [LABEL_WITH_COLON, NUMBER_LABEL]) {
        for (const m of cell.text.matchAll(re)) {
          const end = m.index + m[0].length;
          if (!marks.some((x) => m.index < x.end && end > x.start)) {
            marks.push({ start: m.index, end, label: identify(m[1]!) });
          }
        }
      }
      if (!marks.length) return;
      for (const m of cell.text.matchAll(GENERIC_LABEL)) {
        const end = m.index + m[0].length;
        if (!marks.some((x) => m.index < x.end && end > x.start)) marks.push({ start: m.index, end });
      }
      marks.sort((a, b) => a.start - b.start);
      marks.forEach((mark, i) => {
        if (!mark.label) return;
        const next = marks[i + 1];
        let value = slice(cell, mark.end, next?.start);
        const bare = !value.text && !next;
        if (bare) value = neighbour(rows, r, c) ?? value;
        hits.push({ label: mark.label, value, row: r, cell: c, bare });
      });
    }),
  );
  return hits;
}

/** Lines of a section such as "Medications", up to the next heading. */
function listUnder(rows: Row[], hit: Hit): Value[] {
  const head = rows[hit.row]!;
  const headCell = head.cells[hit.cell]!;
  const found: Value[] = [];
  let previous = head;
  for (let r = hit.row + 1; r < rows.length && found.length < 20; r++) {
    const row = rows[r]!;
    const height = previous.y1 - previous.y0;
    if (row.page === head.page && row.y0 - previous.y1 > height * (found.length ? 1.8 : 3)) break;
    // Stay in this column when the page has several.
    const nextColumn = head.cells[hit.cell + 1]?.x0 ?? Infinity;
    const cells = row.cells.filter((c) => c.x1 > headCell.x0 - height && c.x0 < nextColumn - height);
    if (!cells.length) continue;
    const text = cells.map((c) => c.text).join(' ');
    if (cells.some((c) => identify(c.text)) || startsWithLabel(text)) break;
    if (text === text.toUpperCase() && /^[A-Z][A-Z &/]{3,40}$/.test(text)) break;
    found.push({ text, conf: Math.min(...cells.map((c) => confidence(c, 0, c.text.length))) });
    previous = row;
  }
  return found;
}

// OCR often reads a round bullet as "»", "©" or a lone "e".
const BULLET = /^\s*(?:[^\p{L}\p{N}\s("'“]+|\(?\d{1,2}[.)](?!\d)|[eo](?=\s+\p{Lu}))\s*/u;
// Diagnosis codes start with a letter, so "(110)" is probably a misread "(I10)".
const SUSPECT_CODE = /\(\d{2,3}(?:\.\d{1,4})?\)/;

class Collector {
  readonly fields: Field[] = [];
  add(label: string, value: string, conf: number, single = false) {
    const text = value.replace(/\s+/g, ' ').trim();
    if (!text) return;
    const same = this.fields.find((f) => f.label === label && f.value.toLowerCase() === text.toLowerCase());
    if (same) {
      // Seen twice, once clearly: trust it.
      if (conf >= CHECK_BELOW) same.check = false;
      return;
    }
    if (single && this.fields.some((f) => f.label === label)) return;
    this.fields.push({ label, value: text, check: conf < CHECK_BELOW });
  }
}

export function extract(rows: Row[]): Result {
  const medical = new Collector();
  const legal = new Collector();
  const contact = new Collector();
  const people: Person[] = [];

  const addPerson = (role: string, value: Value) => {
    const name = parseName(value.text);
    if (!name) return false;
    // Without a title or a comma, one word is more likely a stray than a name.
    if (!name.first && !name.prefix && name.uncertain && role !== 'Patient') return false;
    const check = name.uncertain || value.conf < CHECK_BELOW;
    const key = (n: PersonName) => `${n.first}|${n.last}`.toLowerCase();
    const same = people.find((p) => key(p.name) === key(name));
    if (same) {
      for (const part of ['prefix', 'middle', 'suffix'] as const) {
        if (name[part].length > same.name[part].length) same.name[part] = name[part];
      }
      if (['Name', 'Signed by'].includes(same.role)) same.role = role;
      return true;
    }
    people.push({ role, name, check });
    return true;
  };

  const addParty = (role: string, value: Value) => {
    const cleaned = value.text.replace(/[\s)(:|]+$/, '').replace(/,?\s*(?:an?\s+individual|et\s+al\.?).*$/i, '');
    if (addPerson(role, { ...value, text: cleaned })) return;
    const legalRole = /^(Plaintiff|Defendant|Petitioner|Respondent|Claimant|Landlord|Tenant|Buyer|Seller|Lessor|Lessee|Client|Company|Contractor|Employer|Employee|Licensor|Licensee|Borrower|Lender)$/;
    if (legalRole.test(role) && isOrganization(cleaned) && cleaned.length < 90) {
      legal.add(`${role} (organization)`, cleaned.replace(/[\s,;]+$/, ''), value.conf);
    }
  };

  // 1. Labelled values
  const nameParts: Record<string, Value> = {};
  for (const hit of findHits(rows)) {
    const { label, value } = hit;
    const target = label.group === 'legal' ? legal : medical;
    switch (label.kind) {
      case 'person': {
        // In a case caption the role sits under the name, not before it.
        const captioned = hit.bare && /^(Plaintiff|Defendant|Petitioner|Respondent|Claimant)$/.test(label.name) &&
          !/:\s*$/.test(rows[hit.row]!.cells[hit.cell]!.text);
        if (captioned) {
          const cell = rows[hit.row]!.cells[hit.cell]!;
          for (let r = hit.row - 1; r >= Math.max(0, hit.row - 2); r--) {
            const above = rows[r]!.cells.find((a) => a.x0 < cell.x1 + 40 && a.x1 > cell.x0 - 40 && a.x0 <= cell.x0 + 40);
            if (!above || /^(v|vs)\.?$/i.test(above.text)) continue;
            addParty(label.name, slice(above));
            break;
          }
        } else if (value.text) addParty(label.name, value);
        break;
      }
      case 'namepart':
        if (value.text && !nameParts[label.name] && /^[\p{L}'’. -]+$/u.test(value.text)) nameParts[label.name] = value;
        break;
      case 'date': {
        const date = value.text.match(DATE_RE)?.[0];
        if (date) target.add(label.name, date, value.conf, label.name === 'Date of birth');
        break;
      }
      case 'sex': {
        const sex = value.text.match(/^(male|female|m|f|x|non-?binary|other|unknown)\b/i)?.[1];
        if (sex) {
          const full: Record<string, string> = { m: 'Male', f: 'Female' };
          target.add(label.name, full[sex.toLowerCase()] ?? sex[0]!.toUpperCase() + sex.slice(1).toLowerCase(), value.conf, true);
        }
        break;
      }
      case 'id': {
        // Keep "23 CV 4567" together but drop trailing prose.
        const id = value.text.match(/^#?\s*((?:[A-Z]{1,4}\s+)?[A-Z0-9][\w:./-]*(?:\s+(?:[A-Z]{1,4}|[\w:./-]*\d[\w:./-]*|\([A-Z]+\))(?![\w]))*)/)?.[1];
        if (id && /\d/.test(id)) target.add(label.name, id.replace(/[.:]+$/, ''), value.conf);
        break;
      }
      case 'text':
        if (/\bcourt\b/i.test(value.text)) target.add(label.name, value.text, value.conf, true);
        break;
      case 'list': {
        const inline = hit.bare ? [] : [value];
        const cell = rows[hit.row]!.cells[hit.cell]!;
        const rightOf = hit.bare ? rows[hit.row]!.cells[hit.cell + 1] : undefined;
        const lines = rightOf && !identify(rightOf.text) && cell.text.length < 30 && !listUnder(rows, hit).length
          ? [slice(rightOf)]
          : [...inline, ...(hit.bare ? listUnder(rows, hit) : [])];
        const bulleted = lines.some((l) => BULLET.test(l.text));
        const entries: Value[] = [];
        for (const line of lines) {
          // A line with no bullet, among bulleted ones, continues the last.
          const tail = entries.at(-1);
          if (bulleted && !BULLET.test(line.text) && tail) {
            tail.text += ` ${line.text}`;
            tail.conf = Math.min(tail.conf, line.conf);
          } else entries.push({ ...line });
        }
        for (const entry of entries) {
          for (const part of entry.text.split(/\s*;\s*/)) {
            const text = part.replace(BULLET, '').replace(/[.,]$/, '');
            if (/\p{L}{3}/u.test(text) && text.length < 220) {
              const suspect = label.name === 'Diagnosis' && SUSPECT_CODE.test(text);
              target.add(label.name, text, suspect ? 0 : entry.conf);
            }
          }
        }
        break;
      }
    }
  }

  if (nameParts.first && nameParts.last) {
    const { first, last, middle, suffix } = nameParts;
    addPerson('Patient', {
      text: `${last.text}, ${first.text} ${middle?.text ?? ''}${suffix ? `, ${suffix.text}` : ''}`,
      conf: Math.min(first.conf, last.conf, middle?.conf ?? 100, suffix?.conf ?? 100),
    });
  }

  // 2. Patterns that need no label
  const WORD = String.raw`\p{Lu}[\p{L}'’-]+`;
  const NAME = String.raw`${WORD}(?:\s+\p{Lu}\.?(?=\s))?(?:\s+${WORD}){1,2}`;
  const clinician = new RegExp(String.raw`(?:Dr\.?\s+)?${NAME},\s*(?:M\.?D|D\.?O|N\.?P|PA-C|D\.?N\.?P|D\.?P\.?M|R\.?N)\b\.?|\bDr\.?\s+${WORD}(?:\s+\p{Lu}\.)?(?:\s+${WORD})?`, 'gu');
  const lawyer = new RegExp(String.raw`${NAME},?\s+(?:Esq\b\.?|Esquire\b)`, 'gu');

  const phone = /(?<![\d-])(?:\+?1[\s.-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4}(?![\d-])/g;
  const email = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
  const cityLine = /(?:^|[,\s])((?:\p{Lu}[\p{L}.'-]*\s?){1,4}),?\s+([A-Z]{2})\.?\s+(\d{5}(?:-\d{4})?)(?!\d)/u;
  const street = /(?:\b\d{1,6}[A-Z]?\s+(?:[NSEW]\.?\s+)?[\p{L}\d][\p{L}\d.'# -]*|\bP\.?\s?O\.?\s+Box\s+\d+)/iu;

  rows.forEach((row, r) => {
    for (const [c, cell] of row.cells.entries()) {
      const { text } = cell;
      const at = (m: RegExpMatchArray) => confidence(cell, m.index!, m.index! + m[0].length);

      for (const m of text.matchAll(clinician)) addPerson('Provider', { text: m[0], conf: at(m) });
      for (const m of text.matchAll(lawyer)) addPerson('Attorney', { text: m[0], conf: at(m) });
      for (const m of text.matchAll(email)) contact.add('Email', m[0].replace(/\.$/, ''), at(m));
      for (const m of text.matchAll(phone)) {
        const before = text.slice(0, m.index).trim() || (row.cells[c - 1]?.text ?? '');
        contact.add(/(?:fax|facsimile)\W*$/i.test(before) || /^\W*(?:fax)/i.test(before.split(/\d{4}/).at(-1) ?? '') ? 'Fax' : 'Phone', m[0], at(m));
      }

      const city = text.match(cityLine);
      if (city) {
        const place = text.slice(city.index!).replace(/^[,\s]+/, '');
        const end = place.indexOf(city[3]!) + city[3]!.length;
        const before = text.slice(0, city.index!);
        const sameLine = text.match(street);
        if (sameLine && sameLine.index! < city.index! + 1 && /\d/.test(before || '')) {
          const stop = text.indexOf(city[3]!, city.index!) + city[3]!.length;
          contact.add('Address', text.slice(sameLine.index!, stop), confidence(cell, sameLine.index!, stop));
        } else {
          // The street is usually on the line above.
          const above = rows[r - 1]?.cells.find((a) => a.x0 < cell.x1 && a.x1 > cell.x0);
          const m = above?.text.match(street);
          if (above && m) {
            const line = trimValue(above.text.slice(m.index!));
            contact.add('Address', `${line}, ${place.slice(0, end)}`,
              Math.min(confidence(above, m.index!, above.text.length), confidence(cell, city.index!, text.length)));
          }
        }
      }
    }

    // Court names often run over several lines.
    const courtCell = row.cells.find((c) =>
      /\b(?:superior|district|circuit|supreme|family|probate|bankruptcy|municipal|county|appeals?|chancery|common\s+pleas)\b.*\bcourt\b|\bcourt\s+of\b/i.test(c.text) &&
      c.text.length < 100 && !/[a-z]\.$/.test(c.text) && !/:/.test(c.text) && /^(?:in\s+the\s+)?[A-Z]/i.test(c.text) &&
      (c.text === c.text.toUpperCase() || c.text.split(' ').every((w) => /^[^a-z]/.test(w) || /^(of|the|for|in|and|at)$/.test(w))));
    if (courtCell) {
      let value = courtCell.text.replace(/^in\s+the\s+/i, '');
      let conf = confidence(courtCell, 0, courtCell.text.length);
      for (const next of rows.slice(r + 1, r + 3)) {
        const cell = next.cells[0]!;
        if (!/^(?:in\s+and\s+)?(?:for\s+the|county\s+of|(?:\w+\s+){1,2}district\s+of|state\s+of|(?:\w+\s+){1,2}(?:county|division)$)/i.test(cell.text)) break;
        value += `, ${cell.text}`;
        conf = Math.min(conf, confidence(cell, 0, cell.text.length));
      }
      legal.add('Court', titleCase(trimValue(value)), conf, true);
    }
  });

  // 3. Phrases in running text, which may wrap across lines
  const prose = rows.flatMap((r) => r.cells.map((c) => c.text)).join(' ');
  const proseConf = (value: string) => {
    const parts = new Set(value.split(/\s+/));
    const confs = rows.flatMap((r) => r.cells.flatMap((c) => c.words)).filter((w) => parts.has(w.text)).map((w) => w.conf);
    return confs.length ? Math.min(...confs) : 100;
  };
  const effective = prose.match(new RegExp(String.raw`\beffective\s+(?:date\s+)?(?:as\s+of\s+|on\s+|is\s+)?(${DATE})`, 'i'))?.[1] ??
    prose.match(new RegExp(String.raw`\b(?:agreement|contract|lease)\b[^.]{0,80}?\b(?:made|entered\s+into|dated)\b[^.]{0,60}?(${DATE})`, 'i'))?.[1];
  if (effective) legal.add('Effective date', effective, proseConf(effective), true);
  const filed = prose.match(new RegExp(String.raw`\bfiled\s+(?:on\s+)?(${DATE})`, 'i'))?.[1];
  if (filed) legal.add('Filing date', filed, proseConf(filed), true);

  // Contracts: between Jane Doe ("Landlord") and Acme LLC ("Tenant")
  const between = prose.match(/\bbetween:?\s+(.{5,700})/i)?.[1];
  if (between) {
    let from = 0;
    for (const m of between.matchAll(/\(\s*(?:hereinafter\s+)?(?:referred\s+to\s+as\s+)?(?:the\s+)?["“”']+(?:the\s+)?(\p{Lu}[\p{L} ]{2,20})["“”']+\s*\)/gu)) {
      const chunk = between.slice(from, m.index).replace(/^[\s,;.]*(?:and\s+)?/i, '');
      from = m.index + m[0].length;
      const party = chunk.match(/^[^,]+(?:,\s*(?:inc|llc|l\.l\.c|ltd|llp|corp|jr|sr|ii|iii|iv|esq)\b\.?)?/i)?.[0];
      if (party && !/^agreement$/i.test(m[1]!)) addParty(titleCase(m[1]!), { text: party, conf: proseConf(party) });
    }
  }

  return { people, medical: medical.fields, legal: legal.fields, contact: contact.fields };
}

function titleCase(text: string): string {
  if (text !== text.toUpperCase()) return text;
  return text.toLowerCase().replace(/(?<![\p{L}'’])(\p{L})(\p{L}*)/gu, (word, a: string, b: string, i: number) =>
    i > 0 && /^(of|the|for|in|and|at)$/.test(word) ? word : a.toUpperCase() + b);
}

export const isEmpty = (r: Result) => !r.people.length && !r.medical.length && !r.legal.length && !r.contact.length;

const NAME_LABELS = [['prefix', 'Prefix'], ['first', 'First'], ['middle', 'Middle'], ['last', 'Last'], ['suffix', 'Suffix']] as const;

export const nameFields = (name: PersonName) =>
  NAME_LABELS.filter(([key]) => name[key]).map(([key, label]) => ({ label, value: name[key] }));

/** Plain text for "Copy all". */
export function toText(result: Result): string {
  const mark = (check: boolean) => (check ? ' (check this)' : '');
  const blocks: string[] = [];
  if (result.people.length) {
    blocks.push(['PEOPLE', ...result.people.map((p) =>
      `${p.role}${mark(p.check)}\n${nameFields(p.name).map((f) => `  ${f.label}: ${f.value}`).join('\n')}`)].join('\n'));
  }
  for (const [title, fields] of [['MEDICAL', result.medical], ['LEGAL', result.legal], ['CONTACT', result.contact]] as const) {
    if (fields.length) blocks.push([title, ...fields.map((f) => `${f.label}: ${f.value}${mark(f.check)}`)].join('\n'));
  }
  return blocks.join('\n\n');
}
