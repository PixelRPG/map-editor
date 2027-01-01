#!/usr/bin/env python3
"""Work through the maker on a weak computer and say where it stands still.

usage: scripts/bench/slow-maker.py [<checkout>] [example|starter|large] [--project FILE]
           [--quota 60] [--cores 18,19] [--rest 0.8] [--graphics] [--json FILE]

About a minute for one game. The maker and its screen get two cores and `--quota`
percent of ONE core together, 4 GB, and no graphics card: everything is drawn in
software. Needs `systemd-run --user` and `PIXELRPG_DISPLAY=<command>`, a program
that runs its arguments on a headless screen of mutter, 1366x768.
`<checkout>` has to be built; the game is a copy and the user directories are
thrown away.

What the numbers mean: this is no old laptop, and none was measured. A core here
is newer and has a bigger cache, a real one has at least weak graphics. They are
for comparing two builds in turns, and for finding what is slow beside the rest.

With `--graphics` this computer's graphics card draws, and what is left is the
maker's own share of the processor. A real old laptop lies between the two.

For each step, in ms:
  ready     until the maker says it is where the step leads
  calm      until nothing has held it up for 300 ms ("-": still busy at the end)
  worst     the longest time in which it answered nobody: no click, no key
  held      the sum of all such times over 100 ms
  cpu       what the maker computed until then, in all its threads. It swings the
            least on a shared machine.
and the memory after it (PSS, MB).

Nothing in the maker is measured from the inside: a question whose answer needs
the main loop (`org.gtk.Actions.Describe`) goes out every 10 ms.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SCREEN = (1366, 768)
# On the map also of the smallest game, with the drawer beside it and without.
MIDDLE = (600, 418)
CONTROL = 0xFFE3
LONG_LIST = 60
STEP_S = 25
CALM_S = 2.5
# The picture of a map gets sharp piece by piece after it is there.
SETTLED_S = 6


def arguments():
    parser = argparse.ArgumentParser()
    parser.add_argument("checkout", nargs="?", default=ROOT)
    parser.add_argument("game", nargs="?", default="example", choices=["example", "starter", "large"])
    parser.add_argument("--project")
    parser.add_argument("--quota", type=int, default=60)
    parser.add_argument("--cores", default="18,19")
    parser.add_argument("--rest", type=float, default=0.8)
    parser.add_argument("--graphics", action="store_true")
    parser.add_argument("--json")
    parser.add_argument("--inside", action="store_true", help=argparse.SUPPRESS)
    return parser.parse_args()


def on_a_slow_computer(options):
    """Start this script again, on a headless screen and inside the limits."""
    screen = os.environ.get("PIXELRPG_DISPLAY")
    if not screen:
        sys.exit("slow-maker: PIXELRPG_DISPLAY names no headless screen")
    registry = os.path.join(tempfile.mkdtemp(prefix="slow-maker-gst-"), "registry.bin")
    env = {**os.environ, "GST_REGISTRY": registry}
    if not options.graphics:
        env |= {"LIBGL_ALWAYS_SOFTWARE": "1", "GSK_RENDERER": "cairo"}
    # GStreamer looks through its plugins once per user, which takes seconds. Not in every round.
    subprocess.run(["gjs", "-c", "const { Gst } = imports.gi; Gst.init(null)"], env=env, check=True, capture_output=True)
    # A short period: with the usual 100 ms the maker would run at full speed, then not at all.
    limits = [f"CPUQuota={options.quota}%", "CPUQuotaPeriodSec=10ms", "MemoryMax=4G", "MemorySwapMax=0"]
    scope = ["systemd-run", "--user", "--scope", "-q", *(part for limit in limits for part in ("-p", limit))]
    command = [*scope, "--", "taskset", "-c", options.cores, "sh", "-c", f'exec {screen} "$@"', "sh", sys.executable, os.path.abspath(__file__), *sys.argv[1:], "--inside"]
    try:
        return subprocess.run(command, env=env).returncode
    finally:
        shutil.rmtree(os.path.dirname(registry), ignore_errors=True)


def project_of(options, folder):
    """A copy to write into, with somebody who has a long list of actions."""
    if options.project:
        source = os.path.dirname(os.path.abspath(options.project))
    elif options.game == "large":
        out = os.path.join(folder, "source")
        subprocess.run(["node", os.path.join(HERE, "make-large-map.mjs"), "--no-validate", "--out", out],
                       check=True, capture_output=True)
        source = out
    else:
        source = os.path.join(options.checkout, "games", {"example": "harvest", "starter": "blank-starter"}[options.game])
    copy = os.path.join(folder, "game")
    shutil.copytree(source, copy)
    path = os.path.join(copy, "game-project.json")
    with open(path, encoding="utf-8") as file:
        project = json.load(file)
    # A handful of kinds, as somebody would write them, not one row many times.
    steps = [{"id": f"step-{i}", **({"type": "show-text", "text": f"Line {i}"} if i % 3 else {"type": "wait", "ms": 100 + i})}
             for i in range(LONG_LIST)]
    project.setdefault("entityLibrary", []).append(
        {"id": "bench-long-list", "name": "Long list", "components": [{"type": "actions", "actions": steps}]})
    with open(path, "w", encoding="utf-8") as file:
        json.dump(project, file)
    return path, project


class Maker:
    """The app under test, driven over its Control interface."""

    def __init__(self, checkout, log, registry):
        from gi.repository import Gio, GLib

        sys.path.insert(0, os.path.dirname(HERE))
        from private_home import private_env

        self.Gio, self.GLib = Gio, GLib
        self.label = f"slow{os.getpid():x}"
        typelibs = subprocess.run(
            ["find", os.path.join(checkout, "node_modules"), "-type", "d", "-path", "*/prebuilds/linux-x64"],
            capture_output=True, text=True, check=True).stdout.split()
        env = {**private_env(os.environ), "GI_TYPELIB_PATH": ":".join(typelibs), "LD_LIBRARY_PATH": ":".join(typelibs),
               "PIXELRPG_INSTANCE": self.label, "PIXELRPG_CONTROL": "1", "GST_REGISTRY": registry}
        self.bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        self.started = time.monotonic()
        self.process = subprocess.Popen([os.path.join(checkout, "apps/maker-gjs/org.pixelrpg.maker")], env=env,
                                        stdout=log, stderr=subprocess.STDOUT)
        self.answers = []
        self.done = False
        threading.Thread(target=self._ask, daemon=True).start()

    def _call(self, path, interface, method, parameters=None, name=None, timeout=60_000):
        return self.bus.call_sync(name or f"org.pixelrpg.maker.{self.label}", path, interface, method, parameters, None,
                                  self.Gio.DBusCallFlags.NO_AUTO_START, timeout, None)

    def _ask(self):
        question = self.GLib.Variant("(s)", ("quit",))
        while not self.done:
            asked = time.monotonic()
            try:
                self._call(f"/org/pixelrpg/maker/{self.label}", "org.gtk.Actions", "Describe", question)
                self.answers.append((asked, time.monotonic()))
            except self.GLib.Error:
                pass
            time.sleep(0.01)

    def control(self, method, signature=None, *values):
        parameters = self.GLib.Variant(signature, values) if signature else None
        return self._call(f"/org/pixelrpg/maker/{self.label}/control", "org.pixelrpg.maker.Control", method, parameters).unpack()

    def status(self):
        try:
            return json.loads(self.control("GetStatus")[0])
        except self.GLib.Error:
            return {}

    def act(self, name, value=None):
        self.control("ActivateAction", "(sss)", "win", name, "" if value is None else json.dumps(value))

    def cpu(self):
        with open(f"/proc/{self.process.pid}/stat", encoding="utf-8") as file:
            fields = file.read().rsplit(")", 1)[1].split()
        return (int(fields[11]) + int(fields[12])) * 1000 / os.sysconf("SC_CLK_TCK")

    def memory(self):
        with open(f"/proc/{self.process.pid}/smaps_rollup", encoding="utf-8") as file:
            return next(int(line.split()[1]) for line in file if line.startswith("Pss:")) / 1024

    def held(self, since):
        """How long each question asked after `since` waited, the one still open too."""
        waits = [(asked, answered - asked) for asked, answered in list(self.answers) if answered > since]
        last = self.answers[-1][1] if self.answers else since
        return waits, time.monotonic() - max(last, since)

    def close(self):
        self.done = True
        self.process.terminate()
        try:
            self.process.wait(10)
        except subprocess.TimeoutExpired:
            self.process.kill()


class Pointer:
    """A mouse, through mutter's remote desktop."""

    def __init__(self, maker):
        self.maker = maker
        self.name = "org.gnome.Mutter.RemoteDesktop"
        self.session = maker._call("/org/gnome/Mutter/RemoteDesktop", self.name, "CreateSession", name=self.name).unpack()[0]
        self._send("Start")
        self.to(*MIDDLE)

    def _send(self, method, signature=None, *values):
        parameters = self.maker.GLib.Variant(signature, values) if signature else None
        self.maker._call(self.session, f"{self.name}.Session", method, parameters, name=self.name)

    def move(self, dx, dy):
        self._send("NotifyPointerMotionRelative", "(dd)", dx, dy)

    def to(self, x, y):
        # Absolute moves would need a recording of the screen; the corner is a place one knows.
        self.move(-5000, -5000)
        self.move(x, y)

    def button(self, down):
        self._send("NotifyPointerButton", "(ib)", 0x110, down)

    def zoom(self, turns):
        self.to(*MIDDLE)
        self._send("NotifyKeyboardKeysym", "(ub)", CONTROL, True)
        for turn in turns:
            self._send("NotifyPointerAxisDiscrete", "(ui)", 0, turn)
            time.sleep(0.1)
        self._send("NotifyKeyboardKeysym", "(ub)", CONTROL, False)

    def drag(self, moves, dx, dy, start=None):
        self.to(*(start or MIDDLE))
        time.sleep(0.1)
        self.button(True)
        # There and back, so what is under the pointer stays the same from step to step.
        for number in range(moves):
            time.sleep(0.016)
            way = 1 if number < moves / 2 else -1
            self.move(way * dx, way * dy)
        time.sleep(0.05)
        self.button(False)


