#!/usr/bin/env bash
#
# Runs a command on a screen of its own that nobody sees, for the display
# suites in CI: `scripts/with-display.sh <command> [args…]`.
#
# labwc, because its windows float at the size they ask for, dialogs open, and
# it needs neither a seat nor a GPU. The others were tried in CI's image:
# `gtk4-broadwayd` draws no frame after the first without a client, so 39 tests
# left themselves out; weston 15 crashes on a menu that opens before its window
# has drawn; mutter wants logind.
set -euo pipefail

for tool in labwc wlr-randr; do
  command -v "$tool" >/dev/null || { echo "with-display: $tool is not installed" >&2; exit 2; }
done

dir="$(mktemp -d)"
labwc_pid=
cleanup() {
  if [ -n "$labwc_pid" ]; then
    kill "$labwc_pid" 2>/dev/null || true
    wait "$labwc_pid" 2>/dev/null || true
  fi
  rm -rf "$dir"
}
trap cleanup EXIT

# A runtime folder of its own: suites side by side must not share a focus.
export XDG_RUNTIME_DIR="$dir/run"
mkdir -m 700 "$XDG_RUNTIME_DIR" "$dir/config"
WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 WLR_RENDERER=pixman \
  labwc -C "$dir/config" >"$dir/labwc.log" 2>&1 &
labwc_pid=$!

export WAYLAND_DISPLAY=wayland-0
unset DISPLAY
# A script that opens windows itself stays here (`screen.mjs`).
export PIXELRPG_HAS_SCREEN=1
# Its own size is 1280x720, too low for the tallest window of the specs.
for _ in $(seq 50); do
  wlr-randr --output HEADLESS-1 --custom-mode 1920x1200 >/dev/null 2>&1 && ready=1 && break
  sleep 0.1
done
[ -n "${ready:-}" ] || { echo "with-display: labwc did not come up" >&2; cat "$dir/labwc.log" >&2; exit 2; }

# Windows draw with cairo, which is quicker here than GL in software. A map in a
# window needs GL all the same: without it `Gtk.GLArea` waits for ever and says nothing.
if [ -n "${PIXELRPG_DISPLAY_GL:-}" ]; then
  GDK_BACKEND=wayland GDK_DISABLE=vulkan GSK_RENDERER=cairo LIBGL_ALWAYS_SOFTWARE=1 GALLIUM_DRIVER=llvmpipe "$@"
else
  GDK_BACKEND=wayland GDK_DISABLE=gl,vulkan GSK_RENDERER=cairo "$@"
fi
