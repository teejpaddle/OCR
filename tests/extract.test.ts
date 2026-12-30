import { expect, test } from 'vitest';
import { extract, toText } from '../src/extract';
import { layout, type Item } from '../src/layout';

/** Monospaced page: 6 units per character, 14 per line. Everyone is invented. */
function page(text: string, conf = 100) {
  const items: Item[] = [];
  text.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/\S+(?: \S+)*/g)) {
      items.push({ text: m[0], x0: m.index * 6, x1: (m.index + m[0].length) * 6, y0: i * 14, y1: i * 14 + 10, conf });
    }
  });
  return extract(layout(items));
}
const pick = (fields: { label: string; value: string }[], label: string) =>
  fields.filter((f) => f.label === label).map((f) => f.value);

test('medical record', () => {
  const r = page(`
Riverside Family Clinic
400 Harbor Road, Suite 12
Portland, OR 97201
Phone: (503) 555-0142   Fax: (503) 555-0143

Patient Name: Doe, Jane Marie     DOB: 03/14/1962  Sex: F
MRN: 00482913      Member ID: XKH 9920184
Date of Service: 11/02/2026
Provider: Sarah L. Chen, MD

Diagnosis
1. Type 2 diabetes mellitus (E11.9)
2. Essential hypertension with a long
   description that wraps (I10)

Medications:
- Metformin 500 mg twice daily
- Lisinopril 10 mg daily

Allergies: Penicillin`);
  expect(r.people.map((p) => [p.role, p.name.first, p.name.middle, p.name.last, p.name.suffix])).toEqual([
    ['Patient', 'Jane', 'Marie', 'Doe', ''],
    ['Provider', 'Sarah', 'L.', 'Chen', 'MD'],
  ]);
  expect(pick(r.medical, 'Date of birth')).toEqual(['03/14/1962']);
  expect(pick(r.medical, 'Sex')).toEqual(['Female']);
  expect(pick(r.medical, 'MRN')).toEqual(['00482913']);
  expect(pick(r.medical, 'Member ID')).toEqual(['XKH 9920184']);
  expect(pick(r.medical, 'Visit date')).toEqual(['11/02/2026']);
  expect(pick(r.medical, 'Diagnosis')).toEqual([
    'Type 2 diabetes mellitus (E11.9)',
    'Essential hypertension with a long description that wraps (I10)',
  ]);
  expect(pick(r.medical, 'Medication')).toEqual(['Metformin 500 mg twice daily', 'Lisinopril 10 mg daily']);
  expect(pick(r.contact, 'Address')).toEqual(['400 Harbor Road, Suite 12, Portland, OR 97201']);
  expect(pick(r.contact, 'Phone')).toEqual(['(503) 555-0142']);
  expect(pick(r.contact, 'Fax')).toEqual(['(503) 555-0143']);
});

test('form with labels above boxes', () => {
  const r = page(`
Last Name           First Name          Middle Initial
Okafor              Daniel              T

Date of Birth       Gender
July 4, 1980        Male`);
  expect(r.people[0]!.name).toMatchObject({ first: 'Daniel', middle: 'T', last: 'Okafor' });
  expect(pick(r.medical, 'Date of birth')).toEqual(['July 4, 1980']);
  expect(pick(r.medical, 'Sex')).toEqual(['Male']);
});

test('court caption', () => {
  const r = page(`
Robert J. King, Esq.
rking@example.com

          UNITED STATES DISTRICT COURT
          NORTHERN DISTRICT OF CALIFORNIA

MARGARET A. WELLS,            Case No. 3:26-cv-01234-ABC
     Plaintiff,
v.                            Filed: October 5, 2026
ACME HOLDINGS LLC,
     Defendant.`);
  expect(r.people.map((p) => [p.role, p.name.first, p.name.last])).toEqual(
    expect.arrayContaining([['Plaintiff', 'Margaret', 'Wells'], ['Attorney', 'Robert', 'King']]));
  expect(r.people).toHaveLength(2);
  expect(pick(r.legal, 'Case number')).toEqual(['3:26-cv-01234-ABC']);
  expect(pick(r.legal, 'Court')).toEqual(['United States District Court, Northern District of California']);
  expect(pick(r.legal, 'Filing date')).toEqual(['October 5, 2026']);
  expect(pick(r.legal, 'Defendant (organization)')).toEqual(['ACME HOLDINGS LLC']);
  expect(pick(r.contact, 'Email')).toEqual(['rking@example.com']);
});

test('contract parties', () => {
  const r = page(`
This Lease Agreement is effective as of January 1, 2027, by and between
Helen Park, an individual ("Landlord"), and Bright Labs, Inc., a Delaware
corporation ("Tenant").`);
  expect(r.people.map((p) => [p.role, p.name.first, p.name.last])).toEqual([['Landlord', 'Helen', 'Park']]);
  expect(pick(r.legal, 'Tenant (organization)')).toEqual(['Bright Labs, Inc.']);
  expect(pick(r.legal, 'Effective date')).toEqual(['January 1, 2027']);
});

test('low-confidence values are flagged, in the copy too', () => {
  const r = page('MRN: 12345', 50);
  expect(r.medical[0]!.check).toBe(true);
  expect(toText(r)).toContain('MRN: 12345 (check this)');
});

test('ordinary prose yields nothing', () => {
  const r = page('The quick brown fox jumped over the lazy dog.\nIt was a fine day for a walk.');
  expect(toText(r)).toBe('');
});

test('misread bullets are dropped and misread codes flagged', () => {
  const r = page(`
Diagnosis
Hypertension (110)

Medications
» Metformin 500 mg daily
e Lisinopril 10 mg daily`);
  expect(r.medical.map((f) => [f.value, f.check])).toEqual([
    ['Hypertension (110)', true],
    ['Metformin 500 mg daily', false],
    ['Lisinopril 10 mg daily', false],
  ]);
});
