# Install and control CleanFrame on the TV over SSH. Run as `nix run .#tv -- <command>`.
host=${TV_HOST:-$(cat .tv-host 2>/dev/null || true)}
[ -n "$host" ] || { echo "Set TV_HOST, or put the TV's address in .tv-host here."; exit 2; }
app=com.blackpearl.cleanframe
apps=/media/developer/apps/usr/palm
svc=$apps/services/$app.service
initd=/var/lib/webosbrew/init.d
hub=/var/lib/cleanframe

# luna-send exits silently when it inherits ssh's stdin, hence </dev/null on every call.
on_tv() { ssh -o LogLevel=ERROR -o ConnectTimeout=8 "root@$host" "$@"; }

# Wait on the TV until a command succeeds: until_ok <seconds> <command>
# shellcheck disable=SC2016
wait_fn='until_ok() { end=$(($(date +%s) + $1)); shift; until "$@"; do [ "$(date +%s)" -lt "$end" ] || return 1; usleep 100000; done; }'
front="luna-send -n 1 luna://com.webos.applicationManager/getForegroundAppInfo '{}' </dev/null"

start_service() { on_tv "$wait_fn; sh $svc/autostart.sh --no-boot; until_ok 20 grep -q 'front ' /tmp/cfsvc.log || { cat /tmp/cfsvc.log /tmp/cfsvc.out; exit 1; }"; }
stop_service() {
  # shellcheck disable=SC2016
  on_tv '[ -f /tmp/cfsvc.pid ] && kill "$(cat /tmp/cfsvc.pid)" 2>/dev/null; rm -f /tmp/cfsvc.pid; true'
}

case "${1:-}" in
  install)
    stop_service
    on_tv 'mkdir -p /media/developer/temp && cat > /media/developer/temp/cleanframe.ipk' < "$IPK"
    on_tv "$wait_fn
      finished() { grep -qiE '\"state\": *\"(installed|install failed)\"|\"returnValue\": *false' /tmp/cf-install.log; }
      : > /tmp/cf-install.log
      luna-send -w 60000 -i luna://com.webos.appInstallService/dev/install '{\"id\":\"$app\",\"ipkUrl\":\"/media/developer/temp/cleanframe.ipk\",\"subscribe\":true}' </dev/null > /tmp/cf-install.log 2>&1 &
      p=\$!; until_ok 60 finished; kill \$p 2>/dev/null; rm -f /media/developer/temp/cleanframe.ipk
      grep -qiE '\"state\": *\"installed\"' /tmp/cf-install.log || { cat /tmp/cf-install.log; exit 1; }"
    "$0" sync-apps
    if on_tv "[ -e $initd/50-cleanframe-service ]"; then start_service; fi
    echo "Installed." ;;
  sync-apps)
    on_tv "f=$apps/applications/$app/apps.js
      { printf 'window.TV_APPS = '; luna-send -n 1 luna://com.webos.applicationManager/listLaunchPoints '{}' </dev/null; echo ';'; } > /tmp/cf-apps.js
      grep -q launchPoints /tmp/cf-apps.js || { echo 'The TV did not return its app list.'; exit 1; }
      cat /tmp/cf-apps.js > \$f; rm /tmp/cf-apps.js"
    echo "App list updated. It is read when CleanFrame starts." ;;
  open)
    # LG's home screen swallows launches while it is loading, so repeat until it worked.
    on_tv "$wait_fn
      shown() { $front | grep -q $app; }
      try() { luna-send -n 1 luna://com.webos.applicationManager/launch '{\"id\":\"$app\"}' </dev/null >/dev/null; until_ok 2 shown; }
      until_ok 20 try || { echo 'CleanFrame did not come to the front.'; exit 1; }"
    echo "CleanFrame is on screen." ;;
  hub-install)
    tar -C "$HUB" -cf - . | on_tv "mkdir -p $hub && tar -C $hub -xf - && chown -R 0:0 $hub"
    # The token keeps the rest of the network out; it is only created once.
    token=$(openssl rand -hex 16)
    on_tv "umask 077; [ -f $hub/hub.env ] || echo CF_TOKEN=$token > $hub/hub.env; $hub/cleanframectl restart"
    "$0" hub-url ;;
  hub-url)
    echo "http://$host:8484/?k=$(on_tv "sed -n s/^CF_TOKEN=//p $hub/hub.env")" ;;
  autostart-on)
    on_tv "[ -f $svc/policy.js ] || { echo 'Run install first.'; exit 1; }
      chmod +x $svc/autostart.sh && ln -sf $svc/autostart.sh $initd/50-cleanframe-service
      if [ -x $hub/cleanframectl ]; then cp $hub/init.d/52-cleanframe $initd/ && chmod +x $initd/52-cleanframe; fi"
    start_service
    echo "CleanFrame now opens at power-on and on Home. Press Home twice for LG's home screen." ;;
  autostart-off)
    on_tv "rm -f $initd/50-cleanframe-service $initd/52-cleanframe"
    stop_service
    echo "LG's home screen is back in charge." ;;
  uninstall)
    "$0" autostart-off
    on_tv "[ -x $hub/cleanframectl ] && $hub/cleanframectl stop
      luna-send -n 1 luna://com.webos.appInstallService/dev/remove '{\"id\":\"$app\"}' </dev/null"
    echo "Settings and wallpapers are still in $hub on the TV." ;;
  status)
    on_tv "ls $initd; $hub/cleanframectl status 2>/dev/null; tail -15 /tmp/cfsvc.log 2>/dev/null; true" ;;
  *)
    echo "usage: tv {install|sync-apps|open|hub-install|hub-url|autostart-on|autostart-off|uninstall|status}"; exit 2 ;;
esac
