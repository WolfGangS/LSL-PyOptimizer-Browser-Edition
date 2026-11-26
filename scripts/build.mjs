// Builds the static site into ./build:
//   - bundles the UI (CodeMirror + TextMate highlighting) with esbuild
//   - downloads the official LSL TextMate grammar and bundles it in
//   - copies the worker, the Python bridge and the Oniguruma regex WASM
//   - copies the Pyodide core runtime from node_modules (self-hosted, no CDN)
//   - bundles LSL-PyOptimizer's sources + data files into optimizer-files.json

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import * as esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'build');
const optDir = path.join(root, 'LSL-PyOptimizer');
const pyodideDir = path.join(root, 'node_modules', 'pyodide');
const cacheDir = path.join(root, '.cache');

const GRAMMAR_URL =
  'https://raw.githubusercontent.com/secondlife/lsl-definitions/refs/heads/main/generated/syntax/lsl.tmLanguage.json';

if (!fs.existsSync(path.join(optDir, 'main.py'))) {
  throw new Error('LSL-PyOptimizer submodule missing: run `git submodule update --init`');
}
if (!fs.existsSync(pyodideDir)) {
  throw new Error('Pyodide missing: run `npm install`');
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

// 1. LSL TextMate grammar. Always fetch the latest; fall back to the last
//    downloaded copy if offline.
const grammarFile = path.join(cacheDir, 'lsl.tmLanguage.json');
fs.mkdirSync(cacheDir, { recursive: true });
try {
  const res = await fetch(GRAMMAR_URL);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  const grammar = JSON.parse(text);
  if (grammar.scopeName !== 'source.lsl') throw new Error(`unexpected scopeName ${grammar.scopeName}`);
  fs.writeFileSync(grammarFile, text);
} catch (e) {
  if (!fs.existsSync(grammarFile)) {
    throw new Error(`Could not download the LSL grammar from ${GRAMMAR_URL}: ${e.message}`);
  }
  console.warn(`warning: could not download the LSL grammar (${e.message}); using cached copy`);
}

// 2. Site: static files, then the bundled UI script.
for (const f of ['index.html', 'style.css', 'worker.js', 'runner.py']) {
  fs.copyFileSync(path.join(root, 'src', f), path.join(out, f));
}
fs.copyFileSync(
  path.join(root, 'node_modules', 'vscode-oniguruma', 'release', 'onig.wasm'),
  path.join(out, 'onig.wasm'),
);
await esbuild.build({
  entryPoints: [path.join(root, 'src', 'app.js')],
  outfile: path.join(out, 'app.js'),
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  sourcemap: true,
  legalComments: 'linked',
  alias: { 'lsl-grammar': grammarFile },
  loader: { '.json': 'text' },
  logLevel: 'warning',
});
fs.copyFileSync(path.join(root, 'LICENSE'), path.join(out, 'LICENSE.txt'));
fs.writeFileSync(path.join(out, '.nojekyll'), '');

// 3. Pyodide core runtime (only what loadPyodide needs; no extra packages).
const pyOut = path.join(out, 'pyodide');
fs.mkdirSync(pyOut);
for (const f of [
  'pyodide.mjs',
  'pyodide.asm.mjs',
  'pyodide.asm.wasm',
  'python_stdlib.zip',
  'pyodide-lock.json',
]) {
  fs.copyFileSync(path.join(pyodideDir, f), path.join(pyOut, f));
}
const pyodideVersion = JSON.parse(
  fs.readFileSync(path.join(pyodideDir, 'package.json'), 'utf8'),
).version;

// 4. LSL-PyOptimizer sources, unmodified.
const files = {};
const add = (rel) => {
  files[rel] = fs.readFileSync(path.join(optDir, rel), 'utf8');
};
for (const f of ['main.py', 'strutil.py', 'builtins.txt', 'fndata.txt', 'COPYING']) add(f);
for (const f of fs.readdirSync(path.join(optDir, 'lslopt')).sort()) {
  if (f.endsWith('.py')) add(`lslopt/${f}`);
}

let commit = null;
try {
  commit = execFileSync('git', ['-C', optDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
} catch {
  // not a git checkout; leave commit unknown
}

fs.writeFileSync(
  path.join(out, 'optimizer-files.json'),
  JSON.stringify({ commit, pyodideVersion, files }),
);

const size = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).reduce(
    (n, e) => n + (e.isDirectory() ? size(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).size),
    0,
  );
console.log(
  `Built ${path.relative(root, out)}/ (${(size(out) / 1048576).toFixed(1)} MB) — ` +
    `Pyodide ${pyodideVersion}, LSL-PyOptimizer ${commit ? commit.slice(0, 7) : 'unknown'}, ` +
    `${Object.keys(files).length} optimizer files`,
);
