#!/usr/bin/env bash
# Host-only lifecycle fault tests. Linux additionally exercises real flock and
# /proc identities; other hosts explicitly skip that kernel-dependent section.
set -eu
cd "$(dirname "$0")"
fixture=$(mktemp -d "$PWD/test-lifecycle.XXXXXX")
watch_pid=
trap '[[ -z $watch_pid ]] || kill "$watch_pid" 2>/dev/null || :; rm -rf "$fixture"' EXIT
cp -r src "$fixture/module"
export MODDIR="$fixture/module" RUN="$fixture/module/.runtime"
mkdir -p "$RUN" "$fixture/bin" "$fixture/drm"
# Load actual controller functions without dispatching an Android command.
awk 'NR>3 {if ($0=="case \"$1\" in") exit; print}' src/bin/dpxctl.sh > "$fixture/functions"
source "$fixture/functions"
log() { echo "$*"; }
update_desc() { :; }
connector_status() { echo connected; }
# Exercise the real engine stop: a live unacknowledged injector must survive.
(
  injector_pids() { echo "$$"; }
  stopped_ack() { return 1; }
  setprop() { :; }
  getprop() { echo stop-test; }
  sleep() { :; }
  kill() { touch "$fixture/unsafe-kill"; }
  if stop_engine > "$fixture/engine-out"; then exit 1; fi
  [[ ! -e $fixture/unsafe-kill ]]
)
echo 'PASS unacknowledged injection hosts are never killed'
export LIFE_FIXTURE="$fixture"
cat > "$MODDIR/bin/pace120.sh" <<'EOF'
#!/bin/sh
echo pace >> "$LIFE_FIXTURE/calls"
[ ! -f "$LIFE_FIXTURE/pace-fail" ]
EOF
stop_engine() { echo engine >> "$fixture/calls"; [[ ! -f $fixture/engine-fail ]]; }
restore_bpp() { echo bpp >> "$fixture/calls"; [[ ! -f $fixture/bpp-fail ]] || return 1; rm -f "$RUN/original_bpp"; }
printf '2560 1440 120 24\n' > "$MODDIR/hold"
echo 24 > "$RUN/original_bpp"
touch "$RUN/pace120.owner" "$fixture/pace-fail" "$fixture/engine-fail" "$fixture/bpp-fail"
if cmd_stop > "$fixture/out"; then echo 'partial stop reported success'; exit 1; fi
[[ $(cat "$fixture/calls") == $'pace\nengine\nbpp' ]]
[[ -f $MODDIR/hold && -f $RUN/stopping && -f $RUN/pace120.owner && -f $RUN/original_bpp ]]
! grep -q '已停止（已摘钩）' "$fixture/out"
rm "$fixture/pace-fail" "$fixture/engine-fail" "$fixture/bpp-fail"
cmd_stop
[[ ! -f $MODDIR/hold && ! -f $RUN/stopping && ! -f $RUN/original_bpp ]]
echo 'PASS independent stop cleanup and retry markers'
# No child, or a stale PID/start record, must never count as a ready watch.
setsid() { :; }
sleep() { :; }
echo gen-new > "$RUN/hold.generation"
echo "$$ 0 gen-new" > "$RUN/watch.ready"
if ensure_watch > "$fixture/out"; then echo 'stale ready reported success'; exit 1; fi
grep -q '未确认接管' "$fixture/out"
unset -f setsid sleep
echo 'PASS failed spawn and stale PID identity rejected'
# Uninstall must restore both properties even when stop fails, and preserve
# the failed property marker for retry rather than pretending restoration.
cat > "$MODDIR/bin/dpxctl.sh" <<'EOF'
#!/bin/sh
exit 1
EOF
cat > "$fixture/bin/resetprop" <<'EOF'
#!/bin/sh
echo "$*" >> "$LIFE_FIXTURE/props"
case "$*" in *enable_optimal_refresh_rate*) exit 1 ;; esac
EOF
chmod +x "$fixture/bin/resetprop"
echo 1 > "$RUN/prop_support_builtin_high_fps_when_pluggable_connected"
echo 0 > "$RUN/prop_enable_optimal_refresh_rate"
if PATH="$fixture/bin:$PATH" sh "$MODDIR/uninstall.sh" > "$fixture/out"; then echo 'uninstall failure reported success'; exit 1; fi
[[ $(wc -l < "$fixture/props") == 2 ]]
[[ ! -f $RUN/prop_support_builtin_high_fps_when_pluggable_connected && -f $RUN/prop_enable_optimal_refresh_rate ]]
echo 'PASS uninstall restores properties after stop failure and retains failures'
if ! command -v flock >/dev/null || [[ ! -r /proc/$$/fdinfo/0 ]]; then
  echo 'SKIP real watch handoff: requires Linux flock and /proc fdinfo'
  exit 0
fi
# Run real watch with only Android observations stubbed; no device operations.
cat >> "$MODDIR/common.sh" <<'EOF'
connector_status() { echo unknown; }
EOF
cp src/bin/dpxctl.sh "$MODDIR/bin/dpxctl.sh"
wait_ready() {
  for ((n=0;n<150;n++)); do
    watch_ready && return 0
    sleep .1
  done
  echo 'watch readiness timed out'; return 1
}
echo '2560 1440 120 24' > "$MODDIR/hold"
echo gen-first > "$RUN/hold.generation"
sh "$MODDIR/bin/holdwatch.sh" > "$fixture/watch-log" 2>&1 &
watch_pid=$!
generation=gen-first
wait_ready
first_pid=$(awk '{print $1}' "$RUN/watch.ready")
# Recover controller holds control.lock while the existing guard acknowledges.
# This reproduces the former self-deadlock without injecting Android services.
(
  flock -n 9
  echo gen-recover > "$RUN/hold.generation"
  generation=gen-recover
  wait_ready
  [[ $(awk '{print $1}' "$RUN/watch.ready") == "$first_pid" ]]
) 9> "$RUN/control.lock"
echo 'PASS existing guard acknowledges recovery while control is held'
# Barrier forces old guard to see hold absent while control remains locked.
# New apply publishes a new generation before releasing control. Old guard
# must continue, not exit from its stale observation of the completed stop.
(
  flock -n 9
  rm "$MODDIR/hold"
  sleep 2
  kill -0 "$first_pid"
  echo gen-handoff > "$RUN/hold.generation"
  echo '2560 1440 120 24' > "$MODDIR/hold"
  generation=gen-handoff
  wait_ready
  [[ $(awk '{print $1}' "$RUN/watch.ready") == "$first_pid" ]]
) 9> "$RUN/control.lock"
echo 'PASS stop/apply barrier retains one guard for new generation'
rm "$MODDIR/hold"
for ((n=0;n<50;n++)); do
  kill -0 "$first_pid" 2>/dev/null || break
  sleep .1
done
! kill -0 "$first_pid" 2>/dev/null
wait "$watch_pid"
watch_pid=
[[ ! -f $RUN/watch.ready ]]
echo 'PASS final shutdown retires ready under control lock'
