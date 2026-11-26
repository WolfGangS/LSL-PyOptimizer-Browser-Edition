# Thin bridge between the web page and LSL PyOptimizer's own main().
#
# Nothing here reimplements the optimizer: the script is written to the
# in-memory filesystem and main.main() is invoked with a regular command
# line, exactly as if it were run from a terminal. stdout/stderr are
# captured and handed back to JavaScript.
#
# This file is part of LSL PyOptimizer - Browser Edition, licensed under the
# GNU General Public License version 3 or (at your option) any later version.

import contextlib
import io
import os
import sys

OPTIMIZER_DIR = '/lslopt'
WORK_DIR = '/work'
SCRIPT_NAME = 'script.lsl'

if OPTIMIZER_DIR not in sys.path:
    sys.path.insert(0, OPTIMIZER_DIR)
os.makedirs(WORK_DIR, exist_ok=True)

import main as lslopt_main  # noqa: E402  (LSL-PyOptimizer/main.py)


def version():
    return lslopt_main.VERSION


def run(script, args):
    """Run the optimizer on `script` with the given CLI arguments.

    Returns a (exit_code, stdout, stderr) tuple.
    """
    os.chdir(WORK_DIR)
    with open(SCRIPT_NAME, 'w', encoding='utf-8', newline='') as f:
        f.write(script)

    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        try:
            rc = lslopt_main.main(['main.py'] + list(args) + [SCRIPT_NAME])
        except SystemExit as e:
            rc = e.code
        except BaseException as e:  # never let an exception kill the worker
            err.write('%s: %s\n' % (e.__class__.__name__, e))
            rc = 1
    return (rc or 0, out.getvalue(), err.getvalue())
