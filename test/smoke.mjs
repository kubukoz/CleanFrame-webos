// Runs the built app in headless Chrome against a fake TV that refuses
// everything on the bus except launching, which is the worst case.
// Usage: node test/smoke.mjs <app-dir> <screenshot-dir>. Never contacts a TV.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const [appDir, shots] = process.argv.slice(2);
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const profile = mkdtempSync(join(tmpdir(), 'jktv-'));
const proc = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--allow-file-access-from-files', '--lang=en-US', '--window-size=1920,1080', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const killer = setTimeout(() => { console.error('timed out'); proc.kill(); process.exit(1); }, 55000);

const FAKE_TV = `
  window.__launched = []; window.__errors = [];
  addEventListener('error', e => __errors.push(String(e.message)));
  window.PalmServiceBridge = function () { this.cancel = () => {}; };
  PalmServiceBridge.prototype.call = function (uri, body) {
    const id = JSON.parse(body).id;
    let r = { returnValue: false, errorText: 'Not permitted' };
    if (uri.endsWith('applicationManager/launch')) {
      __launched.push(id);
      if (!JSON.parse(body).checkUpdateOnLaunch) __errors.push('no update check for ' + id);
      r = /disneyplus$|missing/.test(id) ? { returnValue: false, errorText: 'no such app' } : { returnValue: true };
    }
    if (uri.endsWith('cleanframe.service/screenSaver')) r = { returnValue: !window.__noService };
    setTimeout(() => this.onservicecallback(JSON.stringify(r)), 5);
  };`;