class Round:
    """One walk through the maker, step by step."""

    def __init__(self, maker, rest):
        self.maker, self.rest, self.rows = maker, rest, []

    def step(self, name, do, ready=None, since=None):
        begun = since or time.monotonic()
        cpu = 0 if since else self.maker.cpu()
        do()
        end = time.monotonic() + STEP_S
        while ready and not ready(self.maker.status()):
            if time.monotonic() > end:
                raise SystemExit(f"slow-maker: '{name}' did not get there: {self.maker.status()}")
            time.sleep(0.05)
        there = time.monotonic()
        calm = None
        while time.monotonic() < there + CALM_S:
            time.sleep(0.05)
            waits, pending = self.maker.held(begun)
            disturbed = [asked + wait for asked, wait in waits if wait > 0.05]
            quiet_since = max([there, *disturbed])
            if pending < 0.05 and time.monotonic() - quiet_since > 0.3:
                calm = quiet_since
                break
        took = time.monotonic() - begun
        waits, pending = self.maker.held(begun)
        long = [wait * 1000 for _, wait in waits] + [pending * 1000]
        self.rows.append({
            "step": name,
            "ready": (there - begun) * 1000,
            "calm": (calm - begun) * 1000 if calm else None,
            "worst": max(long),
            "held": sum(wait for wait in long if wait > 100),
            "cpu": self.maker.cpu() - cpu,
            "share": (self.maker.cpu() - cpu) / took / 10,
            "memory": self.maker.memory(),
        })
        time.sleep(self.rest)

    def watch(self, name, seconds):
        """What the maker does while nobody does anything: its share of a core."""
        time.sleep(SETTLED_S)
        self.step(name, lambda: time.sleep(seconds))
        self.rows[-1]["idle"] = True


