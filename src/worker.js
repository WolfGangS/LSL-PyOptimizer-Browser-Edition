// Web Worker hosting the Pyodide runtime, so optimizing never freezes the UI.
// Every asset is loaded from this site; no third-party requests are made.

import { loadPyodide } from './pyodide/pyodide.mjs';

const ready = (async () => {
  const base = new URL('./', import.meta.url);
  const [pyodide, bundle, runnerSrc] = await Promise.all([
    loadPyodide({ indexURL: new URL('pyodide/', base).href }),
    fetch(new URL('optimizer-files.json', base)).then((r) => r.json()),
    fetch(new URL('runner.py', base)).then((r) => r.text()),
  ]);

  const { FS } = pyodide;
  for (const [path, content] of Object.entries(bundle.files)) {
    const full = '/lslopt/' + path;
    FS.mkdirTree(full.slice(0, full.lastIndexOf('/')));
    FS.writeFile(full, content);
  }
  FS.writeFile('/runner.py', runnerSrc);

  pyodide.runPython('import sys; sys.path.insert(0, "/")');
  const runner = pyodide.pyimport('runner');
  return { pyodide, runner, bundle };
})();

ready.then(
  ({ pyodide, runner, bundle }) =>
    postMessage({
      type: 'ready',
      version: runner.version(),
      commit: bundle.commit,
      pyodideVersion: pyodide.version,
    }),
  (err) => postMessage({ type: 'fatal', error: String(err && err.stack || err) }),
);

onmessage = async ({ data }) => {
  if (data.type !== 'optimize') return;
  const started = performance.now();
  try {
    const { runner } = await ready;
    const result = runner.run(data.script, data.args);
    const [code, stdout, stderr] = result.toJs();
    result.destroy();
    postMessage({
      type: 'result',
      id: data.id,
      code,
      stdout,
      stderr,
      ms: performance.now() - started,
    });
  } catch (err) {
    postMessage({
      type: 'result',
      id: data.id,
      code: -1,
      stdout: '',
      stderr: String(err && err.message || err),
      ms: performance.now() - started,
    });
  }
};
