#!/bin/sh
# Runs the sections of the test at the same time. Exits with an error if any of them fails
cd "$(dirname "$0")"; d=$(mktemp -d); all="physics examples faults margins measured random code language"
for p in $all; do (timeout 60 node test.js $p > "$d/$p" 2>&1; echo "exit $p: $?" >> "$d/$p") & done; wait
for p in $all; do cat "$d/$p"; done; ! grep -q '^exit .*: [^0]' "$d"/*
