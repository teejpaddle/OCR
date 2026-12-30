import { expect, test } from 'vitest';
import { parseName } from '../src/names';

const split = (s: string) => {
  const n = parseName(s);
  return n && [n.prefix, n.first, n.middle, n.last, n.suffix];
};

test.each([
  ['John Smith', ['', 'John', '', 'Smith', '']],
  ['Smith, John Allen', ['', 'John', 'Allen', 'Smith', '']],
  ['SMITH, JOHN A JR', ['', 'John', 'A', 'Smith', 'Jr.']],
  ['Smith Jr., John', ['', 'John', '', 'Smith', 'Jr.']],
  ['Dr. Sarah L. Chen, MD', ['Dr.', 'Sarah', 'L.', 'Chen', 'MD']],
  ['Robert King III, Esq.', ['', 'Robert', '', 'King', 'III, Esq.']],
  ['Maria Elena de la Cruz', ['', 'Maria', 'Elena', 'de la Cruz', '']],
  ["PATRICK O'BRIEN-MCDONALD", ['', 'Patrick', '', "O'Brien-Mcdonald", '']],
  ['ANGUS MCDONALD', ['', 'Angus', '', 'McDonald', '']],
  ['Anh Do', ['', 'Anh', '', 'Do', '']],
  ['Anh Tran, DO', ['', 'Anh', '', 'Tran', 'DO']],
  ['Dr. Chen', ['Dr.', '', '', 'Chen', '']],
  ['José Ñuñez', ['', 'José', '', 'Ñuñez', '']],
])('%s', (input, expected) => expect(split(input)).toEqual(expected));

test.each(['Acme Holdings LLC', 'Mercy Hospital', '123 Main St', 'presents with a cough', ''])(
  'not a person: %s', (input) => expect(parseName(input)).toBeNull());

test('flags ambiguous splits', () => {
  expect(parseName('Ana Maria Lopez Garcia')!.uncertain).toBe(true);
  expect(parseName('Smith, John')!.uncertain).toBe(false);
});
