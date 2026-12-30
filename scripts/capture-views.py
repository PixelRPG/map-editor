#!/usr/bin/env python3
"""Capture every top-level view of the maker at desktop/tablet/phone sizes.

usage: capture-views.py <checkout> <outdir> [project.json] [--lang CODE] [--only ID,ID]

--lang CODE   run the app with LANGUAGE=CODE, write to <outdir>/<CODE>/<tier>/
--only IDS    capture just these shot ids (file stems, e.g. 07-map-editor)

Drives a dedicated app instance over the org.pixelrpg.maker.Control D-Bus
interface (PIXELRPG_INSTANCE=shots), so it never touches a running editor, and with
throwaway XDG directories, so it never touches the real app data.
Must run inside a headless session (a nested compositor or Xvfb at 1920x1200
or larger), otherwise the window opens on the real desktop and steals focus:

  mkdir -p /tmp/shots && <headless-wrapper> -- \
      python3 scripts/capture-views.py "$PWD" /tmp/shots
"""
import argparse, ast, json, os, re, shutil, subprocess, sys, tempfile, time

from private_home import private_env

# Shots of the per-tier process (01-11) and of the terrain process (12-14).
TIER_SHOTS = ["01-welcome", "02-world-atlas", "02b-world-selected", "02c-world-sidebar", "02d-world-sidebar-hidden",
              "03-library-characters", "03b-cast-cell-menu", "04-library-things",
              "05-library-graphics-fullview", "06-game", "06b-game-rules", "06c-game-look", "07-map-editor",
              "07-map-editor-zoom-0.75", "07-map-editor-zoom-0.3",
              "08-map-editor-inspector-toggled", "09-map-editor-fullview", "10-playing", "11-together"]
TERRAIN_SHOTS = ["12-tileset-detail", "13-terrain-dialog", "14-terrain-find"]
CREDIT_SHOTS = ["15-game-credits", "15b-credit-dialog"]
SHELF_SHOTS = ["16-starter-shelf", "16b-starter-empty"]
LIVE_SHOTS = ["17-pack-added", "17b-pack-credit", "17c-pack-twice"]
GFX_SHOTS = ["19-graphics-empty", "19b-graphics-pack-added"]
ADDGFX_SHOTS = ["19c-add-graphics", "19d-add-graphics-added"]
DEPTH_SHOTS = ["08b-placement-depth"]
NEWGAME_SHOTS = ["20-new-game-opened", "21-new-game-painted", "22-coach-brush", "23-coach-play", "24-second-new-game"]
LANG_SHOTS = ["25-game-languages", "25b-inspector-language-toggle"]
FLAG_SHOTS = ["26-flag-picker", "26b-flag-picker-open", "26c-flag-new"]
COND_SHOTS = ["27-condition-editor", "27b-change-counter"]
USAGE_SHOTS = ["28-game-flags", "28b-flag-usages-open", "28c-flag-usage-opened"]
MEMORY_SHOTS = ["29-game-memory", "29b-game-memory-edited", "29c-game-memory-chest"]
BEHAVIOUR_SHOTS = ["30-behaviour-detail", "30b-route-overlay", "30c-route-hidden-in-run", "30d-new-thing-templates", "30e-new-thing-name"]
PICKER_SHOTS = ["33-sound-row", "33b-sound-picker", "33c-item-sound", "33d-weapon-sound"]
MUSIC_SHOTS = ["34-music-row", "34b-music-picker", "34c-music-cleared", "34d-music-undone"]
ITEM_SHOTS = ["31-items-empty", "31b-items-list", "31c-item-dialog", "31d-item-used", "31e-item-picker"]
ECONOMY_SHOTS = ["33-shop-inspector", "33b-inn-inspector", "33c-shop-line-open", "34-shop-prompt", "34b-inn-prompt"]
SOUND_SHOTS = ["32-sound-prefs", "32b-sound-prefs-muted"]
NEWMAP_SHOTS = ["18-new-map-dialog", "18b-new-map-created", "18c-new-map-shelf"]
BLOCK_SHOTS = ["35-if-row", "35b-repeat-row", "35c-stop-row", "35d-add-menu"]
PAGE_SHOTS = ["36-block-list", "36b-branch-page", "36c-answer-page", "36d-item-use-page"]
CHOOSER_SHOTS = ["37-add-action-list", "37b-add-action-list-end", "37c-add-action-answer", "37d-add-action-answer-end"]
ROUTINE_SHOTS = ["38-routines-empty", "38b-routines-list", "38c-routine-page", "38d-routine-card", "38e-routine-picker"]
LOOK_SHOTS = ["39-look-card-thing", "39b-look-picker", "39c-look-card-place", "39d-look-card-missing"]
SKIP_SHOTS = ["40-skip-control", "40b-skip-done"]
WALK_SHOTS = ["41-walk-card", "41b-walk-steps", "41c-walk-steps-empty", "41d-walk-card-warning"]
ZONE_SHOTS = ["42-zones-empty", "42b-zones-page"]

ap = argparse.ArgumentParser()
ap.add_argument("checkout")
ap.add_argument("outdir")
ap.add_argument("project", nargs="?")
ap.add_argument("--lang")
ap.add_argument("--only")
args = ap.parse_args()
CO, OUT = args.checkout, args.outdir
ONLY = set(args.only.split(",")) if args.only else None
ALL_SHOTS = TIER_SHOTS + TERRAIN_SHOTS + CREDIT_SHOTS + SHELF_SHOTS + LIVE_SHOTS + GFX_SHOTS + ADDGFX_SHOTS + NEWMAP_SHOTS + DEPTH_SHOTS + NEWGAME_SHOTS + LANG_SHOTS + FLAG_SHOTS + COND_SHOTS + USAGE_SHOTS + MEMORY_SHOTS + BEHAVIOUR_SHOTS + ITEM_SHOTS + ECONOMY_SHOTS + SOUND_SHOTS + PICKER_SHOTS + MUSIC_SHOTS + BLOCK_SHOTS + PAGE_SHOTS + CHOOSER_SHOTS + ROUTINE_SHOTS + LOOK_SHOTS + SKIP_SHOTS + WALK_SHOTS + ZONE_SHOTS
if ONLY and ONLY - set(ALL_SHOTS):
    ap.error("unknown shot id(s) %s; valid: %s" % (", ".join(sorted(ONLY - set(ALL_SHOTS))), ", ".join(ALL_SHOTS)))
if args.lang:
    OUT = os.path.join(OUT, args.lang)
LABEL = "shots"
BIN = os.path.join(CO, "apps/maker-gjs/org.pixelrpg.maker")
EXAMPLE = os.path.join(CO, "games/harvest")
STARTER = os.path.join(CO, "games/blank-starter/game-project.json")
PROJECT = args.project or os.path.join(EXAMPLE, "game-project.json")
# The first map of the example.
MAP = "garden"
gip = subprocess.run(["find", os.path.join(CO, "node_modules"), "-type", "d", "-path", "*/prebuilds/linux-x64"],
                     capture_output=True, text=True).stdout.split()
ENV = {**private_env(os.environ), "GI_TYPELIB_PATH": ":".join(gip), "LD_LIBRARY_PATH": ":".join(gip), "PIXELRPG_INSTANCE": LABEL,
       "PIXELRPG_CONTROL": "1",
       **({"LANGUAGE": args.lang} if args.lang else {})}
TIERS = [("desktop", 1280, 800), ("tablet", 768, 1024), ("phone", 400, 880)]


def call(method, *args, timeout=60):
    cmd = ["gdbus", "call", "--session", "--dest", f"org.pixelrpg.maker.{LABEL}",
           "--object-path", f"/org/pixelrpg/maker/{LABEL}/control",
           "--method", f"org.pixelrpg.maker.Control.{method}", *args]
    return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)


def status():
    r = call("GetStatus", timeout=10)
    try:
        return json.loads(ast.literal_eval(r.stdout.strip())[0])
    except Exception:
        return None


def wait(pred, timeout=60):
    end = time.time() + timeout
    while time.time() < end:
        s = status()
        if s and pred(s):
            return s
        time.sleep(0.5)
    return None


def act(name, value=None, scope="win"):
    mark(f"act {name} {value}")
    v = "" if value is None else json.dumps(json.dumps(value))  # "\"world\"" for gdbus GVariant + app JSON.parse
    r = call("ActivateAction", scope, name, v if v else "''")
    if r.returncode != 0:
        print("ACT FAIL", name, value, r.stderr.strip()[:200])
    time.sleep(1.2)


def mark(msg):
    log.write(f"\n=== {msg}\n")
    log.flush()


def shot(tier, name, scope="window"):
    if ONLY and name not in ONLY:
        return
    mark(f"shot {name}")
    time.sleep(0.8)
    r = subprocess.run(["gdbus", "call", "--session", "--dest", f"org.pixelrpg.maker.{LABEL}",
                        "--object-path", f"/org/pixelrpg/maker/{LABEL}/control",
                        "--method", "org.pixelrpg.maker.Control.Screenshot", scope],
                       capture_output=True, text=True, timeout=60)
    txt = r.stdout.strip()
    try:
        data = bytes(int(x, 16) for x in re.findall(r"0x([0-9a-fA-F]{2})", txt))
        assert data[:4] == b"\x89PNG", txt[:120]
    except Exception as e:
        print("SHOT FAIL", tier, name, e, txt[:200], r.stderr[:200])
        return
    os.makedirs(os.path.join(OUT, tier), exist_ok=True)
    path = os.path.join(OUT, tier, f"{name}.png")
    with open(path, "wb") as f:
        f.write(data)
    print("ok", path, len(data))


def monitor_shot(tier, name, w, h):
    # A popover is its own surface, so the window screenshot never holds it:
    # grab the monitor instead and crop to the window (centred on the monitor).
    if ONLY and name not in ONLY:
        return
    mark(f"shot {name} (monitor)")
    time.sleep(0.8)
    os.makedirs(os.path.join(OUT, tier), exist_ok=True)
    path = os.path.join(OUT, tier, f"{name}.png")
    full = path + ".full.png"
    lib = os.environ["HEADLESS_RUN_LIB"]
    r = subprocess.run(["gjs", "-m", os.path.join(lib, "window-shot.js"), "capture", full],
                       capture_output=True, text=True, timeout=90)
    if r.returncode != 0 or not os.path.exists(full):
        print("SHOT FAIL", tier, name, r.stderr[:200])
        return
    mw, mh = (int(v) for v in os.environ.get("HEADLESS_RUN_SIZE", "1920x1200").split("x"))
    # mutter centres a new window on the monitor.
    subprocess.run(["magick", full, "-crop", f"{w}x{h}+{(mw - w) // 2}+{(mh - h) // 2}", "+repage", path], check=True)
    os.remove(full)
    print("ok", path)


def first_map(s):
    return MAP if MAP in s["sceneIds"] else s["sceneIds"][0]


