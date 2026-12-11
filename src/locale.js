// Locale kits: what the roadside looks like and how it behaves, per region. Pure data (browser + Node).
//   jp       Japan touge (Haruna as built): left-hand traffic, white centre line, concrete side gutters on the cut
//            side, guardrail on the valley side, JP curve signs and mirrors, cedar, sodium lamps.
//   us-mtn   US mountain road: right-hand traffic, double yellow centre line, white edge lines, yellow diamond curve
//            signs, guardrail on the valley side, gravel/dirt shoulder on the cut side (no gutters), pines/oaks.
//   us-city  US closed street circuit: concrete walls with catch fencing, kerbs, LED street lights, buildings from
//            OSM footprints with invented signs, palms (Miami), sea water (Miami).
export const KITS = {
  jp: { id: 'jp', drive: 'L', gutters: true, centre: 'white', edge: 'white', lamps: 'sodium', signs: 'jp', mirrors: true, trees: 'cedar', rails: 'valley', walls: false, fence: false,
    shoulder: 3.4, bankMax: 0.065, widen: 2.4, verge: 'grass' },
  'us-mtn': { id: 'us-mtn', drive: 'R', gutters: false, centre: 'double-yellow', edge: 'white', lamps: 'none', signs: 'us', mirrors: false, trees: 'pine', rails: 'valley', walls: false, fence: false,
    shoulder: 3.0, bankMax: 0.06, widen: 1.6, verge: 'gravel' },
  'us-city': { id: 'us-city', drive: 'R', gutters: false, centre: 'none', edge: 'white', lamps: 'led', signs: 'none', mirrors: false, trees: 'palm', rails: 'none', walls: true, fence: true,
    shoulder: 1.2, bankMax: 0.02, widen: 0, verge: 'kerb', water: { floor: -3, y: 0 } },
};
export const kitOf = id => KITS[id] || KITS.jp;
// course picker tabs, in unlock order
export const REGIONS = [{ id: 'jp', name: 'Japan' }, { id: 'us-mtn', name: 'USA mountain' }, { id: 'us-city', name: 'City' }];
// course id -> picker tab / ladder region
export const COURSE_REGION = { haruna: 'jp', 'iroha-down': 'jp', 'iroha-up': 'jp', akagi: 'jp', usui: 'jp', myogi: 'jp', hakone: 'jp', dealsgap: 'us-mtn', hamilton: 'us-mtn', crest: 'us-mtn', 'crest-a': 'us-mtn', 'crest-b': 'us-mtn', 'crest-c': 'us-mtn', vegas: 'us-city', 'vegas-twist': 'us-city', 'miami-sb': 'us-city', 'miami-cw': 'us-city' };
