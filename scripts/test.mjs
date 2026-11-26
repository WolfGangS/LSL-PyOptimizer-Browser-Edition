// Smoke test: loads the *built* site's Pyodide + optimizer bundle in Node and
// runs a few scripts through runner.py, the same path the browser worker uses.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const build = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'build');
const { loadPyodide } = await import(pathToFileURL(path.join(build, 'pyodide', 'pyodide.mjs')).href);

const pyodide = await loadPyodide({ indexURL: path.join(build, 'pyodide') + path.sep });
const bundle = JSON.parse(fs.readFileSync(path.join(build, 'optimizer-files.json'), 'utf8'));
for (const [p, content] of Object.entries(bundle.files)) {
  const full = '/lslopt/' + p;
  pyodide.FS.mkdirTree(full.slice(0, full.lastIndexOf('/')));
  pyodide.FS.writeFile(full, content);
}
pyodide.FS.writeFile('/runner.py', fs.readFileSync(path.join(build, 'runner.py'), 'utf8'));
pyodide.runPython('import sys; sys.path.insert(0, "/")');
const runner = pyodide.pyimport('runner');

const run = (script, args = []) => {
  const r = runner.run(script, args);
  const [code, stdout, stderr] = r.toJs();
  r.destroy();
  return { code, stdout, stderr };
};

let failures = 0;
const test = (name, fn) => {
  try {
    fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    failures++;
    console.log(`FAIL ${name}\n${e.message}`);
  }
};

console.log(`LSL PyOptimizer ${runner.version()} on Pyodide ${pyodide.version}`);

test('constant folding', () => {
  const r = run('default{state_entry(){llOwnerSay((string)(1+2));}}');
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /llOwnerSay\("3"\)/);
});

test('float ops (ctypes c_float)', () => {
  const r = run('default{state_entry(){llOwnerSay((string)(1.5*3.0));}}');
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /"4\.500000"/);
});

test('shrinknames + dcr', () => {
  const r = run(
    'integer myVeryLongGlobal = 5; integer unused; f(integer p){llOwnerSay((string)p);}' +
      'default{touch_start(integer n){f(myVeryLongGlobal+n);}}',
    ['-O', 'clear,+optimize,+constfold,+dcr,+shrinknames'],
  );
  assert.equal(r.code, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /myVeryLongGlobal|unused/);
});

test('syntax error is reported on stderr', () => {
  const r = run('default{state_entry(){ integer x = ; }}');
  assert.equal(r.code, 1);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /\^/);
});

test('break/continue extension', () => {
  const r = run('default{state_entry(){integer i;for(i=0;i<5;i++){if(i==llGetUnixTime())break;}}}',
    ['-O', 'clear,+optimize,+constfold,+dcr,+breakcont']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /jump/);
});

test('header + timestamp', () => {
  const r = run('default{state_entry(){}}', ['--header', '--timestamp', '--avname=Tester']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^\/\/start_unprocessed_text/);
  assert.match(r.stdout, /\/\/ Generated on /);
  assert.match(r.stdout, /LSL PyOptimizer v.* - Tester/);
});

test('prettify', () => {
  const r = run('default{state_entry(){integer a=1+2;llOwnerSay((string)a);}}', ['--prettify']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /1 \+ 2/);
});

test('repeated runs are independent', () => {
  for (let i = 0; i < 3; i++) {
    const r = run('default{state_entry(){llOwnerSay((string)(2+2));}}');
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /"4"/);
  }
});

if (failures) {
  console.log(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log('\nall tests passed');
