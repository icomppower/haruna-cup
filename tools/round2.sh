#!/bin/sh
# usage: tools/round2.sh <n>  -> shots/p2r<n>/{park,run,native,critic}   (phase 2 critic set: car, lighting, chase cam)
set -e
D=shots/p2r$1; rm -rf $D; mkdir -p $D/critic
node tools/build.mjs
node tools/cap.mjs $D/park --park "3050,-1.6,0,0.3,0,6,-40,1.3,42;3050,-1.6,0,0.3,0,6,150,1.5,42;3050,-1.6,0,0,0,5.5,90,1.0,42;5606,-1.6,0,0,1,6.5,-30,1.3,42;5606,-1.6,0,0,1,6.5,155,1.6,42;1330,2.0,-25,0.4,0,7,200,2.2,42" | grep -E "errors|page" || true
T="15 40 65 90 115 140 165 190 215 240 265 290"
F=""; for t in $T; do F="$F$t,0;"; done; for t in $T; do F="$F$t,1;"; done
node tools/cap.mjs $D/run --w 1280 --h 720 --bot "${F%;}" | grep -E "errors|page" || true
node tools/cap.mjs $D/native --bot "48.6,0;199.5,0;203,0;48.6,1;196,1;199.5,1;203,1;120,1,bumper;203,0,bumper" | grep -E "errors|page|slip" || true
node tools/cap.mjs $D/poses --poses | grep -E "errors|page" || true
node tools/prep2.mjs $D
