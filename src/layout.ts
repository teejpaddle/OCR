/** A run of text with its position on the page (y grows downwards). */
export interface Item {
  text: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** 0–100. Text read straight from a PDF is 100. */
  conf: number;
}

export interface Word {
  text: string;
  conf: number;
}

/** Neighbouring words with no column-sized gap between them. */
export interface Cell {
  text: string;
  words: Word[];
  x0: number;
  x1: number;
}

export interface Row {
  cells: Cell[];
  page: number;
  y0: number;
  y1: number;
}

const COLUMN_GAP = 1.3; // multiples of text height
const WORD_GAP = 0.12;

/** Rebuild reading order: group items into rows, then split rows into cells. */
export function layout(items: Item[], page = 1): Row[] {
  const sorted = items
    .filter((i) => i.text.trim())
    .sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);

  const groups: Item[][] = [];
  for (const item of sorted) {
    const mid = (item.y0 + item.y1) / 2;
    const group = groups.at(-1);
    const anchor = group?.[0];
    if (group && anchor) {
      const anchorMid = (anchor.y0 + anchor.y1) / 2;
      const height = Math.min(anchor.y1 - anchor.y0, item.y1 - item.y0);
      if (Math.abs(mid - anchorMid) < height * 0.5) {
        group.push(item);
        continue;
      }
    }
    groups.push([item]);
  }

  return groups.map((group) => {
    group.sort((a, b) => a.x0 - b.x0);
    const cells: Cell[] = [];
    let last: Item | undefined;
    for (const item of group) {
      const words = item.text.trim().split(/\s+/).map((text) => ({ text, conf: item.conf }));
      const cell = cells.at(-1);
      const height = item.y1 - item.y0;
      const gap = last ? item.x0 - last.x1 : Infinity;
      if (!cell || !last || gap > height * COLUMN_GAP) {
        cells.push({ text: '', words, x0: item.x0, x1: item.x1 });
      } else {
        const touching = gap < height * WORD_GAP && !/\s$/.test(last.text) && !/^\s/.test(item.text);
        const tail = cell.words.at(-1)!;
        if (touching) {
          const head = words.shift()!;
          tail.text += head.text;
          tail.conf = Math.min(tail.conf, head.conf);
        }
        cell.words.push(...words);
        cell.x1 = Math.max(cell.x1, item.x1);
      }
      last = item;
    }
    for (const cell of cells) cell.text = cell.words.map((w) => w.text).join(' ');
    return {
      cells,
      page,
      y0: Math.min(...group.map((i) => i.y0)),
      y1: Math.max(...group.map((i) => i.y1)),
    };
  });
}

/** Lowest word confidence inside text[start, end) of a cell. */
export function confidence(cell: Cell, start: number, end: number): number {
  let offset = 0;
  let lowest = 100;
  for (const word of cell.words) {
    const wordEnd = offset + word.text.length;
    if (offset < end && wordEnd > start && /[\p{L}\p{N}]/u.test(word.text)) {
      lowest = Math.min(lowest, word.conf);
    }
    offset = wordEnd + 1;
  }
  return lowest;
}
