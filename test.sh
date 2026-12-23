#!/bin/sh
# Kör testets fyra delar samtidigt
cd "$(dirname "$0")"; d=$(mktemp -d); for p in fysik exempel fel slump; do (timeout 60 node test.js $p > $d/$p 2>&1; echo "slut $p: $?" >> $d/$p) & done; wait; cat $d/fysik $d/exempel $d/fel $d/slump