def practice_game(prefix):
    # The first two maps of the example without its story: next to nothing in
    # the lists of the Game page, and around the start only what the shots below change:
    # somebody ("visitor"), two signs ("notice", "post"), an event without a
    # picture (p-bell), a shop and an inn. Returns the folder.
    root = os.path.join(tempfile.mkdtemp(prefix=prefix), "game")
    shutil.copytree(EXAMPLE, root)
    path = os.path.join(root, "game-project.json")
    with open(path) as f:
        game = json.load(f)
    parts = {e["id"]: e["components"] for e in game["entityLibrary"]}
    parts["shop"], parts["inn"] = parts["stall-merchant"], parts["innkeeper"]
    plain = lambda who, *more: [c for c in parts[who] if c["type"] in ("visual", "collision", "trigger", *more)]
    talk = {"type": "actions", "actions": [{"id": "hello", "type": "show-text", "text": "Hello!"}]}
    game["maps"] = [m for m in game["maps"] if m["id"] in (MAP, "kitchen")]
    game["entityLibrary"] = [e for e in game["entityLibrary"] if e["id"] in ("hero", "garden-sign")] + [
        {"id": "visitor", "name": "Visitor", "components": [*plain("mayor"), talk], "editorData": {"template": "npc"}},
        {"id": "notice", "name": "Notice", "components": [*plain("garden-sign"), talk], "editorData": {"template": "sign"}},
        {"id": "post", "name": "Post", "components": [*plain("garden-sign"), talk], "editorData": {"template": "sign"}}]
    for part in ("tasks", "flags", "routines"):
        game.pop(part, None)
    sold = [line["itemId"] for c in parts["shop"] if c["type"] == "shop" for line in c["stock"]]
    game["items"] = [item for item in game["items"] if item["id"] in sold]
    # The card of the first steps would lie over the map.
    game.get("editorData", {}).pop("firstSteps", None)
    with open(path, "w") as f:
        json.dump(game, f)

    def on(which, x, y, **what):
        return {"id": f"p-{which}", "layerId": "layer_things", "tileX": x, "tileY": y, **what}

    def inline(which, components):
        return {"inline": {"id": which, "name": which.capitalize(), "components": components}}

    mpath = os.path.join(root, "maps", f"{MAP}.json")
    with open(mpath) as f:
        mp = json.load(f)
    mp["objectPlacements"] = [p for p in mp["objectPlacements"] if p["id"] in ("p-start", "p-sign", "p-house-door")] + [
        on("visitor", 9, 12, defId="visitor"), on("notice", 13, 12, defId="notice"), on("post", 13, 14, defId="post"),
        on("bell", 10, 14, **inline("bell", [{"type": "trigger", "on": "walk-onto"}, talk])),
        on("shop", 15, 14, **inline("shop", plain("shop", "shop"))), on("inn", 8, 14, **inline("inn", plain("inn", "inn")))]
    with open(mpath, "w") as f:
        json.dump(mp, f)
    kitchen = os.path.join(root, "maps", "kitchen.json")
    with open(kitchen) as f:
        mp = json.load(f)
    mp["objectPlacements"] = [p for p in mp["objectPlacements"] if p["id"] == "p-way-out"]
    with open(kitchen, "w") as f:
        json.dump(mp, f)
    return root


os.makedirs(OUT, exist_ok=True)
log = open(os.path.join(OUT, "app.log"), "w")


def capture_terrain(tier, w, h):
    # Own process: the ground-brush dialog is modal and no Control action
    # dismisses it, same as Together.
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", PROJECT)
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "library")
        act("library-chip", "graphics")
        act("open-tileset", "garden")
        time.sleep(1)
        shot(tier, "12-tileset-detail")
        act("edit-terrains", "")
        time.sleep(1)
        shot(tier, "13-terrain-dialog")
        act("edit-terrains", "find")
        time.sleep(1.5)
        shot(tier, "14-terrain-find")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def capture_credits(tier, w, h):
    # Own process: the credit dialog is modal and no Control action closes it.
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", PROJECT)
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "game")
        act("game-section", "about")
        act("dismiss-toasts")
        shot(tier, "15-game-credits")
        act("edit-credit", "harvest-pictures")
        time.sleep(1)
        shot(tier, "15b-credit-dialog")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def tileless_project():
    # blank-starter with its tileset taken out: the Brush page's empty state.
    dst = os.path.join(tempfile.mkdtemp(prefix="starter-empty-"), "p")
    shutil.copytree(os.path.join(CO, "games/blank-starter"), dst)
    for rel in ["game-project.json"] + [os.path.join("maps", f) for f in os.listdir(os.path.join(dst, "maps"))]:
        path = os.path.join(dst, rel)
        data = json.load(open(path))
        data["spriteSets"] = []
        json.dump(data, open(path, "w"))
    return os.path.join(dst, "game-project.json")


def capture_shelf(tier, w, h):
    # Own process per project: the shelf on a map that has a tileset (the
    # example's, which does not hold the pack yet), then the empty
    # state of a project with none.
    for name, project in (("16-starter-shelf", PROJECT), ("16b-starter-empty", None)):
        if ONLY and name not in ONLY:
            continue
        project = project or tileless_project()
        p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
        try:
            if not wait(lambda s: s.get("mapped"), 90):
                sys.exit("app never came up")
            # The phone sheet opens at half height, which leaves the shelf below
            # the fold; a taller window shows it without a pointer drag.
            call("ResizeWindow", str(w), str(2000 if tier == "phone" else h))
            time.sleep(1.5)
            call("OpenProject", project)
            s = wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
            time.sleep(2)
            scene = first_map(s)
            act("open-scene-by-id", scene)
            wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
            act("dismiss-toasts")
            act("sheet-page", "brush")  # sheet on phone, drawer when wide
            shot(tier, name)
        finally:
            p.terminate()
            try:
                p.wait(10)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()


def capture_live(tier, w, h):
    # Tap the Roguelike card on a project without it, twice, and count what
    # reached disk: the set, the credit and the map reference must each be 1.
    project = tileless_project()
    root = os.path.dirname(project)
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(2000 if tier == "phone" else h))
        time.sleep(1.5)
        call("OpenProject", project)
        s = wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("open-scene-by-id", s["sceneIds"][0])
        wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
        act("dismiss-toasts")
        act("sheet-page", "brush")
        act("add-starter-pack", "roguelike")
        time.sleep(2)
        act("dismiss-toasts")
        shot(tier, "17-pack-added")

        def counts():
            proj = json.load(open(project))
            maps = [json.load(open(os.path.join(root, "maps", f))) for f in sorted(os.listdir(os.path.join(root, "maps")))]
            return (len(proj["spriteSets"]), len(proj.get("credits", [])), [len(m.get("spriteSets", [])) for m in maps])

        once = counts()
        act("add-starter-pack", "roguelike")
        time.sleep(2)
        shot(tier, "17c-pack-twice")
        twice = counts()
        print(f"COUNTS {tier} once={once} twice={twice} same={once == twice}")
        act("mode", "game")
        act("game-section", "about")
        act("dismiss-toasts")
        shot(tier, "17b-pack-credit")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def capture_graphics(tier, w, h):
    # The Graphics empty state of a project with no pictures: tap a pack
    # there, twice, and count what reached disk (set, credit once each).
    project = tileless_project()
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", project)
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "library")
        act("library-chip", "graphics")
        act("dismiss-toasts")
        shot(tier, "19-graphics-empty")

        def counts():
            proj = json.load(open(project))
            return (len(proj["spriteSets"]), len(proj.get("credits", [])))

        act("add-starter-pack", "roguelike")
        end = time.time() + 30
        while time.time() < end and counts()[0] < 1:
            time.sleep(0.5)
        act("dismiss-toasts")
        shot(tier, "19b-graphics-pack-added")
        once = counts()
        act("add-starter-pack", "roguelike")
        time.sleep(2)
        print(f"COUNTS-GFX {tier} once={once} twice={counts()} same={once == counts()}")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def capture_addgfx(tier, w, h):
    # The Tilesets "+": the pack-or-import choice, then a second one after
    # a pack went in (a new dialog on top; nothing dismisses one over
    # Control, hence the own process).
    project = tileless_project()
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", project)
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "library")
        act("library-chip", "graphics")
        act("dismiss-toasts")
        act("add-graphics")
        shot(tier, "19c-add-graphics")
        act("add-starter-pack", "roguelike")
        end = time.time() + 30
        while time.time() < end and len(json.load(open(project))["spriteSets"]) < 1:
            time.sleep(0.5)
        act("dismiss-toasts")
        act("add-graphics")
        shot(tier, "19d-add-graphics-added")
        print(f"ADDGFX {tier} sets={len(json.load(open(project))['spriteSets'])}")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def capture_newmap(tier, w, h):
    # Own process per shot: the dialog is modal and Control cannot close it.
    for name in ("18-new-map-dialog", "18c-new-map-shelf", "18b-new-map-created"):
        if ONLY and name not in ONLY:
            continue
        if name == "18c-new-map-shelf":
            project = tileless_project()
        else:  # a copy: creating a map writes into the project
            dst = os.path.join(tempfile.mkdtemp(prefix="newmap-"), "p")
            shutil.copytree(os.path.join(CO, "games/blank-starter"), dst)
            project = os.path.join(dst, "game-project.json")
        p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
        try:
            if not wait(lambda s: s.get("mapped"), 90):
                sys.exit("app never came up")
            call("ResizeWindow", str(w), str(h))
            time.sleep(1.5)
            call("OpenProject", project)
            s = wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
            time.sleep(2)
            act("mode", "world")
            act("dismiss-toasts")
            if name == "18b-new-map-created":
                before = len(s["sceneIds"])
                act("new-map-with", ["Meadow", "roguelike", 5])
                s = wait(lambda s: len(s.get("sceneIds", [])) > before and s.get("engineReady") and s.get("activeLayer"), 60)
                time.sleep(4)
                act("dismiss-toasts")
            else:
                act("new-map")
                time.sleep(4)
            shot(tier, name)
        finally:
            p.terminate()
            try:
                p.wait(10)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()


