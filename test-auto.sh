#!/usr/bin/env bash
# Host-only integration tests: real controller/helper/watch with mocked Android I/O.
set -eu
cd "$(dirname "$0")"
fixture=$(mktemp -d "$PWD/test-auto.XXXXXX")
trap 'rm -rf "$fixture"' EXIT
cp -r src "$fixture/module"
mod="$fixture/module"
mkdir -p "$mod/.runtime" "$fixture/bin" "$fixture/drm"
export AUTO_FIXTURE="$fixture" AUTO_SF_PID=$$ AUTO_MOD="$mod"
export PATH="$fixture/bin:$PATH"
printf 'nullopt\n' > "$fixture/forced"
printf '2\n' > "$fixture/actual"
printf 'connected\n' > "$fixture/status"
printf '2560 1440 120 24\n' > "$mod/hold"
printf '2560x1440@120Hz 24\n' > "$fixture/stream"
printf '24\n' > "$fixture/drm/max_bpp"
cat >> "$mod/common.sh" <<'EOF'
firmware_ok() { return 0; }
connector_status() { cat "$AUTO_FIXTURE/status"; }
find_drm_dp() { echo "$AUTO_FIXTURE/drm"; }
read_stream() { cat "$AUTO_FIXTURE/stream"; }
link_budget() { echo '4 540000 17280 720000 576000'; }
phone_cap() { echo 675000; }
edid_modes() { echo '2560 1440 120 495000'; }
EOF
cat > "$fixture/bin/pidof" <<'EOF'
#!/usr/bin/env bash
[[ $1 != surfaceflinger ]] || { echo "$AUTO_SF_PID"; exit 0; }
[[ $1 != frida-inject || ! -f $AUTO_FIXTURE/workers ]] || echo '9001'
EOF
cat > "$fixture/bin/dumpsys" <<'EOF'
#!/usr/bin/env bash
if [[ ${2:-} == --display-id ]]; then echo 'Display 1 (HWC display 0):'; exit; fi
[[ ! -f $AUTO_FIXTURE/dumpfail ]] || exit 1
# A large dump must stay streamed rather than become a printf argument.
[[ ! -f $AUTO_FIXTURE/bigdump ]] || awk 'BEGIN {for(i=0;i<10000;i++) print "unrelated SF state unrelated SF state unrelated SF state"}'
printf 'forcedPacesetterDisplayId=%s\npacesetterDisplayId=%s\n' "$(cat "$AUTO_FIXTURE/forced")" "$(cat "$AUTO_FIXTURE/actual")"
EOF
cat > "$fixture/bin/sha256sum" <<'EOF'
#!/usr/bin/env bash
echo '43598f06ca2c3c96b9eb243e4acb177a5ee77c01794d1cbac92c3934ae32c40e  fake'
EOF
cat > "$fixture/bin/service" <<'EOF'
#!/usr/bin/env bash
if [[ $1 == list ]]; then echo '20 SurfaceFlingerAIDL: [android.gui.ISurfaceComposer]'; exit; fi
echo "$*" >> "$AUTO_FIXTURE/calls"
[[ ! -f $AUTO_FIXTURE/fail ]] || exit 1
if [[ $3 == 95 ]]; then
  echo "$5" > "$AUTO_FIXTURE/forced"
  [[ -f $AUTO_FIXTURE/mismatch ]] || echo "$5" > "$AUTO_FIXTURE/actual"