def walk(round_, project, path, tool):
    maker, rest = round_.maker, round_.rest
    step, act = round_.step, maker.act
    maps = [entry["id"] for entry in project["maps"]]
    first = project["startup"]["initialMapId"]
    # A game with one map changes between that and the World page only.
    other = next((id_ for id_ in maps if id_ != first), None)

    def on_map(id_):
        return lambda now: now.get("engineReady") and now.get("currentSceneId") == id_ and now.get("activeLayer") and now.get("view") != "world"

    step("start", lambda: None, lambda now: now.get("mapped"), since=maker.started)
    maker.control("PresentWindow")
    maker.control("ResizeWindow", "(ii)", *SCREEN)
    step("open the game", lambda: maker.control("OpenProject", "(s)", path), lambda now: now.get("sceneIds"))
    step("open the map", lambda: act("open-scene-by-id", first), on_map(first))
    act("dismiss-toasts")
    act("dismiss-coach-mark")
    round_.watch("map, nothing done", 2)

    pointer = Pointer(maker)
    step("pan the map", lambda: pointer.drag(60, -2, -1))
    step("zoom the map", lambda: [act("zoom-out") for _ in range(3)] + [act("zoom-in") for _ in range(3)])
    step("Brush page", lambda: act("sheet-page", "brush"))
    # The pencil may hold what is there already; the starter has nothing to erase.
    act("set-tool", tool)
    time.sleep(rest)
    for number in ("first", "second"):
        step(f"{number} dot", lambda: pointer.drag(1, 4, 0), lambda now: now.get("canUndo"))
        act("undo")
        time.sleep(rest)
    step("paint and save", lambda: [pointer.drag(30, 3 * way, way) for way in (1, -1, 1)] and time.sleep(1.5))
    act("set-tool", "select")

    step("Test", lambda: act("play"), lambda now: now.get("isPlaying"))
    step("back from Test", lambda: act("play"), lambda now: not now.get("isPlaying"))
    if other:
        step("another map", lambda: act("open-scene-by-id", other), on_map(other))
        for number in range(8):
            id_ = (first, other)[number % 2]
            act("open-scene-by-id", id_)
            deadline = time.monotonic() + STEP_S
            while not on_map(id_)(maker.status()) and time.monotonic() < deadline:
                time.sleep(0.1)
        step("the tenth map", lambda: act("open-scene-by-id", first), on_map(first))

    step("World page", lambda: act("back-to-atlas"), lambda now: now.get("view") == "world")
    round_.watch("World, nothing done", 2)
    step("pan the World", lambda: pointer.drag(60, -2, -1))
    step("zoom the World", lambda: pointer.zoom([1, 1, 1, -1, -1, -1]))
    step("Library", lambda: act("mode", "library"))
    step("Library, things", lambda: act("library-chip", "things"))
    step("a thing", lambda: act("open-object", project["entityLibrary"][0]["id"]))
    step(f"{LONG_LIST} actions", lambda: act("open-object", "bench-long-list"))
    step("Library, pictures", lambda: act("library-chip", "graphics"))
    step("Game page", lambda: act("mode", "game"))
    step("World again", lambda: act("mode", "world"))


