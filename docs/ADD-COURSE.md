# Add one course

Follow these steps in order, in this repo's folder. Change nothing that is not listed here.
Source of course files, read only: `/Volumes/New Volume/projects/touge-track`. Copy files from it; run no git
command in it.

## The courses

| Thread | id | track | dir | name | label |
|---|---|---|---|---|---|
| Add Akagi | `akagi-down` | `akagi` | `rev` | `Akagi` | `downhill sprint` |
| Add Myogi | `myogi-down` | `myogi` | `fwd` | `Myogi` | `downhill sprint` |
| Add Usui | `usui-down` | `usui` | `rev` | `Usui` | `downhill sprint` |
| Add Irohazaka uphill | `irohazaka-up` | `iroha-up` | `fwd` | `Irohazaka` | `uphill sprint` |

`track` is the source id in touge-track (`tracks/<track>/`). `id` is what the database stores for every run: never
change it after it ships. `name` is the real place name, spelled exactly as in the table. Use no other name for any
mountain, anywhere (code, comments, commit message).

## Steps

1. Copy the course folder (8 files: `env.json far.jpg far_h.u16 meta.json near_d.u8 near_h.u16 track.f32 track.json`):

   ```sh
   cp -R "/Volumes/New Volume/projects/touge-track/tracks/<track>" tracks/<track>
   ```

   `tracks/index.json` already lists every course. Do not edit it.

2. `.gitignore`: add one line `!tracks/<track>` directly under `!tracks/haruna`.

3. Pick the section to race. Copy the two numbers it prints:

   ```sh
   node tools/novice.mjs --pick <track> <dir>
   ```

4. `src/courses.js`: add one line at the end of the `COURSES` list, after the last entry. Leave every other line alone.

   ```js
   { id: '<id>', track: '<track>', dir: '<dir>', s0: <s0>, s1: <s1>, name: '<name>', label: '<label>', tune: {} },
   ```

5. Run the checks. All four must pass.

   ```sh
   node tools/novice.mjs <id>        # last line: NOVICE PASS <id>
   node tools/build.mjs              # prints: built <n> bytes js
   sh tools/ipgate.sh                # last line: IP GATE PASS
   node tools/pagecheck.mjs <id>     # last line: PAGE CHECK PASS <id>
   ```

6. Commit. Only these paths may be in the commit: `.gitignore`, `src/courses.js`, `tracks/<track>/`.

   ```sh
   git add .gitignore src/courses.js tracks/<track>
   git commit -m "Add <name> <label>"
   ```

   Do not push. Do not deploy. Do not merge.

## If a check fails

- `novice` fails on "no stuck moment" or "finishes the course": set per-course event values in that course's `tune`,
  one change at a time, re-running `novice` after each, in this order. Stop at the first that passes.
  1. `tune: { brakeOver: 1.0 }`
  2. `tune: { brakeOver: 0.95 }`
  3. `tune: { brakeOver: 0.95, lockHi: 0.45 }`

  `tune` only takes keys that exist in `TUNE.event` in `src/sim.js`. Never edit `src/sim.js` itself.
- `novice` fails on the time: the section is wrong. Re-run step 3 and check the numbers were copied exactly.
- `build` says a track folder is missing: step 1 was skipped or `<track>` is misspelled.
- `ipgate` fails: it prints the file and the word. If the hit is inside `tracks/<track>/`, stop and report it; do not
  edit course data or the gate.
- `pagecheck` fails: report the failing line exactly as printed.
- Anything else, or still failing after the list above: stop and report the exact output. Do not try other fixes.

## Never

- Edit any file other than `.gitignore` and `src/courses.js`, or add files outside `tracks/<track>/`.
- Rename or reorder existing `COURSES` entries, or change the Haruna entry.
- Touch Supabase (tables, functions, keys), `.env.local`, or anything under `dist/.vercel`.
- Print, log or commit any key.

## Setup a fresh worktree needs (the factory script does this before you start)

`pnpm install`, a copy of the main checkout's `.env.local` (Supabase URL and publishable key, read by the build), and
`tracks/haruna/` is already tracked. Playwright's Chromium is shared from the machine's cache.
