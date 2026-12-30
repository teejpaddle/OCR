import { extract, isEmpty, nameFields, toText, type Field, type Result } from './extract';
import { readDocument, ReadError } from './read';

const app = document.querySelector<HTMLElement>('#app')!;
const status = document.querySelector<HTMLElement>('#status')!;

// The only state there is. It lives in this tab's memory and nowhere else.
let job: AbortController | undefined;

type Child = Node | string | false | undefined;
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c): c is Node | string => !!c));
  return node;
}

function show(...children: HTMLElement[]) {
  app.replaceChildren(...children);
}

function announce(message: string) {
  status.textContent = message;
}

// Upload

const picker = el('input', { type: 'file', accept: '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png' });
picker.className = 'hidden';
picker.tabIndex = -1;
picker.setAttribute('aria-label', 'Choose a document');
picker.addEventListener('change', () => {
  const file = picker.files?.[0];
  picker.value = ''; // forget the file, and allow choosing it again
  if (file) void read(file);
});
document.body.append(picker);

function showUpload(error?: string) {
  const drop = el('button', { type: 'button', className: 'drop', onclick: () => picker.click() },
    el('span', { className: 'drop-title' }, 'Choose a document'),
    el('span', { className: 'muted' }, 'or drop it here. PDF, JPG or PNG, up to 25 MB and 20 pages.'));
  show(
    el('h1', {}, 'Get the details out of a document'),
    el('p', { className: 'lead' }, 'Upload a medical or legal document to pull out names, dates, case numbers and contact details.'),
    drop,
    ...(error ? [el('p', { className: 'error', role: 'alert' }, error)] : []),
    el('p', { className: 'muted note' }, 'Your document is read on this device. It isn’t uploaded or saved.'),
  );
  return drop;
}

let dragDepth = 0;
const setDragging = (on: boolean) => document.body.classList.toggle('dragging', on);
addEventListener('dragenter', () => setDragging(++dragDepth > 0));
addEventListener('dragleave', () => setDragging(--dragDepth > 0));
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  setDragging(false);
  const files = e.dataTransfer?.files;
  if (!files?.length) return;
  if (files.length > 1) {
    clear();
    showUpload('Please drop one document at a time.');
  } else void read(files[0]!);
});

// Reading

async function read(file: File) {
  job?.abort();
  const current = (job = new AbortController());

  const message = el('p', { className: 'progress-label' }, 'Opening');
  const bar = el('progress', { max: 1, value: 0 });
  bar.setAttribute('aria-label', 'Reading progress');
  const cancel = el('button', { type: 'button', className: 'button', onclick: clear }, 'Cancel');
  show(el('section', { className: 'working' }, message, bar, cancel));
  cancel.focus();
  announce('Reading your document');

  try {
    const rows = await readDocument(file, (text, fraction) => {
      message.textContent = text;
      bar.value = fraction;
    }, current.signal);
    if (current.signal.aborted) return;
    showResult(extract(rows), rows.length > 0);
  } catch (error) {
    if (current.signal.aborted) return;
    if (!(error instanceof ReadError)) console.error(error);
    showUpload(error instanceof ReadError ? error.message : 'Something went wrong while reading this document. Try again.');
  }
}

function clear() {
  job?.abort();
  job = undefined;
  announce('Cleared');
  showUpload().focus();
}

// Results

function copyButton(text: string, label: string, caption = 'Copy', className = 'copy') {
  const button = el('button', { type: 'button', className }, caption);
  button.setAttribute('aria-label', label);
  let timer = 0;
  button.addEventListener('click', async () => {
    let done = 'Copied';
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      done = 'Couldn’t copy';
    }
    button.textContent = done;
    button.classList.add('done');
    announce(done);
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      button.textContent = caption;
      button.classList.remove('done');
    }, 1500);
  });
  return button;
}

const flag = () => el('span', { className: 'flag', title: 'This may not have been read correctly' }, 'Check this');

function fieldRow({ label, value, check }: Field) {
  return el('div', { className: 'row' },
    el('dt', {}, label),
    el('dd', {}, el('span', { className: 'value' }, value), check && flag()),
    copyButton(value, `Copy ${label}: ${value}`));
}

function group(title: string, ...children: Child[]) {
  return el('section', { className: 'group' }, el('h2', {}, title), ...children);
}

function showResult(result: Result, hasText: boolean) {
  const empty = isEmpty(result);
  const actions = el('div', { className: 'actions' },
    !empty && copyButton(toText(result), 'Copy all details', 'Copy all', 'button primary'),
    el('button', { type: 'button', className: 'button', onclick: () => picker.click() }, 'Upload new'),
    el('button', { type: 'button', className: 'button', onclick: clear }, 'Clear'));

  const heading = el('h1', { tabIndex: -1 }, empty ? 'No details found' : 'Document details');
  const sections: HTMLElement[] = [];

  if (empty) {
    sections.push(el('p', { className: 'lead' }, hasText
      ? 'The text was read, but nothing in it matched a name, date, case number or other known detail.'
      : 'No readable text was found. A sharper or better-lit copy may help.'));
  }
  if (result.people.length) {
    sections.push(group('People', ...result.people.map(({ role, name, check }) => {
      const parts = nameFields(name);
      const full = parts.map((p) => p.value).join(' ');
      return el('div', { className: 'person' },
        el('div', { className: 'person-head' },
          el('h3', {}, role), check && flag(), copyButton(full, `Copy ${role}: ${full}`)),
        el('dl', { className: 'parts' }, ...parts.map((p) =>
          el('div', {}, el('dt', {}, p.label), el('dd', {}, p.value)))));
    })));
  }
  for (const [title, fields] of [['Medical', result.medical], ['Legal', result.legal], ['Contact', result.contact]] as const) {
    if (fields.length) sections.push(group(title, el('dl', {}, ...fields.map(fieldRow))));
  }
  if (!empty) {
    sections.push(el('p', { className: 'muted note' }, 'Details are picked out automatically and some may be missing. Check them against the original.'));
  }

  show(el('header', { className: 'result-head' }, heading, actions), ...sections);
  heading.focus();
  announce(empty ? 'No details found' : 'Your document is ready');
  scrollTo(0, 0);
}

// Don't let the browser bring old results back with the Back button.
addEventListener('pagehide', () => {
  job?.abort();
  showUpload();
});

showUpload();
