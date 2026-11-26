// UI for LSL PyOptimizer - Browser Edition. All optimization happens in worker.js;
// this file only builds the option UI and turns it into a command line.

import { createEditor } from './editor.js';

// --- Option definitions --------------------------------------------------
// `flag` names are LSL PyOptimizer's own -O option names (see main.py).
// Defaults follow the original LSL PyOptimizer online service.

const GROUPS = [
  {
    title: 'Optimization',
    options: [
      { flag: 'optimize', name: 'Enable optimizations', def: true,
        desc: 'Run the optimizer at all. When off, the script is only parsed and re-emitted.' },
      { flag: 'shrinknames', name: 'Reduce identifier length', def: true, parent: 'optimize',
        desc: 'Shorten global, function, state and parameter names ("minify"). Big savings in long scripts, but makes the output hard to read.' },
      { flag: 'constfold', name: 'Constant folding', def: true, parent: 'optimize',
        desc: 'Resolve constant expressions to their value and simplify statements (e.g. remove a while loop whose condition is always false).' },
      { flag: 'addstrings', name: 'Concatenate constant strings', def: false, parent: 'constfold',
        desc: 'Join constant strings when possible. Can be counter-productive when strings share a common part.' },
      { flag: 'listlength', name: 'llGetListLength(l) → (l != [])', def: true, parent: 'constfold',
        desc: 'Replace llGetListLength calls with the shorter list comparison.' },
      { flag: 'ifelseswap', name: 'Swap if/else when shorter', def: true, parent: 'constfold',
        desc: 'Negate the condition and swap branches when that produces shorter code.' },
      { flag: 'listadd', name: 'Convert lists into additions', def: true, parent: 'optimize',
        desc: 'Transform [a, b, c] into (list)a + b + c when possible.' },
      { flag: 'dcr', name: 'Dead code removal', def: true, parent: 'optimize',
        desc: 'Remove unused variables, functions and states, and statements that never execute.' },
      { flag: 'optsigns', name: 'Optimize signs', def: true, parent: 'optimize',
        desc: 'Save a byte on negative constants by wrapping them in a same-type cast.' },
      { flag: 'optfloats', name: 'Optimize floats without decimals', def: true, parent: 'optimize',
        desc: 'Write integral floats as integers (saves 3 bytes each).' },
    ],
  },
  {
    title: 'Syntax extensions',
    options: [
      { flag: 'breakcont', name: 'break and continue', def: false,
        desc: 'Allow break/continue in loops, with an optional loop count. Makes them reserved words.' },
      { flag: 'extendedglobalexpr', name: 'Expressions in globals', def: false,
        desc: 'Allow globals like float PI_BY_FOUR = PI / 4; as long as they resolve to a constant. Needs constant folding.' },
      { flag: 'allowkeyconcat', name: 'String + key concatenation', def: false,
        desc: 'Allow adding strings and keys without a typecast (result is a string).' },
      { flag: 'extendedtypecast', name: 'Extended typecasts', def: false,
        desc: 'Allow unary prefix expressions after a cast, e.g. (list)!x or (string)(integer)x.' },
      { flag: 'extendedassignment', name: 'Extended assignments', def: false,
        desc: 'Allow |=, &=, ^=, <<= and >>=.' },
      { flag: 'allowmultistrings', name: 'C-style string juxtaposition', def: false,
        desc: '"ab" "cd" means "abcd" (constant strings only).' },
      { flag: 'enableswitch', name: 'switch statements', def: false,
        desc: 'C-style switch (Firestorm preprocessor compatible). The operand may be evaluated more than once.' },
      { flag: 'errmissingdefault', name: 'Error on missing default label', def: false, parent: 'enableswitch',
        desc: 'Emit an error when a switch has no default: label.' },
      { flag: 'lazylists', name: 'Lazy lists', def: false,
        desc: 'Firestorm-style mylist[3] = 5; assignment and (integer)mylist[2] reads. Adds a helper function.' },
      { flag: 'funcoverride', name: 'Function override', def: false,
        desc: 'A later function with the same name replaces the earlier one instead of erroring (Firestorm compatible).' },
      { flag: 'duplabels', name: 'Allow duplicate labels', def: false,
        desc: 'Rename scope-protected duplicate labels so the server accepts them.' },
      { flag: 'inline', name: 'Manual function inlining', def: false, experimental: true,
        desc: 'Add inline after a function\'s parameter list to expand it like a macro.' },
    ],
  },
  {
    title: 'Output',
    options: [
      { arg: '--prettify', id: 'prettify', name: 'Prettify only', def: false,
        desc: 'Reformat the script without optimizing. Disables every optimization and syntax option and keeps all constants verbatim.' },
      { arg: '--header', id: 'header', name: 'Add the original script as a header', def: false,
        desc: 'Firestorm preprocessor format: save with the preprocessor off, then turn it on to see the original in the main tab.' },
      { text: '--avname', id: 'avname', name: 'Avatar name for the header', def: '', parent: 'header',
        placeholder: 'optional', desc: 'Appended to the program version line in the header.' },
      { arg: '--timestamp', id: 'timestamp', name: 'Add a timestamp', def: false,
        desc: 'Add the generation time (UTC) as a comment.' },
      { text: '--blacklist', id: 'blacklist', name: 'Constants to keep verbatim', def: 'NAK,JSON_*',
        placeholder: 'NAK,JSON_*', desc: 'Comma-separated names (wildcards * and ? allowed) that will not be expanded to their values.' },
    ],
  },
  {
    title: 'Miscellaneous',
    options: [
      { flag: 'warntabs', name: 'Warn about tabs', def: true,
        desc: 'Warn when a string or function result contains a tab, which can\'t be pasted into the viewer.' },
      { flag: 'foldtabs', name: 'Fold expressions producing tabs', def: false,
        desc: 'Expand functions like llUnescapeURL("%09") even though the result may not paste cleanly.' },
      { flag: 'processpre', name: 'Process #pragma / #line', def: true,
        desc: 'Honor #pragma and #line directives in the source (macros are not expanded).' },
      { flag: 'explicitcast', name: 'Explicit casts', def: false,
        desc: 'Make implicit casts explicit. Mostly useful to see where automatic casts happen.' },
    ],
  },
];

