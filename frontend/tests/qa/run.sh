#!/bin/sh
# Run from app/frontend with an existing dedicated ego-browser TaskSpace after reading its guide.
set -eu
case "$1" in auth|transactions|before) ;; *) exit 2 ;; esac
case "$2" in build/qa-*) ;; *) exit 2 ;; esac
test -f "$2/index.html"
output=$(
{
  node -e 'console.log("const [suite,buildRoot,spaceName]="+JSON.stringify(process.argv.slice(1)))' "$1" "$PWD/$2" "$3"
  cat tests/qa/space.mjs
  if [ "$1" != auth ]; then cat tests/qa/transactions.mjs; fi
  cat tests/qa/finish.mjs
} | ego-browser nodejs
)
printf '%s\n' "$output"
printf '%s\n' "$output" | grep -qx "PASS $1"
