// Decides when the launcher should be brought to the front. No I/O, so it can be tested.
//   Home once: LG's home screen appears and the launcher covers it.
//   Home again within DOUBLE_MS, or allowHome(): LG's home screen stays until another app opens.
var DOUBLE_MS = 5000, RETRY_MS = 1000, GIVE_UP_MS = 25000, BOOT_MS = 60000, ALLOW_MS = 10000;

module.exports = function (HOME, LAUNCHER) {
  var front = '', since = 0, lastTry = -Infinity, lastPress = -Infinity;
  var stay = false, allowUntil = 0, bootUntil = 0, settleUntil = 0, bootApp = null;

  function retry(now) {
    if (now - lastTry < RETRY_MS) return false;
    lastTry = now;
    return true;
  }

  return {
    // After power-on: cover whatever the TV starts with, until the launcher was seen once.
    boot: function (now) { bootUntil = settleUntil = now + BOOT_MS; },
    allowHome: function (now) { allowUntil = now + ALLOW_MS; },
    // Call with the app in front, on every change and regularly. True means: launch now.
    tick: function (id, now) {
      if (!id) return false;
      var previous = front, arrived = id !== front;
      front = id;
      if (id === LAUNCHER) { bootUntil = 0; stay = false; return false; }
      if (id !== HOME) {
        stay = false;
        if (now >= bootUntil || (bootApp && bootApp !== id)) { bootUntil = 0; return false; }
        bootApp = id;
        return retry(now);
      }
      if (arrived) {
        since = now;
        lastTry = -Infinity;
        if (now < allowUntil) { stay = true; allowUntil = 0; }
        // While the TV starts, LG's home screen comes back by itself: not a key press.
        else if (previous === LAUNCHER && now - lastPress < DOUBLE_MS && now >= settleUntil) stay = true;
        else lastPress = now;
      }
      return !stay && now - since < GIVE_UP_MS && retry(now);
    }
  };
};