def capture_depth(tier, w, h):
    # Own process, sized before the project opens: the phone sheet measures
    # its Half detent once, so a tall window is the only way to show the
    # whole Selected page without a drag.
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(1800 if tier == "phone" else h))
        time.sleep(1.5)
        call("OpenProject", PROJECT)
        s = wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        scene = first_map(s)
        act("open-scene-by-id", scene)
        wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
        act("dismiss-toasts")
        act("select-placement", "p-sign")
        act("sheet-page", "selected")
        shot(tier, "08b-placement-depth")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def capture_tier(tier, w, h):
    # One app process per tier: the Together dialog (last shot) has no
    # Control action to dismiss it, so the next tier starts from a fresh
    # window instead of fighting a modal dialog.
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        shot(tier, "01-welcome")
        call("OpenProject", PROJECT)
        s = wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "world")
        act("atlas-fit")
        shot(tier, "02-world-atlas")
        act("select-scene", s["sceneIds"][0])
        act("dismiss-toasts")  # the assistant cue would cover the pill
        shot(tier, "02b-world-selected")
        if tier == "phone":  # the Maps overlay (wide shows the pinned column)
            act("toggle-map-sidebar")
            shot(tier, "02c-world-sidebar")
            act("toggle-map-sidebar")
        else:  # F9: the fitted atlas re-fits into the freed column
            act("toggle-map-sidebar")
            shot(tier, "02d-world-sidebar-hidden")
            act("toggle-map-sidebar")
        act("mode", "library")
        for i, chip in enumerate(["characters", "things"]):
            act("library-chip", chip)
            shot(tier, f"0{3 + i}-library-{chip}")
            if chip == "characters":
                # The matrix sits below the fold, so the action scrolls it in and
                # opens a filled cell's "⋯" menu (no pointer, no fixed sleep).
                act("open-character", "hero")  # drills into the detail on a phone
                act("show-animation-menu", "walk-right")
                monitor_shot(tier, "03b-cast-cell-menu", w, h)
        act("full-view", None, scope="app")
        act("library-chip", "graphics")
        shot(tier, "05-library-graphics-fullview")
        act("full-view", None, scope="app")
        act("mode", "game")
        shot(tier, "06-game")
        act("game-section", "rules")  # phone: drills into the section
        shot(tier, "06b-game-rules")
        act("game-section", "look")
        shot(tier, "06c-game-look")
        act("back")  # phone: pops it again
        scene = first_map(s)
        act("open-scene-by-id", scene)
        wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
        time.sleep(3)
        shot(tier, "07-map-editor")
        if tier == "desktop":  # the baked-chunk levels of detail (below zoom 1)
            for z in ("0.75", "0.3", "1"):
                call("SetZoom", z, timeout=15)
                time.sleep(8)
                if z != "1":
                    shot(tier, f"07-map-editor-zoom-{z}")
        act("toggle-inspector")
        shot(tier, "08-map-editor-inspector-toggled")
        act("toggle-inspector")
        act("full-view", None, scope="app")
        shot(tier, "09-map-editor-fullview")
        act("full-view", None, scope="app")
        act("play")
        wait(lambda s: s.get("isPlaying"), 20)
        time.sleep(3)
        shot(tier, "10-playing")
        act("play")
        time.sleep(1)
        act("back-to-atlas")
        # Together (Phase 8.1), solo: one row (you) and the Invite group.
        # Last, because nothing dismisses the dialog over Control. Peer
        # places / Follow (8.2) and the join dialog need a second peer or
        # a pointer press on the welcome view, so they have no solo driver.
        act("mode", "world")
        act("share-session")
        shot(tier, "11-together")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def capture_newgame(tier, w, h):
    # Cold start -> "New game" (no dialog, Documents redirected to a temp dir)
    # -> start map open with Paint armed and the first coach mark up -> each
    # mark in turn (popovers are their own surfaces, so monitor shots) -> one
    # paint -> a second new game, which must show no marks. A keyfile GSettings
    # backend under the temp config dir keeps the real settings untouched.
    import tempfile
    home = tempfile.mkdtemp(prefix="newgame-")
    cfg = os.path.join(home, "config")
    os.makedirs(cfg)
    with open(os.path.join(cfg, "user-dirs.dirs"), "w") as f:
        f.write('XDG_DOCUMENTS_DIR="%s"\n' % os.path.join(home, "Documents"))
    p = subprocess.Popen([BIN], env={**ENV, "XDG_CONFIG_HOME": cfg, "GSETTINGS_BACKEND": "keyfile"}, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        act("create-project")
        st = wait(lambda s: s.get("engineReady") and s.get("activeLayer") and s.get("coachMark") == "paint", 60)
        print("NEWGAME status", {k: v for k, v in (st or {}).items() if k in ("activeLayer", "activeTool", "activeTile", "coachMark")})
        act("dismiss-toasts")
        monitor_shot(tier, "20-new-game-opened", w, h)
        # A real pointer press on the map (mutter RemoteDesktop): the mark must
        # go, the next one must come up, and the press must still paint.
        # The window keeps its top-left when resized, so find the map on a
        # monitor capture (the only large green area) and press a point in its upper part,
        # inside the map (the phone box also takes in the recent-tile strip).
        lib = os.environ["HEADLESS_RUN_LIB"]
        full = os.path.join(OUT, "locate.png")
        subprocess.run(["gjs", "-m", os.path.join(lib, "window-shot.js"), "capture", full], capture_output=True, timeout=90)
        box = subprocess.run(["magick", full, "-fuzz", "6%", "-fill", "black", "-opaque", "#8dc435", "-fill", "white", "+opaque", "black",
                              "-format", "%@", "info:"], capture_output=True, text=True).stdout.strip()
        os.remove(full)
        bw, bh, bx, by = (int(v) for v in re.match(r"(\d+)x(\d+)\+(\d+)\+(\d+)", box).groups())
        px, py = bx + bw // 2, by + (bh * 3 // 4 if bh < 500 else 180)
        print("MAP box", box, "-> press", px, py)
        before = status() or {}
        # mutter sometimes drops the first press after the pointer arrives: retry.
        for attempt in range(3):
            subprocess.run(["gjs", "-m", os.path.join(lib, "headless-input.js"), "click", str(px), str(py)],
                           capture_output=True, text=True, timeout=60)
            after = wait(lambda s: s.get("coachMark") == "brush", 5)
            if after:
                print("TAP attempts:", attempt + 1)
                break
            print("TAP miss, status:", {k: v for k, v in (status() or {}).items() if k in ("coachMark", "canUndo", "mapped", "view")})
        print("TAP on map: coachMark paint ->", (after or {}).get("coachMark"), "| canUndo", before.get("canUndo"), "->", (after or {}).get("canUndo"))
        for want, name in (("brush", "22-coach-brush"), ("play", "23-coach-play"), (None, None)):
            if want != "brush":
                act("dismiss-coach-mark")
            got = wait(lambda s: s.get("coachMark") == want, 15)
            print("COACH after dismiss:", want, "->", "ok" if got else "TIMEOUT")
            if name:
                monitor_shot(tier, name, w, h)
        r = call("PaintTile", "", "9", "6", str(st["activeTile"]))
        print("NEWGAME paint", r.stdout.strip(), r.stderr.strip()[:120])
        time.sleep(1.5)
        shot(tier, "21-new-game-painted")
        with open(os.path.join(cfg, "glib-2.0", "settings", "keyfile")) as f:
            print("SEEN", [l.strip() for l in f if "coach" in l])
        act("create-project")
        st = wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
        time.sleep(3)
        print("SECOND new game coachMark =", (status() or {}).get("coachMark"))
        act("dismiss-toasts")
        shot(tier, "24-second-new-game")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def capture_languages(tier, w, h):
    # A project with two languages: the Languages section and a text row's toggle.
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", PROJECT)
        s = wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "game")
        act("game-section", "languages")
        act("dismiss-toasts")
        shot(tier, "25-game-languages")
        act("back")
        act("mode", "world")
        act("open-scene-by-id", MAP)
        wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
        time.sleep(2)
        act("dismiss-toasts")
        act("select-placement", "p-sign")
        act("sheet-page", "selected")
        time.sleep(1.5)
        if w < 600:  # the phone sheet shows the sheet's top; scroll the text rows in
            mw, mh = (int(v) for v in os.environ.get("HEADLESS_RUN_SIZE", "1920x1200").split("x"))
            ox, oy = (mw - w) // 2, (mh - h) // 2
            steps = ["click", ox + w // 2, oy + 407, "wait", 1500, "click", ox + 280, oy + 108, "wait", 600] + ["key", 0xff09, "wait", 250] * 34
            subprocess.run(["gjs", "-m", os.path.join(os.environ["HEADLESS_RUN_LIB"], "headless-input.js"),
                            *map(str, steps)], capture_output=True, text=True, timeout=90)
            time.sleep(1)
        shot(tier, "25b-inspector-language-toggle")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


FLAG_PLACEMENT = os.environ.get("FLAG_PLACEMENT", "p-sign")


def capture_flags(tier, w, h):
    # The flag picker of a "Remember something" action. Needs a project whose placement
    # FLAG_PLACEMENT carries one; the clicks below are for the tier's layout.
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", PROJECT)
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "world")
        act("open-scene-by-id", MAP)
        wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
        time.sleep(2)
        act("dismiss-toasts")
        act("select-placement", FLAG_PLACEMENT)
        act("sheet-page", "selected")
        time.sleep(1.5)
        shot(tier, "26-flag-picker")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def capture_flag_usages(tier, w, h):
    # Game > Flags on a project whose flags are used (see the fixture in the PR):
    # the list, one flag expanded, then a usage row tapped. USAGE_CLICKS is
    # "x,y;x,y" in window pixels: first the flag row, then its first usage row.
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", PROJECT)
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "game")
        act("game-section", "flags")
        act("dismiss-toasts")
        shot(tier, "28-game-flags")
        clicks = [tuple(int(v) for v in c.split(",")) for c in os.environ.get("USAGE_CLICKS", "").split(";") if c]
        if len(clicks) == 2:
            mw, mh = (int(v) for v in os.environ.get("HEADLESS_RUN_SIZE", "1920x1200").split("x"))
            ox, oy = (mw - w) // 2, (mh - h) // 2
            def tap(x, y):
                subprocess.run(["gjs", "-m", os.path.join(os.environ["HEADLESS_RUN_LIB"], "headless-input.js"),
                                "click", str(ox + x), str(oy + y), "wait", "1200"], capture_output=True, text=True, timeout=60)
            tap(*clicks[0])
            shot(tier, "28b-flag-usages-open")
            tap(*clicks[1])
            time.sleep(2)
            shot(tier, "28c-flag-usage-opened")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def runtime_flags():
    s = status()
    return ((s or {}).get("runtime") or {}).get("flags")


