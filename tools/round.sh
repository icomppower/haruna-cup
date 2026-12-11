#!/bin/sh
# usage: tools/round.sh <n>  -> shots/r<n>/{raw,run,burst,critic}
set -e
D=shots/r$1; rm -rf $D; mkdir -p $D
node tools/build.mjs
node tools/pathcheck.mjs
node tools/cap.mjs $D/raw --poses | grep -E "errors|page" || true
T="2.5 7.5 12.5 17.5 22.5 27.5 32.5 37.5 42.5 47.5 52.5 57.5"
F=""; for t in $T; do F="$F$t,0;$t,1;"; done
node tools/cap.mjs $D/run --w 1280 --h 720 --fly "${F%;}" | grep -E "errors|page" || true
node tools/cap.mjs $D/burst --fly "15,0;15.0167,0;15.0333,0;40,1;40.0167,1;40.0333,1" | grep -E "errors|page" || true
node tools/prep.mjs $D
