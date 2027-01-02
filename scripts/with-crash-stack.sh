#!/usr/bin/env bash
#
# Runs a command, and a GJS process below it that dies of a signal says where:
# `scripts/with-crash-stack.sh <command> [args…]`. It prints the C stack of every
# thread and the JavaScript stack, then dies as it would have. For CI, where a
# crash that comes once in forty runs leaves nothing else behind; at a desk
# nobody has it unless they call it. Needs gcc and elfutils (`eu-stack`).
set -euo pipefail

for tool in gcc eu-stack; do
  command -v "$tool" >/dev/null || { echo "with-crash-stack: $tool is not installed" >&2; exit 2; }
done

dir="$(mktemp -d)"
trap 'rm -rf "$dir"' EXIT
gcc -shared -fPIC -O1 -g0 -Wall -Werror -o "$dir/crash-stack.so" "$(dirname "$0")/crash-stack.c"
LD_PRELOAD="$dir/crash-stack.so${LD_PRELOAD:+:$LD_PRELOAD}" "$@"
