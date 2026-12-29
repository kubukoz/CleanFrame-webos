#!/bin/sh
# Started by the Homebrew Channel at power-on, and by `tv autostart-on` with --no-boot.
services=/media/developer/apps/usr/palm/services
name=com.blackpearl.cleanframe.service
hb=$services/org.webosbrew.hbchannel.service
[ -f "$services/$name/service.js" ] || exit 0
# Reinstalling the app resets the permission to launch apps, so grant it every time.
node "$hb/elevate-service" "$name" >/dev/null 2>&1
[ -f /tmp/cfsvc.pid ] && kill "$(cat /tmp/cfsvc.pid)" 2>/dev/null
mode=--boot
[ "$1" = --no-boot ] && mode=--manual
export NODE_PATH=/usr/lib/node_modules
cd "$services/$name" || exit 0
: > /tmp/cfsvc.log
nohup "$hb/run-js-service" -n "$services/$name" "$mode" </dev/null >/tmp/cfsvc.out 2>&1 &
exit 0
