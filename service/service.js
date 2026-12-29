// Opens CleanFrame at power-on and when LG's home screen appears. See policy.js.
if (process.argv.indexOf('--disable-timeouts') === -1) process.argv.push('--disable-timeouts');
var Service = require('webos-service'), fs = require('fs');
var LAUNCHER = 'com.blackpearl.cleanframe', AM = 'luna://com.webos.applicationManager/';
var policy = require('./policy')('com.webos.app.home', LAUNCHER);
var service = new Service(LAUNCHER + '.service'), last = '';

function log(line) { try { fs.appendFileSync('/tmp/cfsvc.log', new Date().toISOString() + ' ' + line + '\n'); } catch (e) {} }

function onFront(message) {
  var id = (message.payload || {}).appId;
  if (id && id !== last) { last = id; log('front ' + id); }
  if (policy.tick(id, Date.now())) {
    service.call(AM + 'launch', { id: LAUNCHER }, function (m) { log('launch ' + JSON.stringify(m.payload)); });
  }
}

service.register('allowHome', function (m) { policy.allowHome(Date.now()); log('allowHome'); m.respond({ returnValue: true }); });

// Apps may not make this call. Launching the screensaver app instead leaves it stuck:
// the TV then does not know that it runs, so no key closes it.
service.register('screenSaver', function (m) {
  service.call('luna://com.webos.service.tvpower/power/turnOnScreenSaver', {}, function (r) {
    log('screenSaver ' + JSON.stringify(r.payload)); m.respond(r.payload);
  });
});

if (process.argv.indexOf('--boot') !== -1) policy.boot(Date.now());
fs.writeFileSync('/tmp/cfsvc.pid', String(process.pid));
// Changes arrive at once; the poll drives retries and covers a subscription that goes quiet.
service.subscribe(AM + 'getForegroundAppInfo', { subscribe: true }).on('response', onFront);
setInterval(function () { service.call(AM + 'getForegroundAppInfo', {}, onFront); }, 1000);
log('ready');