def show(rows):
    print("| step | ready | calm | worst | held | cpu | memory |")
    print("|---|---|---|---|---|---|---|")
    for row in rows:
        calm = "-" if row["calm"] is None else f"{row['calm']:.0f}"
        share = f" ({row['share']:.0f} % of a core)" if "idle" in row else ""
        print(f"| {row['step']}{share} | {row['ready']:.0f} | {calm} | {row['worst']:.0f} | {row['held']:.0f} | {row['cpu']:.0f} | {row['memory']:.0f} |")


def main():
    options = arguments()
    options.checkout = os.path.abspath(options.checkout)
    if not options.inside:
        return on_a_slow_computer(options)
    folder = tempfile.mkdtemp(prefix="slow-maker-")
    log_path = os.path.join(folder, "app.log")
    maker = None
    try:
        path, project = project_of(options, folder)
        with open(log_path, "wb") as log:
            maker = Maker(options.checkout, log, os.environ["GST_REGISTRY"])
            round_ = Round(maker, options.rest)
            try:
                walk(round_, project, path, "pencil" if options.game == "starter" else "eraser")
            finally:
                show(round_.rows)
        rows = round_.rows
        if options.json:
            with open(options.json, "w", encoding="utf-8") as file:
                json.dump(rows, file, indent=1)
        return 0
    except BaseException:
        if os.path.exists(log_path):
            with open(log_path, encoding="utf-8", errors="replace") as log:
                print(log.read()[-3000:], file=sys.stderr)
        raise
    finally:
        if maker:
            maker.close()
        shutil.rmtree(folder, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