else echo nullopt > "$AUTO_FIXTURE/forced"; fi
EOF
cat > "$fixture/bin/flock" <<'EOF'
#!/usr/bin/env bash
# Verify the descriptor actually exists, including stale-env watch launches.
: >&"$2"
EOF
cat > "$fixture/bin/setprop" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
cp "$fixture/bin/setprop" "$fixture/bin/getprop"
chmod +x "$fixture/bin/"*
ctl() { sh "$mod/bin/dpxctl.sh" pace120 "$@"; }
state() { sh "$mod/bin/pace120.sh" ui-state; }
fail() { if "$@" > "$fixture/error" 2>&1; then echo "unexpected success: $*"; exit 1; fi; }
calls() { if [[ -f $fixture/calls ]]; then wc -l < "$fixture/calls"; else echo 0; fi; }
# Default preference is on without a file; read-only state creates nothing.
[[ $(state) == '#PACE120 auto 1 0 1 0' ]]
[[ ! -e $mod/auto_pace120 && $(calls) == 0 ]]
# Explicit off persists and blocks automatic reconcile.
ctl preference off
[[ $(cat "$mod/auto_pace120") == 0 ]]
ctl reconcile
[[ $(calls) == 0 ]]
ctl preference on
[[ $(cat "$mod/auto_pace120") == 1 && $(state) == '#PACE120 on 0 1 1 0' ]]
[[ $(awk '{print NF}' "$mod/.runtime/pace120.owner") == 3 ]]
touch "$fixture/bigdump"
[[ $(state) == '#PACE120 on 0 1 1 0' ]]
rm "$fixture/bigdump"
touch "$fixture/dumpfail"
fail ctl reconcile
[[ $(state) == '#PACE120 unknown 0 1 1 0' ]]
rm "$fixture/dumpfail"
ctl reconcile
[[ $(calls) == 1 ]]
# Manual off pauses this hold, but leaves the persistent preference on.
ctl off
[[ $(state) == '#PACE120 auto 1 0 1 1' ]]
ctl reconcile
[[ $(calls) == 2 ]]
ctl on
[[ $(state) == '#PACE120 on 0 1 1 0' ]]
# Missing override and owned forced/actual drift are restored.
echo nullopt > "$fixture/forced"
ctl reconcile
[[ $(state) == '#PACE120 on 0 1 1 0' ]]
echo 2 > "$fixture/actual"
[[ $(state) == '#PACE120 unknown 0 1 1 0' ]]
n=$(calls); ctl reconcile
[[ $(calls) == $((n+1)) && $(state) == '#PACE120 on 0 1 1 0' ]]
# Reassertion must also confirm actual pacesetter, not merely forced.
echo 2 > "$fixture/actual"; touch "$fixture/mismatch"
fail ctl reconcile
[[ $(state) == '#PACE120 unknown 0 1 1 0' ]]
rm "$fixture/mismatch"; echo 1 > "$fixture/actual"
# Foreign overrides are never taken over or cleared.
echo 9 > "$fixture/forced"
echo 9 > "$fixture/actual"
n=$(calls); fail ctl reconcile
[[ $(state) == '#PACE120 other 0 1 1 0' && $(calls) == "$n" ]]
ctl preference off
[[ $(calls) == "$n" && $(cat "$mod/auto_pace120") == 0 && ! -e $mod/.runtime/pace120.owner ]]
# Old SF identity cannot authorize clearing an override with the same ID.
printf '1 %s 999999999999\n' "$AUTO_SF_PID" > "$mod/.runtime/pace120.owner"
echo 1 > "$fixture/forced"; echo 1 > "$fixture/actual"
[[ $(state) == '#PACE120 other 0 0 0 0' ]]
ctl preference off
[[ $(calls) == "$n" && ! -e $mod/.runtime/pace120.owner ]]
# Unknown state blocks changes. Failed preference-off preserves owner and reports failure.
echo nullopt > "$fixture/forced"; ctl preference on
: > "$fixture/forced"
n=$(calls); fail ctl reconcile
[[ $(calls) == "$n" ]]
echo 1 > "$fixture/forced"; touch "$fixture/fail"
fail ctl preference off
grep -q '撤销覆盖失败' "$fixture/error"
[[ $(cat "$mod/auto_pace120") == 0 && -e $mod/.runtime/pace120.owner ]]
rm "$fixture/fail"; ctl preference off
[[ ! -e $mod/.runtime/pace120.owner ]]
# Ineligible preference-on persists without touching SF; enable clears pause.
echo disconnected > "$fixture/status"; touch "$mod/.runtime/auto_pace_paused"
n=$(calls); ctl preference on
[[ $(calls) == "$n" && ! -e $mod/.runtime/auto_pace_paused ]]
echo connected > "$fixture/status"
echo '2560 1440 144 24' > "$mod/hold"; ctl reconcile   # stream still 120 -> mismatch
[[ $(calls) == "$n" ]]
echo '2560x1440@144Hz 24' > "$fixture/stream"; ctl reconcile
[[ $(calls) == $((n+1)) && $(state) == '#PACE120 on 0 1 1 0' ]]
echo '1920 1080 60 24' > "$mod/hold"; echo '1920x1080@60Hz 24' > "$fixture/stream"; ctl reconcile
[[ $(calls) == $((n+1)) && $(state) == '#PACE120 on 0 1 1 0' ]]
echo '2560 1440 120 24' > "$mod/hold"; echo '2560x1440@120Hz 24' > "$fixture/stream"
ctl reconcile
# Stop removes owned override and hold without disabling preference or pausing.
sh "$mod/bin/dpxctl.sh" stop
[[ $(cat "$fixture/forced") == nullopt && $(cat "$mod/auto_pace120") == 1 ]]
[[ ! -e $mod/hold && ! -e $mod/.runtime/pace120.owner && ! -e $mod/.runtime/auto_pace_paused ]]
# Successful display apply must survive an automatic scheduling failure. Only
# Android mode/injection boundary functions are replaced in the copied module.
awk '/^case "\$1" in$/ {print "resolve_target() { PHYS=2; HWC=1; SFMODE=1; CFG=1; SF_HZ=120; }"; print "start_engine() { return 0; }"; print "request_apply() { return 0; }"; print "ensure_watch() { return 0; }"} {print}' "$mod/bin/dpxctl.sh" > "$fixture/controller"
mv "$fixture/controller" "$mod/bin/dpxctl.sh"
# Avoid starting a real background watcher for this isolated apply.
cat > "$fixture/bin/setsid" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
chmod +x "$fixture/bin/setsid"
touch "$fixture/fail" "$mod/.runtime/auto_pace_paused"
sh "$mod/bin/dpxctl.sh" apply 2560 1440 120 24 > "$fixture/apply-out"
grep -q '显示切换已成功' "$fixture/apply-out"
[[ -e $mod/hold && ! -e $mod/.runtime/auto_pace_paused ]]
rm "$fixture/fail"
# Watch recovery is the same hold: preserve a manual pause through re-resolve.
ctl off
n=$(calls)
sh "$mod/bin/dpxctl.sh" recover > "$fixture/recover-out"
[[ -e $mod/.runtime/auto_pace_paused && $(calls) == "$n" ]]
# Boot clears runtime owner/pause/hold but preserves the persistent preference.
touch "$mod/.runtime/auto_pace_paused"
sh "$mod/post-fs-data.sh"
[[ $(cat "$mod/auto_pace120") == 1 && ! -e $mod/hold && ! -e $mod/.runtime/auto_pace_paused ]]
# Watch uses actual helper on every healthy interval, retrying failures at 30s.
# Simulated clock advances one second per watch poll; no device or real waiting.
echo '2560 1440 120 24' > "$mod/hold"
echo nullopt > "$fixture/forced"; echo 2 > "$fixture/actual"
touch "$fixture/workers"
cat > "$fixture/bin/cat" <<'EOF'
#!/usr/bin/env bash
if [[ $1 == /proc/9001/cmdline ]]; then printf '%s\0%s\0' "$AUTO_MOD/agent/dpx_composer.js" "$AUTO_MOD/agent/dpx_gate.js"; else /usr/bin/cat "$@"; fi
EOF
cat > "$fixture/bin/sleep" <<'EOF'
#!/usr/bin/env bash
n=$(/usr/bin/cat "$AUTO_FIXTURE/clock"); echo "$((n+1))" > "$AUTO_FIXTURE/clock"
if ((n>=80)); then rm -f "$AUTO_MOD/hold"; fi
EOF
cat > "$fixture/bin/date" <<'EOF'
#!/usr/bin/env bash
if [[ $1 == +%s ]]; then /usr/bin/cat "$AUTO_FIXTURE/clock"; else /usr/bin/date "$@"; fi
EOF
chmod +x "$fixture/bin/"*
echo 0 > "$fixture/clock"
n=$(calls)
DPX_CONTROL_LOCK="$mod" timeout 60 sh "$mod/bin/holdwatch.sh" 9>&-
[[ $(calls) == $((n+1)) && $(cat "$fixture/forced") == 1 ]]
# Force unknown and ensure only three errors in 70s, no injection recovery.
echo '2560 1440 120 24' > "$mod/hold"
: > "$fixture/forced"; echo 0 > "$fixture/clock"
rm -f "$mod/.runtime/dpxctl.log"
timeout 60 sh "$mod/bin/holdwatch.sh"
[[ $(grep -c '自动调度核验失败' "$mod/.runtime/dpxctl.log") == 3 ]]
echo 'PASS default-on, any-mode eligibility, auto preference, pause, SF ownership, foreign/unknown, recovery, apply warning, stop/boot cleanup, healthy-watch cadence and failure rate limit'
