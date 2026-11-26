# LSL PyOptimizer - Browser Edition

**[▶ Try it now](https://lsl-optimize.wlf.io/)**

A single static web page that runs [LSL PyOptimizer](https://github.com/Sei-Lisa/LSL-PyOptimizer)
entirely in the browser. The optimizer's Python code runs unmodified on
[Pyodide](https://pyodide.org/) (CPython compiled to WebAssembly) inside a Web Worker.
Everything is self-hosted: after the initial page load no further requests are made,
and scripts never leave the user's machine.

## Building

```sh
git submodule update --init   # fetch LSL-PyOptimizer
npm install                   # fetch the pinned Pyodide runtime
npm run build                 # produce ./build
npm test                      # run the built bundle through Pyodide in Node
npm run serve                 # preview at http://localhost:8000
```

`build/` is a plain static site (about 16 MB, mostly the Python runtime) that can be
published as-is to GitHub Pages or any static host.

The build downloads the latest official LSL TextMate grammar from
[secondlife/lsl-definitions](https://github.com/secondlife/lsl-definitions) and bundles it
into the page. If the download fails, the last downloaded copy in `.cache/` is used.

## How it works

| File | Role |
| --- | --- |
| `src/index.html`, `src/style.css`, `src/app.js` | UI; turns the selected options into a normal LSL PyOptimizer command line |
| `src/editor.js` | CodeMirror 6 editors for the script and the result |
| `src/lsl-language.js` | LSL highlighting: the TextMate grammar run by `vscode-textmate` + Oniguruma (WASM), adapted to a CodeMirror `StreamLanguage` |
| `src/worker.js` | Loads Pyodide and the optimizer sources into Pyodide's in-memory filesystem |
| `src/runner.py` | Calls the optimizer's own `main.main(argv)` and captures stdout/stderr |
| `src/sw.js` | Service worker template: caches every asset so repeat visits load without the network; the build fills in a content-hash manifest |
| `scripts/build.mjs` | Fetches the grammar, bundles the UI with esbuild, copies the worker and Pyodide core files, and bundles the optimizer's `.py`/`.txt` files into `optimizer-files.json` |

After the first visit, a service worker serves every file (including the Python runtime)
from Cache Storage, so repeat visits make no network requests. Each build gets a new
`sw.js`; browsers install it in the background, download only the files whose hash
changed, and the page offers a reload.

The optimizer is pulled in as the `LSL-PyOptimizer` git submodule; updating it and
rebuilding is all that's needed to ship a new optimizer version.

## License

GNU General Public License v3.0 or later, same as LSL PyOptimizer. See [LICENSE](LICENSE).