try {
  const ws = await new Promise((ok, no) => {
    let buf = '';
    proc.on('error', no);
    proc.stderr.on('data', d => { buf += d; const m = buf.match(/ws:\/\/\S+/); if (m) ok(m[0]); });
  });
  const target = (await (await fetch(`http://${new URL(ws).host}/json`)).json()).find(t => t.type === 'page');
  const sock = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => { sock.onopen = r; });
  let n = 0; const waiting = new Map();
  sock.onmessage = e => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  const cdp = (method, params = {}) => new Promise((ok, no) => {
    waiting.set(++n, m => m.error ? no(new Error(m.error.message)) : ok(m.result));
    sock.send(JSON.stringify({ id: n, method, params }));
  });
  const js = async expression => {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
    return r.result.value;
  };
  const key = async code => {
    for (const type of ['rawKeyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, windowsVirtualKeyCode: code });
    await js('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
  };
  // Poll the page until an expression is true.
  const until = async (expr, what = expr) => {
    for (const end = Date.now() + 8000; Date.now() < end;) {
      if (await js(`Boolean(${expr})`).catch(() => false)) return;
      await new Promise(r => setTimeout(r, 40));
    }
    assert.fail('timed out waiting until ' + what);
  };
  const PHOTO = `[...document.querySelectorAll('img.photo')].some(i => i.naturalWidth > 0)`;
  const STARTED = `document.querySelector('[data-action]') && !document.getElementById('bootWall')`;
  const reload = async (ready = STARTED) => { await js('window.__old = true'); await cdp('Page.reload'); await until(`!window.__old && ${ready}`); };
  const shot = async name => writeFileSync(join(shots, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64'));
  const call = expr => js(`new Promise(r => FrameDevice.${expr}((err, v) => r({ err: err || null, v })))`);

  await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: FAKE_TV });
  await cdp('Page.navigate', { url: 'file://' + resolve(appDir, 'index.html') });
  await until(`${STARTED} && ${PHOTO}`);
  await shot('home');

  await key(13);
  await until('__launched.length');
  assert.equal((await js('__launched')).length, 1, 'OK on the home screen launches one app');
  console.log('ok  OK key launched', await js('__launched[0]'));

  await js('__launched = []');
  for (const b of ['disneyplus', 'primevideo']) assert.equal((await call(`launch.bind(null, '${b}')`)).err, null);
  assert.deepEqual(await js('__launched'), ['com.disney.disneyplus-prod', 'amazon']);
  console.log('ok  Disney+ and Prime Video use the ids this TV has');

  assert.ok((await call(`launchApp.bind(null, 'missing')`)).err.message);
  console.log('ok  a missing app reports an error');

  const apps = await call('apps');
  assert.equal(apps.err, null); assert.ok(apps.v.length >= 10);
  console.log('ok  refused app list falls back to', apps.v.length, 'entries');

  await js(`window.TV_APPS = { launchPoints: [{ id: 'netflix', title: 'Netflix' }, { id: 'cdp-30', title: 'Plex' }, { id: 'com.webos.app.lgchannels', title: 'LG Channels' }] }`);
  assert.deepEqual((await call('apps')).v.map(a => a.appId), ['netflix', 'cdp-30', 'com.palm.app.settings']);
  await js('window.TV_APPS = null');
  console.log('ok  a synced app list is used, without the hidden apps');

  await js('__launched = []');
  assert.equal((await call('home')).err, null);
  assert.deepEqual(await js('__launched'), ['com.webos.app.home']);
  console.log('ok  the LG Home tile opens it');

  await js('__launched = []');
  assert.equal((await call('art')).err, null);
  await js('__noService = true');
  assert.ok((await call('art')).err.message);
  await js('__noService = false');
  assert.deepEqual(await js('__launched'), [], 'the screensaver is not launched as an app');
  // Started with OK, it waits for the release.
  const send = (type, code) => cdp('Input.dispatchKeyEvent', { type, windowsVirtualKeyCode: code });
  await send('rawKeyDown', 13);
  await js(`window.__art = 'waiting'; FrameDevice.art(err => { __art = err || 'started'; })`);
  await js('new Promise(r => setTimeout(r, 200))');
  assert.equal(await js('__art'), 'waiting');
  await send('keyUp', 13);
  await until(`__art === 'started'`);
  console.log('ok  the screensaver starts through the service');

  assert.equal((await call('sources')).v.length, 4);
  await js('__launched = []');
  assert.equal((await call('setSource.bind(null, 2)')).err, null);
  assert.deepEqual(await js('__launched'), ['com.webos.app.hdmi2']);
  console.log('ok  HDMI list and switching work without the hub');

  // An old saved row is replaced once; a row changed afterwards is left alone.
  const row = () => js(`JSON.parse(localStorage.getItem('cleanframe.home.v1')).home`);
  const save = (ids, extra = '') => js(`(k => { const c = JSON.parse(localStorage.getItem(k)); c.home = c.dock = ${JSON.stringify(ids)}; c.lastApp = c.home[0]; localStorage.setItem(k, JSON.stringify(c)); ${extra} })('cleanframe.home.v1')`);
  const full = await js('C2_HOME.map(a => a.id)');
  await save(['youtube', 'spotify', 'netflix'], "localStorage.removeItem('c2.row');");
  await reload();
  assert.equal(full.length, 14);
  assert.deepEqual(await row(), full);
  await js('__launched = []');
  assert.equal(full.indexOf('com.webos.app.hdmi4'), 2, 'PS5 follows YouTube');
  await key(37); for (let i = 0; i < 13; i++) await key(39);
  await shot('row-end');
  await key(13);
  await until('__launched.length');
  assert.deepEqual(await js('__launched'), ['org.webosbrew.hbchannel']);
  assert.deepEqual(await js(`[...document.querySelectorAll('.monogram')].filter(e => e.offsetParent).length`), 0, 'every tile has a logo');
  console.log('ok  all 14 tiles are on the row and the last one is reachable');

  // Holding an arrow: steps start after 250 ms, and letting go stops them.
  // In the icon style, which also shows the name of the focused app.
  const style = apps => js(`(k => { const c = JSON.parse(localStorage.getItem(k)); const l = c.look || c, old = l.apps; l.apps = ${JSON.stringify(apps)}; localStorage.setItem(k, JSON.stringify(c)); return old; })('cleanframe.home.v1')`);
  const oldStyle = await style('icons');
  await reload();
  const spot = `Number(document.querySelector('.tile.is-focus').dataset.i)`;
  await until(`document.querySelector('.tile.is-focus')`);
  assert.ok(await js(`document.getElementById('stage').classList.contains('a-icons')`), 'icon style is on');
  for (let i = 0; i < 14; i++) await key(37);
  assert.equal(await js(spot), 0);
  const t0 = Date.now();
  await send('rawKeyDown', 39);
  await until(`${spot} >= 5`);
  assert.ok(Date.now() - t0 < 1000, 'five steps in under a second');
  await send('keyUp', 39);
  const stopped = await js(spot);
  await js('new Promise(r => setTimeout(r, 400))'); // several steps long
  assert.equal(await js(spot), stopped, 'stops on release');
  // Without a release or repeats it ends by itself: 13 steps would need 1210 ms.
  for (let i = 0; i < 14; i++) await key(37);
  await send('rawKeyDown', 39);
  await js('new Promise(r => setTimeout(r, 1600))');
  assert.ok(await js(spot) < 13, 'ends when the release gets lost');
  await send('keyUp', 39);
  // The bar and the name below follow the focus, to the last tile and back.
  const inView = () => until(`(() => { const t = document.querySelector('.tile.is-focus').getBoundingClientRect(), s = document.getElementById('shelf').getBoundingClientRect(), n = document.getElementById('appFocusName').getBoundingClientRect(), mid = (t.left + t.right) / 2;
    return t.left >= s.left - 1 && t.right <= s.right + 1 && (!n.width || Math.abs((n.left + n.right) / 2 - mid) < 150); })()`, 'the focused tile is in view');
  const walk = async () => { for (const k of [39, 37]) for (let i = 0; i < 14; i++) { await key(k); await inView(); } };
  await walk();
  assert.equal(await js(`document.getElementById('appFocusName').textContent`), 'Netflix');
  assert.ok(await js(`(() => { const s = document.getElementById('shelf').getBoundingClientRect(); return [...document.querySelectorAll('.tile')].every(e => { const t = e.getBoundingClientRect(), m = e.querySelector('.mark').firstElementChild.getBoundingClientRect(); return t.left >= s.left - 1 && t.right <= s.right + 1 && m.left >= t.left - 2 && m.right <= t.right + 2; }); })()`), 'all 14 icons fit without scrolling');
  await shot('row-icons');
  await style(oldStyle); // with names below the icons the bar scrolls
  await reload(); await until(`document.querySelector('.tile.is-focus')`);
  await walk();
  console.log('ok  holding an arrow scrolls soon and stops on release');

  // Apps on Home with more rows than fit.
  await reload();
  await js(`document.querySelector('[data-action$="settings"]').click()`);
  await until(`document.querySelector('[data-action="settings.editor"]')`);
  await js(`document.querySelector('[data-action="settings.editor"]').click()`);
  await until(`document.querySelectorAll('.er').length === 14`);
  // The view follows after a short animation.
  const focusVisible = () => until(`(() => { const e = document.querySelector('.er.is-active'), b = e.getBoundingClientRect(), v = document.querySelector('.ed-home-view').getBoundingClientRect();
    return getComputedStyle(e).visibility === 'visible' && b.top >= v.top - 1 && b.bottom <= v.bottom + 1; })()`, 'the focused row is visible');
  for (let i = 0; i < 13; i++) { await key(40); await focusVisible(); }
  assert.equal(await js(`document.querySelector('.er.is-active .er-num').textContent`), '14');
  await shot('editor-end');
  await key(13); // pick up the last app and carry it to the top
  for (let i = 0; i < 13; i++) { await key(38); await focusVisible(); }
  await shot('editor-carry');
  await key(13);
  assert.deepEqual(await row(), [full[13], ...full.slice(0, 13)]);
  console.log('ok  Apps on Home scrolls, also while moving an app');

  await save(['netflix', 'cdp-30']);
  await reload();
  assert.deepEqual(await row(), ['netflix', 'cdp-30']);
  console.log('ok  a row changed on the TV is kept');
  const before = await js('document.getElementById("stage").innerHTML');
  await key(39);
  assert.notEqual(await js('document.getElementById("stage").innerHTML'), before, 'Right moves focus');
  await key(40); await key(39); await key(13);
  await shot('after-navigation');
  assert.deepEqual(await js('__errors'), []);

  // Started while hidden: decoding hangs until the launcher becomes visible.
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `
    const decode = HTMLImageElement.prototype.decode, timeout = window.setTimeout;
    HTMLImageElement.prototype.decode = () => new Promise(() => {});
    window.setTimeout = (f, ms, ...a) => timeout(f, ms === 8000 ? 300 : ms, ...a); // give up sooner
    window.__show = () => { HTMLImageElement.prototype.decode = decode; document.dispatchEvent(new Event('visibilitychange')); };` });
  await reload();
  assert.equal(await js(PHOTO), false, 'the bug is reproduced');
  await js('__show()');
  await until(PHOTO, 'the wallpaper comes back');
  console.log('ok  the wallpaper returns after a hidden start');
  console.log('ok  arrow keys work, no script errors');
} catch (e) { console.error('FAIL', e); process.exitCode = 1; }
finally {
  clearTimeout(killer);
  const gone = new Promise(r => proc.once('exit', r)); proc.kill(); await gone;
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
