#!/usr/bin/env bash
#
# Plays the example in the browsers again and again, to see whether anything
# depends on the clock: `scripts/play-often.sh <times> <command> [args…]`, the
# command being a call of `play-in-browser.mjs`. What a red one said and had on
# screen is kept in `apps/game-browser/dist/played-often/<n>/`.
set -euo pipefail

times="$1"
shift
page="$(dirname "$0")/../apps/game-browser/dist"
kept="$page/played-often"
rm -rf "$kept"
mkdir -p "$kept"

red=0
for n in $(seq "$times"); do
  start=$SECONDS
  if "$@" >"$kept/$n.log" 2>&1; then
    rm "$kept/$n.log"
    echo "✔ $n ($((SECONDS - start)) s)"
  else
    red=$((red + 1))
    mkdir "$kept/$n"
    mv "$kept/$n.log" "$kept/$n/said.log"
    if [ -d "$page/played" ]; then cp -r "$page/played" "$kept/$n/"; fi
    echo "✗ $n ($((SECONDS - start)) s)"
    tail -n 30 "$kept/$n/said.log"
  fi
done

said="$red of $times not green: \`$*\`"
echo "$said"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "$said" >>"$GITHUB_STEP_SUMMARY"; fi
[ "$red" -eq 0 ]
