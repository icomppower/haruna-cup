// The one list of event courses. The build ships only the track folders named here, and the page loads only the
// picked course's folder. Adding a course: docs/ADD-COURSE.md.
//   id      stored in runs.course; also the ?course= value, the Realtime channel name and the replay filter. Never rename.
//   track   folder under tracks/
//   dir     'fwd' or 'rev' (the course's second direction)
//   variant optional road variant from the course's meta.json "variants" (not the first one, which is the default)
//   race    id of a race in the course's meta.json, or leave it out and give s0 / s1 (metres along the driving
//           direction) for a section of the road
//   name    the real place name; label: what the board calls the run
//   tune    per-course overrides for TUNE.event (src/sim.js); {} unless the novice check needs one
export const COURSES = [
  { id: 'haruna-sprint', track: 'haruna', dir: 'fwd', race: 'sprint', name: 'Haruna', label: 'hairpin sprint', tune: {} },
  { id: 'akagi-down', track: 'akagi', dir: 'rev', s0: 1800, s1: 3800, name: 'Akagi', label: 'downhill sprint', tune: {} },
  { id: 'myogi-down', track: 'myogi', dir: 'fwd', s0: 3750, s1: 5750, name: 'Myogi', label: 'downhill sprint', tune: {} },
  { id: 'usui-down', track: 'usui', dir: 'rev', s0: 5900, s1: 7900, name: 'Usui', label: 'downhill sprint', tune: {} },
  { id: 'irohazaka-up', track: 'iroha-up', dir: 'fwd', s0: 5300, s1: 7300, name: 'Irohazaka', label: 'uphill sprint', tune: {} },
  { id: 'hakone-nanamagari', track: 'hakone-nanamagari', dir: 'rev', s0: 950, s1: 2950, name: 'Hakone', label: 'Nanamagari sprint', tune: {} },
];
export const pickCourse = id => COURSES.find(c => c.id === id) || null;
// call after tr.course is set and before createDrive: the section to race and the per-course assists
export function applyCourse(tr, C, TUNE) {
  if (C.s0 != null) tr.course.races = [{ id: 'event', name: C.label, s0: C.s0, s1: C.s1 }];
  Object.assign(TUNE.event, C.tune || {});
}
export const raceIndex = (drive, C) => C.s0 != null ? 0 : Math.max(0, drive.COURSES.findIndex(r => r.race === C.race));
