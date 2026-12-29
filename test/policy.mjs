// The Home button rules, on a simulated clock.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const make = createRequire(import.meta.url)('../service/policy.js');
const HOME = 'home', US = 'us', T = 1e6;
const at = p => (id, s) => p.tick(id, T + s * 1000);
let p, t;

p = make(HOME, US); t = at(p);
assert.equal(t('netflix', 0), false); assert.equal(t(HOME, 1), true);
assert.equal(t(HOME, 1.5), false, 'not twice at once'); assert.equal(t(HOME, 2.1), true, 'repeats when swallowed');
assert.equal(t(US, 3), false); assert.equal(t(HOME, 60), true);
console.log('ok  Home once opens the launcher, with retries');

p = make(HOME, US); t = at(p);
assert.equal(t(HOME, 0), true); t(US, 1);
assert.equal(t(HOME, 3), false); assert.equal(t(HOME, 20), false, 'stays');
t('netflix', 30); assert.equal(t(HOME, 40), true, 'normal again after another app');
console.log("ok  Home twice stays on LG's home screen");

p = make(HOME, US); t = at(p);
t(US, 0); p.allowHome(T + 1000);
assert.equal(t(US, 1.2), false); assert.equal(t(HOME, 2), false); assert.equal(t(HOME, 9), false);
t(US, 20); assert.equal(t(HOME, 30), true);
console.log("ok  the LG Home tile stays on LG's home screen");

p = make(HOME, US); t = at(p); p.boot(T);
assert.equal(t('livetv', 1), true); assert.equal(t(HOME, 3), true); t(US, 4);
assert.equal(t(HOME, 5), true, "LG's screen returning while starting is not a second press");
t(US, 6); assert.equal(t('netflix', 7), false); assert.equal(t('netflix', 9), false);
console.log('ok  power-on opens the launcher once, then leaves apps alone');

p = make(HOME, US); t = at(p); t(HOME, 0); assert.equal(t(HOME, 26), false);
console.log('ok  gives up after 25 seconds');
