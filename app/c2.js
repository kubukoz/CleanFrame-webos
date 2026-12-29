/* C2 overlay for CleanFrame-webos, loaded right after device.js.
 *
 * Upstream was tested on a 2021 TV. The app list comes from
 * apps.js, inputs from the TV, and HDMI sockets are opened as the apps they are.
 */
(function () {
  'use strict';
  var D = window.FrameDevice;
  if (!D) return;
  var up = { launchApp: D.launchApp, sources: D.sources, setSource: D.setSource };

  // Used until `tv sync-apps` has run.
  var FALLBACK_APPS = [
    ['netflix', 'Netflix', 'netflix'],
    ['youtube.leanback.v4', 'YouTube', 'youtube'],
    ['com.disney.disneyplus-prod', 'Disney+', 'disneyplus'],
    ['amazon', 'Prime Video', 'primevideo'],
    ['com.apple.appletv', 'Apple TV', 'appletv'],
    ['com.wbd.stream', 'HBO Max'],
    ['canalplus', 'CANAL+'],
    ['com.magine.cinobo', 'Cinobo'],
    ['com.skyshowtime.tv', 'SkyShowtime'],
    ['pl.tvp.vod.smarttv', 'TVP VOD'],
    ['cdp-30', 'Plex'],
    ['org.jellyfin.webos', 'Jellyfin'],
    ['com.webos.app.livetv', 'Live TV'],
    ['com.webos.app.browser', 'Web Browser'],
    ['com.webos.app.mediadiscovery', 'Media Player'],
    ['com.webos.app.discovery', 'LG Apps'],
    ['org.webosbrew.hbchannel', 'Homebrew Channel'],
    ['com.palm.app.settings', 'TV Settings'],
    ['com.webos.app.hdmi1', 'HDMI 1'],
    ['com.webos.app.hdmi2', 'HDMI 2'],
    ['com.webos.app.hdmi3', 'HDMI 3'],
    ['com.webos.app.hdmi4', 'HDMI 4']
  ];

  // The home row, in order: launcher id, name, app id if different, logo
  // (from assets/icons).
  window.C2_HOME = [
    ['netflix', 'Netflix'],
    ['youtube', 'YouTube', 'youtube.leanback.v4'],
    ['com.webos.app.hdmi4', 'PS5', '', 'playstation'],
    ['appletv', 'Apple TV', 'com.apple.appletv'],
    ['com.wbd.stream', 'HBO Max', '', 'hbo-max'],
    ['canalplus', 'CANAL+', '', 'canalplus'],
    ['com.magine.cinobo', 'Cinobo', '', 'cinobo'],
    ['primevideo', 'Prime Video', 'amazon'],
    ['disneyplus', 'Disney+', 'com.disney.disneyplus-prod'],
    ['com.skyshowtime.tv', 'SkyShowtime', '', 'skyshowtime'],
    ['pl.tvp.vod.smarttv', 'TVP VOD', '', 'tvpvod'],
    ['cdp-30', 'Plex', '', 'plex'],
    ['org.jellyfin.webos', 'Jellyfin', '', 'jellyfin'],
    ['org.webosbrew.hbchannel', 'Homebrew', '', 'homebrew']
  ].map(function (a) {
    return { id: a[0], name: a[1], appId: a[2] || a[0], iconKey: a[3] || '', mark: !a[3] };
  });

  // Applied once over the row saved on the TV; later changes made there are kept.
  // Raise ROW_VERSION to apply an edited C2_HOME again.
  var ROW_VERSION = '2';
  try {
    if (localStorage.getItem('c2.row') !== ROW_VERSION) {
      var saved = JSON.parse(localStorage.getItem('cleanframe.home.v1') || 'null');
      if (saved) {
        saved.home = saved.dock = window.C2_HOME.map(function (a) { return a.id; });
        localStorage.setItem('cleanframe.home.v1', JSON.stringify(saved));
      }
      localStorage.setItem('c2.row', ROW_VERSION);
    }
  } catch (e) { /* keep whatever is saved */ }

  // Left out of All apps. They stay installed; delete a line to bring one back.
  var HIDDEN = [
    'com.blackpearl.cleanframe',        // this launcher
    'com.webos.app.lgchannels',         // LG Channels
    'epoxyaisports',                    // LG Sports Playbook
    'com.webos.app.sportsteamsettings', // Sports
    'com.miniclip.eightballpool',       // 8 Ball Pool
    'com.webos.app.lifeonscreen',       // LG Gallery+
    'com.webos.app.lglink-full',        // LG Link
    'com.webos.app.homeconnect',        // Home Hub
    'com.webos.app.camera',             // Camera
    'com.webos.app.multiviewsettings',  // Multi View
    'com.webos.app.storagemanager',     // Memory Care
    'amazon.alexa.view'                 // Amazon Alexa
  ];

  // Clearer names than the TV's own.
  var RENAMED = { 'com.webos.app.discovery': 'LG App Store', 'com.webos.app.hdmi4': 'PS5' };

  D.launchApp = function (appId, done) {
    up.launchApp(appId, function (err) {
      done(err ? { message: 'The TV could not open this app.', detail: err.detail || '' } : null);
    });
  };

  // webOS 11 denies listApps to apps, so `tv sync-apps` writes the TV's launch
  // points to apps.js as root. FALLBACK_APPS is for when that has not happened.
  D.apps = function (done) {
    var points = (window.TV_APPS && window.TV_APPS.launchPoints) || [], brands = {}, list;
    FALLBACK_APPS.forEach(function (a) { brands[a[0]] = a[2] || ''; });
    list = points.length
      ? points.filter(function (p) { return p && p.id && HIDDEN.indexOf(p.id) < 0; })
        .map(function (p) { return [p.id, RENAMED[p.id] || p.title || p.id]; })
      : FALLBACK_APPS.slice();
    // Settings has no launch point of its own.
    if (!list.some(function (a) { return a[0] === 'com.palm.app.settings'; })) list.push(['com.palm.app.settings', 'TV Settings']);
    setTimeout(function () {
      done(null, list.map(function (a) {
        return { appId: a[0], name: a[1], brand: brands[a[0]] || '', icon: '', rank: 30 };
      }));
    }, 0);
  };

  // Tell the Home button service first, or it would cover LG's home screen again.
  D.home = function (done) {
    var opened = false;
    function open() { if (!opened) { opened = true; D.launchApp('com.webos.app.home', done); } }
    try {
      var bridge = new window.PalmServiceBridge();
      bridge.onservicecallback = open;
      bridge.call('luna://com.blackpearl.cleanframe.service/allowHome', '{}');
    } catch (e) { open(); }
    setTimeout(open, 1500); // the service is not running
  };

  // Letting go of OK counts as a key press and would close the screensaver again.
  var okDown = false, onRelease = null;
  function released() { var f = onRelease; okDown = false; onRelease = null; if (f) f(); }
  document.addEventListener('keydown', function (ev) { if (ev.keyCode === 13) okDown = true; }, true);
  document.addEventListener('keyup', function (ev) { if (ev.keyCode === 13) released(); }, true);
  window.addEventListener('blur', released);

  D.art = function (done) {
    if (okDown) { onRelease = function () { startScreensaver(done); }; return; }
    startScreensaver(done);
  };
  function startScreensaver(done) {
    var open = true;
    function finish(ok) {
      if (!open) return;
      open = false;
      done(ok ? null : { message: 'The screensaver needs the CleanFrame service.', detail: 'Turn it on with: tv autostart-on' });
    }
    try {
      var bridge = new window.PalmServiceBridge();
      bridge.onservicecallback = function (m) { try { finish(JSON.parse(m).returnValue === true); } catch (e) { finish(false); } };
      bridge.call('luna://com.blackpearl.cleanframe.service/screenSaver', '{}');
    } catch (e) { finish(false); }
    setTimeout(finish, 5000); // the service is not running
  }

  D.sources = function (done) {
    up.sources(function (err, list) {
      if (!err) { done(null, list); return; }
      done(null, [1, 2, 3, 4].map(function (n) {
        // The TV did not say what is plugged in, so the label says that too.
        return { number: n, id: 'HDMI_' + n, name: 'HDMI ' + n + ' (status unknown)',
          device: '', connected: true, active: false };
      }));
    });
  };

  // Each HDMI socket is an app of its own, so switching is an ordinary launch.
  D.setSource = function (input, done) {
    var n = typeof input === 'number' ? input : Number(input && input.number);
    up.launchApp('com.webos.app.hdmi' + n, function (err) {
      if (err) up.setSource(input, done); else done(null);
    });
  };
}());