const ALL = GROUPS.flatMap((g) => g.options);
const keyOf = (o) => o.flag || o.id;
const byKey = new Map(ALL.map((o) => [keyOf(o), o]));
const OPTIMIZER_FLAGS = ALL.filter((o) => o.flag);

// --- Persistence ---------------------------------------------------------

const STORE_OPTIONS = 'lslopt-online:options';
const STORE_SCRIPT = 'lslopt-online:script';
const storage = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

function loadState() {
  const state = Object.fromEntries(ALL.map((o) => [keyOf(o), o.def]));
  try {
    const saved = JSON.parse(storage.get(STORE_OPTIONS) || '{}');
    for (const [k, v] of Object.entries(saved)) {
      if (byKey.has(k) && typeof v === typeof byKey.get(k).def) state[k] = v;
    }
  } catch { /* ignore */ }
  return state;
}

let state = loadState();

// --- Rendering options ---------------------------------------------------

const $ = (id) => document.getElementById(id);
const inputs = new Map();

function depth(o) {
  let d = 0;
  for (let p = o.parent; p; p = byKey.get(p).parent) d++;
  return d;
}

function renderOptions() {
  const root = $('option-groups');
  root.textContent = '';
  for (const group of GROUPS) {
    const g = document.createElement('div');
    g.className = 'option-group';
    const h = document.createElement('h3');
    h.textContent = group.title;
    g.append(h);

    for (const o of group.options) {
      const key = keyOf(o);
      const row = document.createElement('div');
      const d = depth(o);
      row.className = 'opt' + (d === 1 ? ' child' : d >= 2 ? ' grandchild' : '') + (o.text ? ' text' : '');
      row.dataset.key = key;

      const label = document.createElement('label');
      const input = document.createElement('input');
      input.id = 'opt-' + key;
      label.htmlFor = input.id;

      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = o.name + (o.experimental ? ' (experimental)' : '');
      const desc = document.createElement('span');
      desc.className = 'desc';
      desc.textContent = o.desc;

      if (o.text) {
        input.type = 'text';
        input.spellcheck = false;
        input.placeholder = o.placeholder || '';
        input.value = state[key];
        input.addEventListener('input', () => { state[key] = input.value; changed(); });
        label.append(name, desc, input);
      } else {
        input.type = 'checkbox';
        input.checked = state[key];
        input.addEventListener('change', () => { state[key] = input.checked; changed(); });
        label.append(input, name, desc);
      }
      row.append(label);
      g.append(row);
      inputs.set(key, { input, row, o });
    }
    root.append(g);
  }
  refreshOptions();
}

