"""Throwaway user directories for a script that starts the maker.

The app keeps recent projects, camera positions and shared sessions under the
XDG data directory. Run against the real one, a script leaves its scratch
projects in the owner's "recently opened" list and pushes theirs out.
`private-home.mjs` is the same for Node scripts.
"""
import atexit
import os
import shutil
import signal
import sys
import tempfile


def private_env(env):
    """`env` with its own XDG directories, removed when this process ends."""
    root = tempfile.mkdtemp(prefix="pixelrpg-home-")
    atexit.register(shutil.rmtree, root, ignore_errors=True)
    # A bare SIGTERM (from `timeout`) would skip both atexit and `finally`.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    dirs = {f"XDG_{kind}_HOME": os.path.join(root, kind.lower()) for kind in ("DATA", "CONFIG", "STATE", "CACHE")}
    for path in dirs.values():
        os.makedirs(path)
    # Without this a new project would still land in the real Documents folder.
    with open(os.path.join(dirs["XDG_CONFIG_HOME"], "user-dirs.dirs"), "w") as f:
        f.write('XDG_DOCUMENTS_DIR="%s"\n' % os.path.join(root, "documents"))
    # dconf writes through a daemon that ignores XDG_CONFIG_HOME.
    return {**env, **dirs, "GSETTINGS_BACKEND": "memory"}