def capture_conditions(tier, w, h):
    # A "Coins >= 3" state on p-gate and a "change Coins by +1" action on
    # p-purse (both need a project that carries them: see COND_PROJECT in
    # the README of the PR). The play-test starts the game four times: each
    # start adds 1 to Coins, and the gate's state flips once Coins reaches 3.
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", PROJECT)
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "world")
        act("open-scene-by-id", MAP)
        wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
        time.sleep(2)
        act("dismiss-toasts")
        for placement, name in (("p-gate", "27-condition-editor"), ("p-purse", "27b-change-counter")):
            act("select-placement", placement)
            act("sheet-page", "selected")
            time.sleep(1.5)
            if tier == "phone-360" and os.environ.get("HOLD_INPUT"):
                # drag the sheet up so the condition editor shows (a local input helper with a drag step);
                # run on a monitor the size of the window (headless-run --size WxH)
                subprocess.run(["gjs", "-m", os.environ["HOLD_INPUT"], "drag", str(w // 2), os.environ.get("HANDLE_Y", "418"), "0"], timeout=60)
                time.sleep(1)
                subprocess.run(["gjs", "-m", os.environ["HOLD_INPUT"], "scroll", str(w // 2), "500", "12"], timeout=60)
                time.sleep(1.5)
            shot(tier, name)
        if tier == "wide-1920" and not args.lang:
            act("play")
            time.sleep(4)
            lib = os.environ["HEADLESS_RUN_LIB"]
            print("START", runtime_flags(), (status() or {}).get("runtime", {}).get("playerTile"))
            for key, label, ms in tuple((0xff52 if d == "up" else 0xff54, d, 700) for d in ("up", "down", "up", "down", "up", "up")):
                subprocess.run(["gjs", "-m", os.environ.get("HOLD_INPUT", os.path.join(lib, "headless-input.js")), "hold", str(key), str(ms)], timeout=30)
                time.sleep(1)
                rt = (status() or {}).get("runtime") or {}
                print("STEP", label, rt.get("playerTile"), rt.get("flags"))
            act("play")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def capture_memory(tier, w, h):
    # The Game memory page during a test run. PROJECT must carry a "coins"
    # counter, a yes-no game flag and a thing-scoped "opened" flag on two
    # chests, plus a gate whose state switches on coins >= 3. The panel is
    # driven with real clicks: MEMORY_PLUS="x,y" is the Coins spin row's
    # plus button on the monitor (headless-run --size WxH), MEMORY_CLICKS
    # how often to press it.
    lib = os.environ["HEADLESS_RUN_LIB"]
    inp = os.environ.get("HOLD_INPUT", os.path.join(lib, "headless-input.js"))

    def keys(*steps):
        subprocess.run(["gjs", "-m", inp, *steps], timeout=60)
        time.sleep(1)

    def runtime():
        return (status() or {}).get("runtime") or {}

    def say(what):
        rt = runtime()
        print(what, "flags", rt.get("flags"), "thingFlags", rt.get("thingFlags"),
              "dialogue", (rt.get("dialogue") or {}).get("text"), rt.get("playerTile"), rt.get("facing"))

    def face_and_press(key):
        # Keyboard focus sits in the panel after a click there: take it back.
        fx, fy = os.environ.get("MEMORY_FOCUS", "40,40").split(",")
        keys("click", fx, fy)
        keys("hold", str(key), "400")
        keys("hold", "0x20", "600")
        time.sleep(0.5)
        say("PRESS %#x" % key)
        keys("hold", "0x20", "600")
        keys("hold", "0x20", "600")

    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", PROJECT)
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "world")
        act("open-scene-by-id", MAP)
        wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
        time.sleep(2)
        act("dismiss-toasts")
        act("play")
        time.sleep(4)
        act("sheet-page", "memory")
        time.sleep(1.5)
        say("START")
        shot(tier, "29-game-memory")
        gameplay = True
        def focus():
            # Keyboard focus sits in the panel after a click there: take it back.
            keys("click", *os.environ.get("MEMORY_FOCUS", "40,40").split(","))

        def press(label):
            keys("hold", "0x20", "600")
            time.sleep(0.5)
            say(label)
            for _ in range(8):  # advance until the dialogue closes
                if not runtime().get("dialogueOpen"):
                    break
                keys("hold", "0x20", "300")
                time.sleep(0.6)

        if gameplay:
            focus()
            keys("hold", "0xff53", "700")  # right: stop in front of the gate
            press("GATE before")
        plus = os.environ.get("MEMORY_PLUS")
        if plus:
            x, y = plus.split(",")
            for _ in range(int(os.environ.get("MEMORY_CLICKS", "3"))):
                keys("click", x, y)
            time.sleep(1)
            say("EDITED")
            shot(tier, "29b-game-memory-edited")
        if gameplay:
            focus()
            press("GATE after")
            focus()
            keys("hold", "0xff51", "700")  # left: walk up to the blue chest
            before = runtime().get("thingFlags")
            press("CHEST was %s, now" % before)
            shot(tier, "29c-game-memory-chest")
        act("play")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def behaviour_project(ox, oy):
    # A practice game whose visitor is a route-walking person
    # (a thing, not a cast member), so the detail and the overlay have one.
    root = practice_game("behaviour-")
    path = os.path.join(root, "game-project.json")
    with open(path) as f:
        game = json.load(f)
    for e in game["entityLibrary"]:
        if e["id"] == "visitor":
            e["editorData"] = {"template": "npc"}
            e["components"].append({"type": "npc-route", "behavior": "route", "facing": "down",
                                    "waypoints": [{"tileX": ox + dx, "tileY": oy + dy}
                                                  for dx, dy in ((0, 0), (5, 0), (5, 5), (0, 5))]})
    with open(path, "w") as f:
        json.dump(game, f)
    # Stand the person under the camera as the map opens (no Control action pans it);
    # the camera starts at a different tile for each window size.
    mpath = os.path.join(root, "maps", f"{MAP}.json")
    with open(mpath) as f:
        mp = json.load(f)
    for pl in mp["objectPlacements"]:
        if pl["id"] == "p-visitor":
            pl["tileX"], pl["tileY"] = ox, oy
    with open(mpath, "w") as f:
        json.dump(mp, f)
    return path


def capture_behaviour(tier, w, h):
    # Things detail with the four "What it does" rows, then the same person
    # selected on the map (route drawn), then in a run (route gone).
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", behaviour_project(*((9, 12) if w < 600 else (12, 12))))
        s = wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "library")
        act("library-chip", "things")
        act("open-object", "visitor")
        time.sleep(1.5)
        act("dismiss-toasts")
        shot(tier, "30-behaviour-detail")
        act("mode", "world")
        scene = first_map(s)
        act("open-scene-by-id", scene)
        wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
        time.sleep(3)
        act("select-placement", "p-visitor")
        call("SetZoom", os.environ.get("ROUTE_ZOOM", "2"), timeout=15)
        act("dismiss-toasts")
        time.sleep(8)  # the chunks under the new view bake before they draw
        shot(tier, "30b-route-overlay")
        act("play")
        wait(lambda s: s.get("isPlaying"), 20)
        time.sleep(2)
        shot(tier, "30c-route-hidden-in-run")
        act("play")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def capture_newthing(tier, w, h):
    # The new-thing dialog: template cards, then the name page of the NPC card
    # with its four "What it does" rows. No action reaches the second page, so
    # the card is pressed with a real click: NEWTHING_CARD="x,y" on the monitor.
    inp = os.path.join(os.environ["HEADLESS_RUN_LIB"], "headless-input.js")
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", PROJECT)
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "library")
        act("library-chip", "things")
        act("new-thing")
        act("dismiss-toasts")
        monitor_shot(tier, "30d-new-thing-templates", w, h)
        card = os.environ.get("NEWTHING_CARD")
        if card:
            subprocess.run(["gjs", "-m", inp, "click", *card.split(",")], timeout=60)
            time.sleep(2)
            monitor_shot(tier, "30e-new-thing-name", w, h)
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()

ICON_SET, ICON_ID = "garden", 212  # any sheet and picture number of the example


def items_project():
    # A practice game with three items, one of them named by
    # a thing's item component, so the list has a used and unused item.
    root = practice_game("items-")
    path = os.path.join(root, "game-project.json")
    with open(path) as f:
        game = json.load(f)
    game["items"] = [{"id": "potion", "name": "Red potion", "kind": "thing", "price": 20,
                      "icon": {"spriteSetId": ICON_SET, "spriteId": ICON_ID}},
                     {"id": "boss-key", "name": "Boss key", "kind": "key"},
                     {"id": "sword", "name": "Wooden sword", "kind": "gear"}]
    for e in game["entityLibrary"]:
        if e["id"] == "visitor":
            # Only the item, so the item row sits near the top of the inspector.
            e["components"] = [c for c in e["components"] if c["type"] == "visual"][:0] + [{"type": "item", "itemId": "potion"}]
    with open(path, "w") as f:
        json.dump(game, f)
    return path


def capture_items(tier, w, h):
    # Game > Items: empty (a new game), then a scratch game with items.
    # ITEM_CLICKS = "addx,addy;usedx,usedy" in window pixels (per size).
    clicks = [tuple(int(v) for v in c.split(",")) for c in os.environ.get("ITEM_CLICKS", "").split(";") if c]
    mw, mh = (int(v) for v in os.environ.get("HEADLESS_RUN_SIZE", "1920x1200").split("x"))
    ox, oy = (mw - w) // 2, (mh - h) // 2
    def tap(x, y):
        subprocess.run(["gjs", "-m", os.path.join(os.environ["HEADLESS_RUN_LIB"], "headless-input.js"),
                        "click", str(ox + x), str(oy + y), "wait", "1200"], capture_output=True, text=True, timeout=60)
    for project, empty in ((STARTER, True), (items_project(), False)):
        p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
        try:
            if not wait(lambda s: s.get("mapped"), 90):
                sys.exit("app never came up")
            call("ResizeWindow", str(w), str(h))
            time.sleep(1.5)
            call("OpenProject", project)
            wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
            time.sleep(2)
            act("mode", "game")
            act("game-section", "items")
            act("dismiss-toasts")
            if empty:
                shot(tier, "31-items-empty")
                if len(clicks) >= 1:
                    tap(*clicks[0])
                    shot(tier, "31c-item-dialog")
                continue
            shot(tier, "31b-items-list")
            if len(clicks) >= 2:
                tap(*clicks[1])
                shot(tier, "31d-item-used")
            act("mode", "world")
            act("open-scene-by-id", MAP)
            wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
            time.sleep(2)
            act("dismiss-toasts")
            act("select-placement", "p-visitor")
            act("sheet-page", "selected")
            time.sleep(1.5)
            if w < 600:  # the phone sheet opens low: drag its handle up
                subprocess.run(["gjs", "-m", os.path.join(os.environ["HEADLESS_RUN_LIB"], "headless-input.js"),
                                "drag", str(ox + w // 2), str(oy + 407), str(ox + w // 2), str(oy + 40), "wait", "1200"],
                               capture_output=True, text=True, timeout=60)
            shot(tier, "31e-item-picker")
        finally:
            p.terminate()
            try:
                p.wait(10)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()


def capture_economy(tier, w, h):
    # The shop's stock list and the inn's rows.
    mw, mh = (int(v) for v in os.environ.get("HEADLESS_RUN_SIZE", "1920x1200").split("x"))
    ox, oy = (mw - w) // 2, (mh - h) // 2
    root = practice_game("economy-")
    mpath = os.path.join(root, "maps", f"{MAP}.json")
    with open(mpath) as f:
        kmap = json.load(f)
    for pl in kmap["objectPlacements"]:
        if pl["id"] in ("p-shop", "p-inn"):
            # Only the economy component, so its rows sit at the top of the inspector.
            pl["inline"]["components"] = [c for c in pl["inline"]["components"] if c["type"] in ("shop", "inn")]
    with open(mpath, "w") as f:
        json.dump(kmap, f)
    project = os.path.join(root, "game-project.json")
    if args.lang:
        # Item names in the pickers follow the project's default language.
        with open(project) as f:
            game = json.load(f)
        game["languages"] = {"default": args.lang, "others": [l for l in ("en", "de") if l != args.lang]}
        with open(project, "w") as f:
            json.dump(game, f)
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", project)
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "world")
        act("open-scene-by-id", MAP)
        wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
        time.sleep(2)
        for placement, name in (("p-shop", "33-shop-inspector"), ("p-inn", "33b-inn-inspector")):
            act("dismiss-toasts")
            act("select-placement", placement)
            act("sheet-page", "selected")
            time.sleep(1.5)
            if w < 600:  # the phone sheet opens low: drag its handle up
                subprocess.run(["gjs", "-m", os.path.join(os.environ["HEADLESS_RUN_LIB"], "headless-input.js"),
                                "drag", str(ox + w // 2), str(oy + 407), str(ox + w // 2), str(oy + 40), "wait", "1200"],
                               capture_output=True, text=True, timeout=60)
            shot(tier, name)
            if placement == "p-shop":
                # Open the first stock line: its item picker and price spin.
                ty = 400 if w < 600 else 358
                subprocess.run(["gjs", "-m", os.path.join(os.environ["HEADLESS_RUN_LIB"], "headless-input.js"),
                                "click", str(ox + (120 if w < 600 else 1100)), str(oy + ty), "wait", "1200"],
                               capture_output=True, text=True, timeout=60)
                shot(tier, "33c-shop-line-open")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def capture_economy_live(tier, w, h):
    # Walk to the shop and the inn and shoot each prompt.
    root = practice_game("economy-live-")
    project = os.path.join(root, "game-project.json")
    with open(project) as f:
        game = json.load(f)
    if args.lang:
        game["languages"] = {"default": args.lang, "others": [l for l in ("en", "de") if l != args.lang]}
    with open(project, "w") as f:
        json.dump(game, f)
    lib = os.environ["HEADLESS_RUN_LIB"]
    inp = os.environ.get("HOLD_INPUT", os.path.join(lib, "headless-input.js"))
    KEY = {"up": 0xff52, "down": 0xff54, "left": 0xff51, "right": 0xff53}

    def tile():
        return ((status() or {}).get("runtime") or {}).get("playerTile")

    def walk(axis, target, key_pos, key_neg):
        for _ in range(40):
            t = tile()
            if not t:
                return
            cur = t[axis] if isinstance(t, (list, tuple)) else t["xy"[axis]]
            if cur == target:
                return
            subprocess.run(["gjs", "-m", inp, "hold", str(key_pos if cur < target else key_neg), str(min(1000, 330 * abs(cur - target) + 250))], timeout=30)
            time.sleep(0.3)
            print("WALK", axis, target, cur, tile(), flush=True)

    def face_and_press(direction):
        subprocess.run(["gjs", "-m", inp, "click", "180", "300", "hold", str(KEY[direction]), "700"], timeout=30)
        time.sleep(0.3)
        subprocess.run(["gjs", "-m", inp, "hold", "0x20", "700"], timeout=30)
        time.sleep(2)
        print("PRESSED", tile(), {k: ((status() or {}).get("runtime") or {}).get(k) for k in ("dialogueOpen","ask","dialogue","facing")}, flush=True)

    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", project)
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "world")
        act("open-scene-by-id", MAP)
        wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
        time.sleep(2)
        act("play")
        time.sleep(6)
        act("dismiss-toasts")
        # Focus the canvas so the held keys reach the game.
        subprocess.run(["gjs", "-m", inp, "click", "180", "300", "wait", "500"], timeout=30)
        print("START", tile())
        walk(1, 13, KEY["down"], KEY["up"])
        walk(0, 15, KEY["right"], KEY["left"])
        print("AT SHOP", tile())
        face_and_press("down")
        shot(tier, "34-shop-prompt")
        for _ in range(6):
            rt = (status() or {}).get("runtime") or {}
            if not rt.get("dialogueOpen") and not rt.get("ask"):
                break
            subprocess.run(["gjs", "-m", inp, "hold", "0xff1b", "700"], timeout=30)
            time.sleep(1)
        walk(0, 8, KEY["right"], KEY["left"])
        print("AT INN", tile())
        face_and_press("down")
        shot(tier, "34b-inn-prompt")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def capture_sound(tier, w, h):
    # Own process: Preferences is a modal dialog no Control action closes.
    # headless-run forces the memory GSettings backend, so a keyfile one under
    # a scratch dir is shared with the gsettings CLI for the muted shot; Tab
    # walks focus down, which scrolls the Sound group into view.
    scratch = tempfile.mkdtemp(prefix="sound-")
    genv = {**ENV, "XDG_CONFIG_HOME": os.path.join(scratch, "cfg"),
            "GSETTINGS_BACKEND": "keyfile", "GSETTINGS_SCHEMA_DIR": os.path.join(CO, "apps/maker-gjs/data")}
    p = subprocess.Popen([BIN], env=genv, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        act("preferences", scope="app")
        time.sleep(1.5)
        steps = []
        for _ in range(int(os.environ.get("SOUND_TABS", "12"))):
            steps += ["key", "0xff09"]
        subprocess.run(["gjs", "-m", os.path.join(os.environ["HEADLESS_RUN_LIB"], "headless-input.js"), *steps, "wait", "800"],
                       capture_output=True, text=True, timeout=60)
        shot(tier, "32-sound-prefs")
        if not ONLY or "32b-sound-prefs-muted" in ONLY:
            subprocess.run(["gsettings", "set", "org.pixelrpg.maker", "audio-muted", "true"], env=genv, check=True)
            time.sleep(1)
            shot(tier, "32b-sound-prefs-muted")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()
        shutil.rmtree(scratch, ignore_errors=True)


def picker_project():
    # A practice game: one thing with a play-sound action,
    # one with an item that has a pickup sound.
    root = practice_game("picker-")
    path = os.path.join(root, "game-project.json")
    with open(path) as f:
        game = json.load(f)
    game["items"] = [{"id": "potion", "name": "Red potion", "kind": "thing"}]
    game.setdefault("gameSystems", {})["combat-action"] = {"enabled": True}
    for e in game["entityLibrary"]:
        if e["id"] == "visitor":
            e["components"] = [
                {"type": "actions", "actions": [{"id": "a1", "type": "play-sfx", "sound": "step"}]}]
        if e["id"] == "post":
            e["components"] = [
                {"type": "item", "itemId": "potion", "pickupSound": "step"}]
        if e["id"] == "notice":
            e["components"] = [{"type": "weapon", "sound": "step"}]
    with open(path, "w") as f:
        json.dump(game, f)
    return path


def capture_picker(tier, w, h):
    # PICKER_CLICKS = "expandx,expandy;rowx,rowy" in window pixels (per size): the action card chevron, then its sound row, then the picker close button.
    clicks = [tuple(int(v) for v in c.split(",")) for c in os.environ.get("PICKER_CLICKS", "").split(";") if c]
    mw, mh = (int(v) for v in os.environ.get("HEADLESS_RUN_SIZE", "1920x1200").split("x"))
    ox, oy = (mw - w) // 2, (mh - h) // 2
    lib = os.environ["HEADLESS_RUN_LIB"]
    def tap(x, y):
        subprocess.run(["gjs", "-m", os.path.join(lib, "headless-input.js"),
                        "click", str(ox + x), str(oy + y), "wait", "1200"], capture_output=True, text=True, timeout=60)
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", picker_project())
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "world")
        act("open-scene-by-id", MAP)
        wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
        time.sleep(2)
        act("dismiss-toasts")
        for placement, name in (("p-visitor", "33-sound-row"), ("p-post", "33c-item-sound"), ("p-notice", "33d-weapon-sound")):
            act("select-placement", placement)
            act("sheet-page", "selected")
            time.sleep(1.5)
            if w < 600:
                subprocess.run(["gjs", "-m", os.path.join(lib, "headless-input.js"),
                                "drag", str(ox + w // 2), str(oy + 407), str(ox + w // 2), str(oy + 40), "wait", "1200"],
                               capture_output=True, text=True, timeout=60)
            if name == "33d-weapon-sound" and w < 600:  # the weapon card is tall: scroll its sound row into view
                tabs = []
                for _ in range(int(os.environ.get("WEAPON_TABS", "17"))):
                    tabs += ["key", "0xff09"]
                subprocess.run(["gjs", "-m", os.path.join(lib, "headless-input.js"), *tabs, "wait", "1200"],
                               capture_output=True, text=True, timeout=120)
            if name == "33-sound-row" and len(clicks) >= 2:
                tap(*clicks[0])  # expand the action card
                time.sleep(1.5)
            shot(tier, name)
            if name == "33-sound-row" and len(clicks) >= 2:
                tap(*clicks[1])  # open the picker
                shot(tier, "33b-sound-picker")
                if len(clicks) >= 3:
                    tap(*clicks[2])  # the picker's close button
                else:
                    subprocess.run(["gjs", "-m", os.path.join(lib, "headless-input.js"), "key", "0xff1b", "wait", "800"],
                                   capture_output=True, text=True, timeout=30)
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def capture_music(tier, w, h):
    # MUSIC_CLICKS = "rowx,rowy;menux,menuy;clearx,cleary;undox,undoy" in window pixels (per size):
    # the Music row, its "..." button, the Clear button of that menu, the Undo button of the toast, the picker close button.
    clicks = [tuple(int(v) for v in c.split(",")) for c in os.environ.get("MUSIC_CLICKS", "").split(";") if c]
    mw, mh = (int(v) for v in os.environ.get("HEADLESS_RUN_SIZE", "1920x1200").split("x"))
    ox, oy = (mw - w) // 2, (mh - h) // 2
    lib = os.environ["HEADLESS_RUN_LIB"]
    def tap(x, y):
        subprocess.run(["gjs", "-m", os.path.join(lib, "headless-input.js"),
                        "click", str(ox + x), str(oy + y), "wait", "1200"], capture_output=True, text=True, timeout=60)
    root = practice_game("music-")
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", os.path.join(root, "game-project.json"))
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "world")
        act("select-scene", MAP)
        if w < 600:
            act("toggle-map-sidebar")
        act("dismiss-toasts")
        time.sleep(1)
        shot(tier, "34-music-row")
        if len(clicks) >= 5:
            tap(*clicks[0])  # open the picker
            shot(tier, "34b-music-picker")
            tap(*clicks[4])  # the picker's close button
            tap(*clicks[1])  # the row's menu
            tap(*clicks[2])  # Clear
            shot(tier, "34c-music-cleared")
            tap(*clicks[3])  # Undo
            shot(tier, "34d-music-undone")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def blocks_project():
    # A practice game with a flag and one placement per block row,
    # each holding only that action so its row sits at the top of the inspector.
    root = practice_game("blocks-")
    path = os.path.join(root, "game-project.json")
    with open(path) as f:
        game = json.load(f)
    de = args.lang == "de"
    if args.lang:
        game["languages"] = {"default": args.lang, "others": [l for l in ("en", "de") if l != args.lang]}
    game["flags"] = [{"id": "gate", "name": "Tor offen" if de else "Gate open", "kind": "yes-no",
                      "initial": False, "scope": "game"}]
    with open(path, "w") as f:
        json.dump(game, f)
    step = lambda i: {"id": f"wait-{i}", "type": "wait", "ms": 500}
    blocks = {
        "p-notice": {"id": "if-1", "type": "if", "condition": {"type": "flag-is", "flag": "gate"},
                           "then": [step(1), step(2)], "otherwise": []},
        "p-post": {"id": "repeat-1", "type": "repeat", "times": 3, "actions": [step(1)]},
        "p-bell": {"id": "stop-1", "type": "stop"},
    }
    mpath = os.path.join(root, "maps", f"{MAP}.json")
    with open(mpath) as f:
        mp = json.load(f)
    for pl in mp["objectPlacements"]:
        if pl["id"] in blocks:
            pl.pop("defId", None)
            pl["inline"] = {"id": pl["id"][2:], "name": pl["id"][2:], "components": [
                {"type": "actions", "actions": [blocks[pl["id"]]]}]}
    with open(mpath, "w") as f:
        json.dump(mp, f)
    return path


def capture_blocks(tier, w, h):
    # The `if`, `repeat` and `stop` rows expanded, and the open "Add action"
    # chooser. BLOCK_CLICKS = "rowx,rowy;addx,addy" in window pixels (per size):
    # the action row, then the "Add action" button.
    mw, mh = (int(v) for v in os.environ.get("HEADLESS_RUN_SIZE", "1920x1200").split("x"))
    ox, oy = (mw - w) // 2, (mh - h) // 2
    lib = os.path.join(os.environ["HEADLESS_RUN_LIB"], "headless-input.js")

    def pointer(*steps):
        subprocess.run(["gjs", "-m", lib, *map(str, steps), "wait", "1200"], capture_output=True, text=True, timeout=60)

    phone = w < 600
    row, add = ((180, 387), (330, 337)) if phone else ((1100, 340), (1240, 291))
    if os.environ.get("BLOCK_CLICKS"):
        row, add = (tuple(int(v) for v in c.split(",")) for c in os.environ["BLOCK_CLICKS"].split(";"))
    project = blocks_project()
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", project)
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "world")
        act("open-scene-by-id", MAP)
        wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
        time.sleep(2)
        for placement, name in (("p-notice", "35-if-row"), ("p-post", "35b-repeat-row"),
                                ("p-bell", "35c-stop-row")):
            act("dismiss-toasts")
            act("select-placement", placement)
            act("sheet-page", "selected")
            time.sleep(1.5)
            if phone and name == "35-if-row":  # the phone sheet opens low: drag its handle up
                pointer("drag", ox + w // 2, oy + h * 407 // 720, ox + w // 2, oy + 40)
            pointer("click", ox + row[0], oy + row[1])
            shot(tier, name)
        pointer("click", ox + add[0], oy + add[1])
        shot(tier, "35d-add-menu")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()



def routines_project():
    # A practice game with two routines: both signs run the first,
    # which runs the second.
    root = practice_game("routines-")
    path = os.path.join(root, "game-project.json")
    with open(path) as f:
        game = json.load(f)
    de = args.lang == "de"
    t = lambda en, d: d if de else en
    game["languages"] = {"default": args.lang or "en", "others": []}
    game["routines"] = [
        {"id": "hello", "name": t("Say hello", "Hallo sagen"), "note": t("For every sign", "Für alle Schilder"),
         "actions": [{"id": "call-1", "type": "call-routine", "routineId": "chime"},
                     {"id": "text-1", "type": "show-text", "text": t("Hello, traveller!", "Hallo, du!")}]},
        {"id": "chime", "name": t("Ring the bell", "Glocke läuten"),
         "actions": [{"id": "sfx-1", "type": "play-sfx", "sound": "confirm"}]}]
    for entity in game["entityLibrary"]:
        if entity["id"] in ("notice", "post"):
            for component in entity["components"]:
                if component["type"] == "actions":
                    component["actions"].append({"id": "call-1", "type": "call-routine", "routineId": "hello"})
    with open(path, "w") as f:
        json.dump(game, f)
    return os.path.join(root, "game-project.json")


def capture_routines(tier, w, h):
    # Game > Routines empty and filled, one routine's page, its "Run a
    # routine" card and the picker over it. ROUTINE_CLICKS =
    # "cardx,cardy;rowx,rowy" in window pixels (per size).
    mw, mh = (int(v) for v in os.environ.get("HEADLESS_RUN_SIZE", "1920x1200").split("x"))
    ox, oy = (mw - w) // 2, (mh - h) // 2
    lib = os.path.join(os.environ["HEADLESS_RUN_LIB"], "headless-input.js")

    def tap(x, y):
        subprocess.run(["gjs", "-m", lib, "click", str(ox + x), str(oy + y), "wait", "1500"],
                       capture_output=True, text=True, timeout=60)

    card, row = ((180, 350), (150, 405)) if w < 600 else ((570, 350), (560, 405))
    if os.environ.get("ROUTINE_CLICKS"):
        card, row = (tuple(int(v) for v in c.split(",")) for c in os.environ["ROUTINE_CLICKS"].split(";"))
    for name, project in (("38-routines-empty", STARTER), (None, routines_project())):
        if name and ONLY and name not in ONLY:
            continue
        p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
        try:
            if not wait(lambda s: s.get("mapped"), 90):
                sys.exit("app never came up")
            call("ResizeWindow", str(w), str(h))
            time.sleep(1.5)
            call("OpenProject", project)
            wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
            time.sleep(2)
            act("mode", "game")
            act("game-section", "routines")
            act("dismiss-toasts")
            if name:
                shot(tier, name)
                continue
            shot(tier, "38b-routines-list")
            act("edit-routine", "hello")
            time.sleep(1.5)
            shot(tier, "38c-routine-page")
            tap(w // 2, 103)  # the first click of a fresh headless session is lost: spend it on the title
            tap(*card)
            shot(tier, "38d-routine-card")
            tap(*row)
            shot(tier, "38e-routine-picker")
        finally:
            p.terminate()
            try:
                p.wait(10)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()


def looks_project():
    # A practice game with one routine per state of the "Look at
    # something" card: a picked thing, a place, a thing that is gone.
    root = practice_game("looks-")
    path = os.path.join(root, "game-project.json")
    with open(path) as f:
        game = json.load(f)
    de = args.lang == "de"
    t = lambda en, d: d if de else en
    game["languages"] = {"default": args.lang or "en", "others": []}
    look = lambda name, **fields: {"id": name[0], "name": name[1],
                                   "actions": [{"id": "look-1", "type": "camera-look-at", "easeMs": 700, **fields}]}
    game["routines"] = [
        look(("thing", t("Show the sign", "Schild zeigen")), target="placement", targetPlacementId="p-notice"),
        look(("place", t("Show the field", "Feld zeigen")), target="tile", tileX=21, tileY=20),
        look(("gone", t("Show the chest", "Truhe zeigen")), target="placement", targetPlacementId="p-removed"),
    ]
    with open(path, "w") as f:
        json.dump(game, f)
    return os.path.join(root, "game-project.json")


def capture_looks(tier, w, h):
    # The card of a look in a routine, for each state, and the thing picker
    # over it. LOOK_CLICKS = "cardx,cardy;rowx,rowy" in window pixels. A
    # resized window is not always re-centred, so give the phone tier a monitor
    # of its own size (--size 360x720, LOOK_TIER=phone-360).
    mw, mh = (int(v) for v in os.environ.get("HEADLESS_RUN_SIZE", "1920x1200").split("x"))
    ox, oy = (mw - w) // 2, (mh - h) // 2
    lib = os.path.join(os.environ["HEADLESS_RUN_LIB"], "headless-input.js")

    def tap(x, y):
        subprocess.run(["gjs", "-m", lib, "click", str(ox + x), str(oy + y), "wait", "1500"],
                       capture_output=True, text=True, timeout=60)

    card, row = ((180, 355), (150, 458)) if w < 600 else ((570, 350), (560, 455))
    if os.environ.get("LOOK_CLICKS"):
        card, row = (tuple(int(v) for v in c.split(",")) for c in os.environ["LOOK_CLICKS"].split(";"))
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", looks_project())
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "game")
        act("game-section", "routines")
        act("dismiss-toasts")
        first = True
        for routine, name in (("thing", "39-look-card-thing"), ("place", "39c-look-card-place"),
                              ("gone", "39d-look-card-missing")):
            act("edit-routine", routine)
            time.sleep(1.5)
            if first:
                tap(w // 2, 103)  # the first click of a fresh headless session is lost: spend it on the title
                first = False
            tap(*card)
            shot(tier, name)
            if routine == "thing":
                tap(*row)
                shot(tier, "39b-look-picker")
                subprocess.run(["gjs", "-m", lib, "key", "0xffe1", "key", "0xff1b", "wait", "1000"],
                               capture_output=True, text=True, timeout=60)
            subprocess.run(["gjs", "-m", lib, "key", "0xffe1", "key", "0xff1b", "wait", "1500"],
                           capture_output=True, text=True, timeout=60)
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def skip_project():
    # A practice game that plays a scene after the first step down:
    # the visitor talks, the camera looks at the post, both walk.
    root = practice_game("skip-")
    path = os.path.join(root, "game-project.json")
    with open(path) as f:
        game = json.load(f)
    game["languages"] = {"default": args.lang or "en", "others": [l for l in ("en", "de") if l != (args.lang or "en")]}
    for entity in game["entityLibrary"]:
        if entity["id"] == "visitor":
            entity["components"].append({"type": "movement", "tilesPerSec": 3})
    with open(path, "w") as f:
        json.dump(game, f)
    walk = lambda who, *steps: {"id": f"walk-{who}", "type": "move-route",
                                **({"target": "player"} if who == "player" else {"target": "placement", "targetPlacementId": who}),
                                "steps": [{"kind": "walk", "dir": d, "tiles": n} for d, n in steps]}
    scene = [{"id": "hello", "type": "show-text", "speaker": {"en": "Visitor", "de": "Besuch"},
              "text": {"en": "There you are! Come, I want to show you the pond.",
                       "de": "Da bist du ja! Komm, ich zeige dir den Teich."}},
             walk("p-visitor", ("left", 2)),
             {"id": "look", "type": "camera-look-at", "target": "placement", "targetPlacementId": "p-post"},
             {"id": "pause", "type": "wait", "ms": 1000},
             walk("player", ("down", 1), ("left", 1)),
             {"id": "seen", "type": "set-flag", "flag": "pond", "value": True}]
    mpath = os.path.join(root, "maps", f"{MAP}.json")
    with open(mpath) as f:
        kmap = json.load(f)
    for pl in kmap["objectPlacements"]:
        if pl["id"] == "p-bell":
            # One step below the tile the hero starts on.
            pl["tileX"], pl["tileY"] = 11, 12
            pl["inline"]["components"] = [
                {"type": "trigger", "on": "walk-onto", "once": True}, {"type": "actions", "actions": scene}]
    with open(mpath, "w") as f:
        json.dump(kmap, f)
    return path


def capture_skip(tier, w, h):
    # The Skip control over a text box, and the game right after a back
    # gesture has pressed it. HOLD_INPUT is an input script whose `hold`
    # takes a key and milliseconds, as for the other shots inside a run.
    inp = os.environ.get("HOLD_INPUT", os.path.join(os.environ["HEADLESS_RUN_LIB"], "headless-input.js"))
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", skip_project())
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "world")
        act("open-scene-by-id", MAP)
        wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
        time.sleep(2)
        act("dismiss-toasts")
        act("play-from-start")
        time.sleep(2)
        subprocess.run(["gjs", "-m", inp, "hold", "0xff54", "900"], timeout=30)
        if not wait(lambda s: (s.get("runtime") or {}).get("skipOffered"), 15):
            print("SHOT FAIL", tier, "the Skip control never came up")
        shot(tier, "40-skip-control")
        act("back")
        shot(tier, "40b-skip-done")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def walks_project():
    # A practice game with one routine per state of the "Make someone
    # walk" card: a way to walk, no steps yet, a thing that is gone.
    root = practice_game("walks-")
    path = os.path.join(root, "game-project.json")
    with open(path) as f:
        game = json.load(f)
    de = args.lang == "de"
    t = lambda en, d: d if de else en
    game["languages"] = {"default": args.lang or "en", "others": []}
    walk = lambda name, target, steps: {"id": name[0], "name": name[1], "actions": [
        {"id": "walk-1", "type": "move-route", "target": "placement", "targetPlacementId": target, "steps": steps}]}
    way = [{"kind": "walk", "dir": "up", "tiles": 2}, {"kind": "walk", "dir": "left", "tiles": 1},
           {"kind": "face", "dir": "down"}, {"kind": "pause", "ms": 600}]
    game["routines"] = [
        walk(("way", t("Guard walks home", "Wache geht heim")), "p-visitor", way),
        walk(("empty", t("Guard steps aside", "Wache macht Platz")), "p-visitor", []),
        walk(("gone", t("Chest moves", "Truhe wandert")), "p-removed", way),
    ]
    for entity in game["entityLibrary"]:
        if entity["id"] == "visitor":
            entity["components"].append({"type": "movement", "tilesPerSec": 4})
    with open(path, "w") as f:
        json.dump(game, f)
    return os.path.join(root, "game-project.json")


def capture_walks(tier, w, h):
    # The card of a walk in a routine, the steps page with and without steps,
    # and the card's warning. WALK_CLICKS = "cardx,cardy;wayx,wayy;emptyx,emptyy"
    # in window pixels. Run one size per monitor, as for the camera card.
    mw, mh = (int(v) for v in os.environ.get("HEADLESS_RUN_SIZE", "1920x1200").split("x"))
    ox, oy = (mw - w) // 2, (mh - h) // 2
    lib = os.path.join(os.environ["HEADLESS_RUN_LIB"], "headless-input.js")

    def tap(x, y):
        subprocess.run(["gjs", "-m", lib, "click", str(ox + x), str(oy + y), "wait", "1500"],
                       capture_output=True, text=True, timeout=60)

    def back():
        subprocess.run(["gjs", "-m", lib, "key", "0xffe1", "key", "0xff1b", "wait", "1500"],
                       capture_output=True, text=True, timeout=60)

    card, way, empty = ((180, 355), (180, 520), (180, 520)) if w < 600 else ((570, 350), (640, 520), (640, 520))
    if os.environ.get("WALK_CLICKS"):
        card, way, empty = (tuple(int(v) for v in c.split(",")) for c in os.environ["WALK_CLICKS"].split(";"))
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", walks_project())
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "game")
        act("game-section", "routines")
        act("dismiss-toasts")
        first = True
        for routine, name, row, steps_name in (("way", "41-walk-card", way, "41b-walk-steps"),
                                               ("empty", None, empty, "41c-walk-steps-empty"),
                                               ("gone", "41d-walk-card-warning", None, None)):
            act("edit-routine", routine)
            time.sleep(1.5)
            if first:
                tap(w // 2, 103)  # the first click of a fresh headless session is lost: spend it on the title
                first = False
            tap(*card)
            if name:
                shot(tier, name)
            if row:
                tap(*row)
                shot(tier, steps_name)
                back()
            back()
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def pages_project():
    # A practice game whose notice holds three levels of
    # blocks (an `if` whose "then" repeats a question with an action in one
    # answer), and an item whose use is an `if` with two steps in it. One
    # language only, so every text row shows the words it holds.
    root = practice_game("pages-")
    path = os.path.join(root, "game-project.json")
    with open(path) as f:
        game = json.load(f)
    de = args.lang == "de"
    t = lambda en, d: d if de else en
    game["languages"] = {"default": args.lang or "en", "others": []}
    game["flags"] = [f for f in game.get("flags", []) if f["id"] not in ("gate", "knocks")] + [
        {"id": "gate", "name": t("Gate open", "Tor offen"), "kind": "yes-no", "initial": True, "scope": "game"},
        {"id": "knocks", "name": t("Knocks", "Klopfer"), "kind": "number", "initial": 0, "scope": "game"}]
    game["items"] = (game.get("items") or []) + [{"id": "apple", "name": t("Apple", "Apfel"), "kind": "thing", "price": 5,
        "use": {"consumed": True, "actions": [{"id": "if-1", "type": "if", "condition": {"type": "flag-is", "flag": "gate"},
            "then": [{"id": "heal-1", "type": "heal", "amount": 1},
                     {"id": "show-text-1", "type": "show-text", "text": t("Crunchy!", "Knackig!")}]}]}}]
    with open(path, "w") as f:
        json.dump(game, f)
    scene = [{"id": "if-1", "type": "if", "condition": {"type": "flag-is", "flag": "gate"},
              "then": [{"id": "repeat-1", "type": "repeat", "times": 2, "actions": [
                  {"id": "ask-1", "type": "ask", "prompt": t("Knock again?", "Nochmal klopfen?"), "options": [
                      {"id": "ask-1-opt-1", "label": t("Yes", "Ja"), "actions": [
                          {"id": "show-text-1", "type": "show-text", "text": t("Knock knock", "Klopf, klopf")},
                          {"id": "change-counter-1", "type": "change-counter", "flag": "knocks", "amount": 1}]},
                      {"id": "ask-1-opt-2", "label": t("No", "Nein"), "actions": []}]}]}]}]
    mpath = os.path.join(root, "maps", f"{MAP}.json")
    with open(mpath) as f:
        mp = json.load(f)
    for pl in mp["objectPlacements"]:
        if pl["id"] == "p-notice":
            pl.pop("defId", None)
            # The actions first, so the list sits at the top of the inspector.
            pl["inline"] = {"id": "door-scene", "name": t("Door", "Tür"), "components": [
                {"type": "actions", "actions": scene}, {"type": "trigger", "on": "action-button"},
                {"type": "visual", "spriteSetId": "garden", "spriteId": 188}]}
    with open(mpath, "w") as f:
        json.dump(mp, f)
    return path


# What a page's breadcrumb pushes its rows down by, in px, when it takes one
# or two lines.
CRUMB_ONE, CRUMB_TWO = 23, 40


def capture_pages(tier, w, h):
    # Block bodies open as pages: the list with its open `if`, the "then"
    # page, an answer's page three levels down, and an item's use page.
    mw, mh = (int(v) for v in os.environ.get("HEADLESS_RUN_SIZE", "1920x1200").split("x"))
    # mutter re-centres the resized window on the monitor.
    ox, oy = (mw - w) // 2, (mh - h) // 2
    lib = os.path.join(os.environ["HEADLESS_RUN_LIB"], "headless-input.js")

    def tap(*points):
        steps = [v for x, y in points for v in ("click", ox + x, oy + y, "wait", 1500)]
        subprocess.run(["gjs", "-m", lib, *map(str, steps)], capture_output=True, text=True, timeout=90)

    def keys(*syms):
        # The first key of every input session is dropped, so a Shift leads.
        steps = [v for sym in (0xffe1, *syms) for v in ("key", hex(sym))]
        subprocess.run(["gjs", "-m", lib, *steps, "wait", "1500"], capture_output=True, text=True, timeout=60)

    phone = w < 600
    # Window pixels: the inspector's `if` row and its "Then" row, then the
    # dialog's first row, the repeat's "Each time", the first answer's "Then".
    if phone:
        heading, grab, if_row, then_row = (40, 874), (180, 612), (180, 386), (180, 606)
        top = h - 640 + 124
        # The "then" page's crumb is one line, the deeper pages' take two.
        first, each = (180, top + CRUMB_ONE), (180, top + 111 + CRUMB_ONE)
        deeper, answer = (180, top + CRUMB_TWO), (180, top + 166 + CRUMB_TWO)
        apple, change, use_if = (180, 310), (180, 360), (180, h - 38)
    else:
        heading, if_row, then_row = (1000, 290), (1100, 341), (1100, 560)
        first, each = (640, 204 + CRUMB_ONE), (640, 315 + CRUMB_ONE)
        deeper, answer = first, (640, 370 + CRUMB_ONE)
        apple, change, use_if = (790, 310), (790, 360), (640, 745)
    project = pages_project()
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", project)
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "world")
        act("open-scene-by-id", MAP)
        wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
        time.sleep(2)
        act("dismiss-toasts")
        act("select-placement", "p-notice")
        act("sheet-page", "selected")
        time.sleep(1.5)
        if phone:  # a tap on the grabber takes the sheet from Half to Full, once it has settled
            time.sleep(3)
        # The first click of a fresh headless session is lost: spend it on
        # the plain "Actions" heading.
        tap(heading)
        if phone:
            tap(grab)
        tap(if_row)
        shot(tier, "36-block-list")
        tap(then_row, first)
        shot(tier, "36b-branch-page")
        tap(each, deeper, answer)
        shot(tier, "36c-answer-page")
        keys(0xff1b, 0xff1b, 0xff1b)
        act("mode", "game")
        act("game-section", "items")
        act("dismiss-toasts")
        tap(apple, change, use_if)
        # The use list sits below the fold: Tab walks into its "Then" row
        # (scrolling it into view) and Enter opens it, as a keyboard would.
        keys(*([0xff09] * 5), 0xff0d)
        shot(tier, "36d-item-use-page")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def capture_add_chooser(tier, w, h):
    # The "Add action" chooser, opened from the component's own list and from
    # an answer's page (the one where questions are not offered), each at its
    # top and at its end. Same window and click layout as capture_pages, but
    # a 720 px high phone sheet opens half-height and a tap on its grabber
    # takes it up. The end is reached by dragging the chooser's scrollbar.
    mw, mh = (int(v) for v in os.environ.get("HEADLESS_RUN_SIZE", "1920x1200").split("x"))
    # mutter re-centres the resized window on the monitor.
    ox, oy = (mw - w) // 2, (mh - h) // 2
    lib = os.path.join(os.environ["HEADLESS_RUN_LIB"], "headless-input.js")

    def inp(*steps):
        subprocess.run(["gjs", "-m", lib, *map(str, steps)], capture_output=True, text=True, timeout=90)

    def tap(*points):
        inp(*[v for x, y in points for v in ("click", ox + x, oy + y, "wait", 1500)])

    def keys(*syms):
        # The first key of every input session is dropped, so a Shift leads.
        inp(*[v for sym in (0xffe1, *syms) for v in ("key", hex(sym))], "wait", "1500")

    phone = w < 600
    if phone:
        heading, grab, if_row, then_row = (260, 446), (180, 407), (180, 386), (180, 606)
        top = h - 640 + 124
        first, each = (180, top + CRUMB_ONE), (180, top + 111 + CRUMB_ONE)
        deeper, answer = (180, top + CRUMB_TWO), (180, top + 166 + CRUMB_TWO)
        list_add, page_add = (330, 337), (318, top - 46 + CRUMB_TWO)
        to_end = (355, 290, 355, h - 5)
    else:
        heading, if_row, then_row = (1000, 290), (1100, 341), (1100, 560)
        first, each = (640, 204 + CRUMB_ONE), (640, 315 + CRUMB_ONE)
        deeper, answer = first, (640, 370 + CRUMB_ONE)
        list_add, page_add = (1250, 291), (856, 162 + CRUMB_ONE)
        to_end = (824, 220, 824, 660)
    def scroll_to_end():
        x1, y1, x2, y2 = to_end
        inp("drag", ox + x1, oy + y1, ox + x2, oy + y2, "wait", 1500)

    project = pages_project()
    p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
    try:
        if not wait(lambda s: s.get("mapped"), 90):
            sys.exit("app never came up")
        call("ResizeWindow", str(w), str(h))
        time.sleep(1.5)
        call("OpenProject", project)
        wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
        time.sleep(2)
        act("mode", "world")
        act("open-scene-by-id", MAP)
        wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
        time.sleep(2)
        act("dismiss-toasts")
        act("select-placement", "p-notice")
        act("sheet-page", "selected")
        time.sleep(1.5)
        if phone:
            time.sleep(3)
        # The first click of a fresh headless session is lost.
        tap(heading)
        if phone:
            tap(grab)
        tap(list_add)
        shot(tier, "37-add-action-list")
        scroll_to_end()
        shot(tier, "37b-add-action-list-end")
        keys(0xff1b)
        tap(if_row)
        tap(then_row, first)
        tap(each, deeper, answer)
        tap(page_add)
        shot(tier, "37c-add-action-answer")
        scroll_to_end()
        shot(tier, "37d-add-action-answer-end")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def zones_project():
    # A practice game with two painted zones on its first map.
    root = practice_game("zones-")
    path = os.path.join(root, "maps", f"{MAP}.json")
    with open(path) as f:
        mp = json.load(f)
    de = args.lang == "de"

    def blocks(which):
        # Squares of eight tiles all over the map, so every size of window
        # shows both zones wherever its camera stands.
        return [[row, col, min(col + 7, mp["columns"] - 1)]
                for row in range(mp["rows"]) for col in range(0, mp["columns"], 8)
                if (row // 8 + col // 8) % 3 == which]

    mp["zones"] = [
        {"id": "zone-village", "name": "Dorf" if de else "Village", "cells": blocks(0)},
        {"id": "zone-pond", "name": "Teich" if de else "Pond", "cells": blocks(1)},
    ]
    with open(path, "w") as f:
        json.dump(mp, f)
    return os.path.join(root, "game-project.json")


def capture_zones(tier, w, h):
    # The Zones page of a map without zones, then with two and one of them armed.
    for name, project, armed in (("42-zones-empty", PROJECT, ""), ("42b-zones-page", zones_project(), "zone-village")):
        if ONLY and name not in ONLY:
            continue
        p = subprocess.Popen([BIN], env=ENV, stdout=log, stderr=log)
        try:
            if not wait(lambda s: s.get("mapped"), 90):
                sys.exit("app never came up")
            call("ResizeWindow", str(w), str(h))
            time.sleep(1.5)
            call("OpenProject", project)
            wait(lambda s: len(s.get("sceneIds", [])) > 0, 60)
            time.sleep(2)
            act("open-scene-by-id", MAP)
            wait(lambda s: s.get("engineReady") and s.get("activeLayer"), 60)
            for _ in range(3):
                act("dismiss-coach-mark")
            act("dismiss-toasts")
            act("sheet-page", "brush")
            act("edit-zones", armed)
            shot(tier, name)
        finally:
            p.terminate()
            try:
                p.wait(10)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()


for tier, w, h in TIERS:
    if not ONLY or ONLY & set(ZONE_SHOTS):
        capture_zones(tier, w, h)
    if not ONLY or ONLY & set(TIER_SHOTS):
        capture_tier(tier, w, h)
    if not ONLY or ONLY & set(TERRAIN_SHOTS):
        capture_terrain(tier, w, h)
    if not ONLY or ONLY & set(CREDIT_SHOTS):
        capture_credits(tier, w, h)
    if not ONLY or ONLY & set(SHELF_SHOTS):
        capture_shelf(tier, w, h)
    if not ONLY or ONLY & set(LIVE_SHOTS):
        capture_live(tier, w, h)
    if not ONLY or ONLY & set(GFX_SHOTS):
        capture_graphics(tier, w, h)
    if not ONLY or ONLY & set(ADDGFX_SHOTS):
        capture_addgfx(tier, w, h)
    if not ONLY or ONLY & set(NEWMAP_SHOTS):
        capture_newmap(tier, w, h)
    if not ONLY or ONLY & set(DEPTH_SHOTS):
        capture_depth(tier, w, h)
    if not ONLY or ONLY & set(NEWGAME_SHOTS):
        capture_newgame(tier, w, h)

if ONLY and ONLY & set(FLAG_SHOTS):
    for tier, w, h in [("phone-360", 360, 720), ("wide-1920", 1920, 1200)]:
        capture_flags(tier, w, h)

if ONLY and ONLY & set(COND_SHOTS):
    for tier, w, h in [("phone-360", 360, 720), ("wide-1920", 1920, 1200)]:
        capture_conditions(tier, w, h)

if ONLY and ONLY & set(LANG_SHOTS):
    for tier, w, h in [("phone-360", 360, 720), ("wide-1920", 1920, 1200)]:
        capture_languages(tier, w, h)

if ONLY and ONLY & set(USAGE_SHOTS):
    for tier, w, h in [("phone-360", 360, 720), ("wide-1920", 1920, 1200)]:
        capture_flag_usages(tier, w, h)

if ONLY and ONLY & set(MEMORY_SHOTS):
    # Only the tier the monitor matches: the plus button's coordinates are per size.
    tiers = [("phone-360", 360, 720), ("wide-1920", 1920, 1200)]
    for tier, w, h in [t for t in tiers if t[0] == os.environ.get("MEMORY_TIER", t[0])]:
        capture_memory(tier, w, h)

if ONLY and ONLY & set(BEHAVIOUR_SHOTS):
    for tier, w, h in [("phone-360", 360, 720), ("desktop-1280", 1280, 800)]:
        if ONLY & {"30-behaviour-detail", "30b-route-overlay", "30c-route-hidden-in-run"}:
            capture_behaviour(tier, w, h)
        if ONLY & {"30d-new-thing-templates", "30e-new-thing-name"}:
            capture_newthing(tier, w, h)

if ONLY and ONLY & set(SOUND_SHOTS):
    for tier, w, h in [("phone-360", 360, 720), ("desktop-1280", 1280, 800)]:
        capture_sound(tier, w, h)

if ONLY and ONLY & {"33-shop-inspector", "33b-inn-inspector", "33c-shop-line-open"}:
    for tier, w, h in [("phone-360", 360, 720), ("wide-1280", 1280, 800)]:
        capture_economy(tier, w, h)

if ONLY and ONLY & {"34-shop-prompt", "34b-inn-prompt"}:
    capture_economy_live("phone-360", 360, 720)

if ONLY and ONLY & set(ITEM_SHOTS):
    # Only the tier the monitor matches: the click coordinates are per size.
    tiers = [("phone-360", 360, 720), ("desktop-1280", 1280, 800)]
    for tier, w, h in [t for t in tiers if t[0] == os.environ.get("ITEM_TIER", t[0])]:
        capture_items(tier, w, h)

if ONLY and ONLY & set(PICKER_SHOTS):
    tiers = [("phone-360", 360, 720), ("desktop-1280", 1280, 800)]
    for tier, w, h in [t for t in tiers if t[0] == os.environ.get("PICKER_TIER", t[0])]:
        capture_picker(tier, w, h)

if ONLY and ONLY & set(MUSIC_SHOTS):
    tiers = [("phone-360", 360, 720), ("desktop-1280", 1280, 800)]
    for tier, w, h in [t for t in tiers if t[0] == os.environ.get("MUSIC_TIER", t[0])]:
        capture_music(tier, w, h)

if ONLY and ONLY & set(BLOCK_SHOTS):
    # A tall phone window: the sheet then holds an expanded row without scrolling.
    tiers = [("phone-360", 360, 1100), ("desktop-1280", 1280, 800)]
    for tier, w, h in [t for t in tiers if t[0] == os.environ.get("BLOCK_TIER", t[0])]:
        capture_blocks(tier, w, h)

if ONLY and ONLY & set(PAGE_SHOTS):
    # A tall phone window holds the item dialog's use list near its foot.
    tiers = [("phone-360", 360, 1100), ("desktop-1280", 1280, 800)]
    for tier, w, h in [t for t in tiers if t[0] == os.environ.get("PAGE_TIER", t[0])]:
        capture_pages(tier, w, h)

if ONLY and ONLY & set(CHOOSER_SHOTS):
    tiers = [("phone-360", 360, 720), ("desktop-1280", 1280, 800)]
    for tier, w, h in [t for t in tiers if t[0] == os.environ.get("CHOOSER_TIER", t[0])]:
        capture_add_chooser(tier, w, h)

if ONLY and ONLY & set(ROUTINE_SHOTS):
    for tier, w, h in [("phone-360", 360, 720), ("desktop-1280", 1280, 800)]:
        capture_routines(tier, w, h)

if ONLY and ONLY & set(LOOK_SHOTS):
    tiers = [("phone-360", 360, 720), ("desktop-1280", 1280, 800)]
    for tier, w, h in [t for t in tiers if t[0] == os.environ.get("LOOK_TIER", t[0])]:
        capture_looks(tier, w, h)

if ONLY and ONLY & set(SKIP_SHOTS):
    for tier, w, h in [("phone-360", 360, 720), ("phone-landscape", 720, 360), ("desktop-1280", 1280, 800)]:
        capture_skip(tier, w, h)
if ONLY and ONLY & set(WALK_SHOTS):
    tiers = [("phone-360", 360, 720), ("desktop-1280", 1280, 800)]
    for tier, w, h in [t for t in tiers if t[0] == os.environ.get("WALK_TIER", t[0])]:
        capture_walks(tier, w, h)
