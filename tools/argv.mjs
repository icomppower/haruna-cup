// Course selection for Node tools: --course <id> (default haruna) --dir fwd|rev. Track folder tracks/<id>/.
import path from 'node:path';
const a = process.argv, arg = (k, d) => a.includes(k) ? a[a.indexOf(k) + 1] : d;
export const COURSE = arg('--course', 'haruna'), DIRN = arg('--dir', 'fwd');
export const TRACK_DIR = path.resolve(import.meta.dirname, '../tracks/' + COURSE), COURSE_OPT = { dir: DIRN };