function isEnabled(o) {
  if (state.prettify && o.flag) return false;
  for (let p = o.parent; p; p = byKey.get(p).parent) if (!state[p]) return false;
  return true;
}

function refreshOptions() {
  for (const { input, row, o } of inputs.values()) {
    const on = isEnabled(o);
    input.disabled = !on;
    row.classList.toggle('disabled', !on);
  }
  $('cmdline').textContent = 'python main.py ' + buildArgs().map(shellQuote).join(' ') + ' script.lsl';
}

function changed() {
  storage.set(STORE_OPTIONS, JSON.stringify(state));
  refreshOptions();
}

// --- Command line --------------------------------------------------------

function buildArgs() {
  const args = [];
  if (state.prettify) {
    args.push('--prettify');
  } else {
    // Start from a clean slate so the result doesn't depend on main.py's
    // built-in defaults; then list every active option explicitly.
    const on = OPTIMIZER_FLAGS.filter((o) => state[o.flag] && isEnabled(o)).map((o) => o.flag);
    args.push('-O', ['clear', ...on.map((f) => '+' + f)].join(','));
    args.push('--blacklist=' + state.blacklist.replace(/\s+/g, ''));
  }
  if (state.header) {
    args.push('--header');
    if (state.avname.trim()) args.push('--avname=' + state.avname.trim());
  }
  if (state.timestamp) args.push('--timestamp');
  return args;
}

function shellQuote(s) {
  return /^[\w@%+=:,./-]+$/.test(s) ? s : "'" + s.replace(/'/g, "'\\''") + "'";
}

// --- Worker / run --------------------------------------------------------

const input = createEditor($('input'), {
  doc: storage.get(STORE_SCRIPT) ?? '',
  placeholder: 'Paste your LSL script here, then press Optimize (Ctrl+Enter).',
  onChange: scriptChanged,
  onRun: optimize,
});
const output = createEditor($('output'), {
  readOnly: true,
  placeholder: 'The optimized script will appear here.',
  onRun: optimize,
});
input.view.contentDOM.setAttribute('aria-labelledby', 'input-label');
output.view.contentDOM.setAttribute('aria-labelledby', 'output-label');

// Resizing either editor resizes the other to match, and the height is
// remembered for the next visit.
const STORE_HEIGHT = 'lslopt-online:editor-height';
{
  const boxes = [$('input'), $('output')];
  const saved = parseInt(storage.get(STORE_HEIGHT), 10);
  if (saved > 0) for (const b of boxes) b.style.height = saved + 'px';

  let saveTimer;
  const sync = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const h = target.offsetHeight;
      for (const other of boxes) {
        if (other !== target && other.offsetHeight !== h) other.style.height = h + 'px';
      }
      // Only persist sizes the user chose by dragging (inline style set).
      if (target.style.height) {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => storage.set(STORE_HEIGHT, String(h)), 300);
      }
    }
  });
  for (const b of boxes) sync.observe(b);
}
const btn = $('optimize');
let ready = false;
let busy = false;
let lastId = 0;

function setStatus(kind, text) {
  $('status').className = 'status ' + kind;
  $('status-text').textContent = text;
}

const worker = new Worker(new URL('worker.js', import.meta.url), { type: 'module' });
const loadStart = performance.now();

worker.onmessage = ({ data }) => {
  if (data.type === 'ready') {
    ready = true;
    btn.disabled = false;
    $('opt-version').textContent = 'v' + data.version +
      (data.commit ? ` (${data.commit.slice(0, 7)})` : '');
    $('pyodide-version').textContent = data.pyodideVersion;
    setStatus('ready', `Ready (loaded in ${((performance.now() - loadStart) / 1000).toFixed(1)} s)`);
    registerServiceWorker();
  } else if (data.type === 'fatal') {
    setStatus('error', 'Failed to load the Python runtime');
    showMessages('error', 'Could not start the optimizer', data.error);
  } else if (data.type === 'result' && data.id === lastId) {
    busy = false;
    btn.disabled = false;
    handleResult(data);
  }
};
worker.onerror = (e) => {
  setStatus('error', 'Worker error');
  showMessages('error', 'Could not start the optimizer', e.message || String(e));
};

