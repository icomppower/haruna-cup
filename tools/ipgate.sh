#!/bin/sh
# IP gate: any hit blocks a deploy. Scans tracked files, dist/, and commit messages on this branch.
# P: substrings (case-insensitive). W: whole words, case-sensitive (proper names; variables like f1 are fine), so 'atmosphere' or a hash cannot trip them.
# F1 in the key-binding table (KeyF1 / 'F1' key codes) is skipped.
cd "$(dirname "$0")/.."
P='Initial D|頭文字|イニシャル|Akina|秋名|Arcade Stage|SEGA|Takumi|Fujiwara|Project D|Toyota|Mitsubishi|Nissan|Mazda|Trueno|Lancer|Skyline|Silvia|RX-7|Super Eurobeat|Formula 1|Grand Prix|Tail of the Dragon|Killboy|MF Ghost|Grand Theft Auto|Vice City|Rockstar|Leonida|Hard Rock|Caesars|Bellagio|Wynn|Venetian|Flamingo|Mirage|Fontainebleau'
W='F1|GTA|MGM|Sphere'
KEYS="KeyF1|'F1'|\"F1\""
# Real street names are geography, not IP: a P hit directly followed by a street suffix ("East Flamingo Road") is allowed.
# Each match is checked alone (-o), so a one-line JSON file cannot hide a hotel name behind a street on the same line.
ST='Road|Rd|Avenue|Ave|Drive|Dr|Street|St|Lane|Ln|Way|Boulevard|Blvd|Parkway|Pkwy'
export P ST
hits=0
scan() { grep -oIinE "($P)( ($ST))?" "$@" 2>/dev/null | grep -vE " ($ST)\$"; grep -InwE "$W" "$@" 2>/dev/null | grep -vE "$KEYS"; }
echo "== tracked files =="; git ls-files -z | xargs -0 sh -c 'grep -oIinE "($P)( ($ST))?" "$@" 2>/dev/null | grep -vE " ($ST)\$"; grep -InwE "$0" "$@" 2>/dev/null' "$W" | grep -v '^tools/ipgate.sh' | grep -vE "$KEYS" | grep . && hits=1
echo "== file names =="; git ls-files | grep -iE "$P" && hits=1; git ls-files | grep -wE "$W" && hits=1
echo "== dist =="; [ -d dist ] && { scan -r dist | grep . && hits=1; }
echo "== dist binaries =="; [ -d dist ] && { grep -raoiE "($P)( ($ST))?" dist | grep -vE " ($ST)\$" && hits=1; }   # whole-word list skipped: 2-3 letter words match random bytes
echo "== commit messages =="; git log --format='%h %s %b' | grep -iE "$P" && hits=1; git log --format='%h %s %b' | grep -wE "$W" && hits=1
[ $hits = 0 ] && echo "IP GATE PASS" || { echo "IP GATE FAIL"; exit 1; }