// --- Offline cache --------------------------------------------------------
// sw.js keeps every asset in Cache Storage so repeat visits skip the network.
// It's registered only once the runtime has loaded, so on a first visit its
// install step revalidates files already in the HTTP cache instead of
// competing with the page for bandwidth.

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  // A controller change while one was already in charge means a new
  // deploy finished installing in the background.
  let hadController = !!sw.controller;
  sw.addEventListener('controllerchange', () => {
    if (hadController) $('update').hidden = false;
    hadController = true;
  });
  sw.register('sw.js', { updateViaCache: 'none' }).catch((err) => {
    console.warn('Service worker registration failed:', err);
  });
}

$('update-reload').addEventListener('click', () => location.reload());

function optimize() {
  if (!ready || busy) return;
  busy = true;
  btn.disabled = true;
  setStatus('busy', 'Optimizing…');
  worker.postMessage({ type: 'optimize', id: ++lastId, script: input.value, args: buildArgs() });
}

function handleResult({ code, stdout, stderr, ms }) {
  const ok = code === 0;
  if (ok) {
    output.value = stdout;
    setStatus('ready', `Done in ${ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(2) + ' s'}`);
  } else {
    output.value = '';
    setStatus('error', 'Optimization failed');
  }
  updateMeta();
  $('copy-output').disabled = $('download-output').disabled = !output.value;
  const msg = stderr.trimEnd();
  if (!ok) {
    showMessages('error', 'Error', msg || `Exited with code ${code}`);
    // Parse errors look like "(Line 12 char 5): ERROR: ..."; jump there.
    const m = /\(Line (\d+) char (\d+)\)/.exec(msg);
    if (m) input.goTo(+m[1], +m[2]);
  }
  else if (msg) showMessages('warn', 'Warnings', msg);
  else $('messages').hidden = true;
}

function showMessages(kind, title, body) {
  const box = $('messages');
  box.hidden = false;
  box.classList.toggle('error', kind === 'error');
  $('messages-title').textContent = title;
  $('messages-body').textContent = body;
  box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// --- Editor helpers ------------------------------------------------------

const utf8 = new TextEncoder();
function describe(text) {
  if (!text) return '';
  const lines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
  return `${lines.toLocaleString()} lines · ${utf8.encode(text).length.toLocaleString()} bytes`;
}

function updateMeta() {
  $('input-meta').textContent = describe(input.value);
  const inLen = utf8.encode(input.value).length;
  const outLen = utf8.encode(output.value).length;
  let m = describe(output.value);
  if (m && inLen) {
    const pct = Math.round((1 - outLen / inLen) * 100);
    if (pct > 0) m += ` · ${pct}% smaller source`;
  }
  $('output-meta').textContent = m;
}

let saveTimer;
function scriptChanged(text) {
  updateMeta();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => storage.set(STORE_SCRIPT, text), 300);
}

// Ctrl+Enter anywhere on the page (the editors handle it themselves).
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.defaultPrevented) {
    e.preventDefault();
    optimize();
  }
});

btn.addEventListener('click', optimize);

$('clear-input').addEventListener('click', () => {
  input.value = '';
  input.focus();
});

$('copy-output').addEventListener('click', async (e) => {
  const b = e.currentTarget;
  try {
    await navigator.clipboard.writeText(output.value);
    b.textContent = 'Copied';
  } catch {
    b.textContent = 'Copy failed';
  }
  setTimeout(() => { b.textContent = 'Copy'; }, 1200);
});

$('download-output').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([output.value], { type: 'text/plain' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'optimized.lsl' });
  a.click();
  URL.revokeObjectURL(url);
});

$('reset-options').addEventListener('click', () => {
  state = Object.fromEntries(ALL.map((o) => [keyOf(o), o.def]));
  for (const [key, { input: el, o }] of inputs) {
    if (o.text) el.value = state[key]; else el.checked = state[key];
  }
  changed();
});

renderOptions();
updateMeta();
