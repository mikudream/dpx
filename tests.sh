#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
for f in src/*.sh src/bin/*.sh; do bash -n "$f"; done
MODDIR="$PWD/src"
. src/common.sh
fixture="$PWD/test-fixture"
mkdir -p "$fixture"
trap 'rm -rf "$fixture"' EXIT
cat > "$fixture/dp_debug" <<'EOF'
 state=0x0
 link_rate=540000
 num_lanes=4
 resolution=2560x1440@144Hz
 pclock=580070KHz
 bpp=24
EOF
printf 'max_pclk_khz = 675000, org: 675000\n' > "$fixture/max_pclk_khz"
printf '24\n' > "$fixture/max_bpp"
printf '2560x1440 144 0 2720 1481 580070 0\n1920x1080 240 0 2200 1125 594000 0\n2560x1440 144 0 2720 1481 580080 0\n2560x1440\t120\t0\t2720\t1481\t495000\t0\n' > "$fixture/edid_modes"
[ "$(read_stream "$fixture")" = '2560x1440@144Hz 24 580070 540000 4' ]
[ "$(link_budget "$fixture")" = '4 540000 17280 720000 576000' ]
[ "$(phone_cap "$fixture")" = 675000 ]
[ "$(cap_clock 720000 675000 600000)" = 600000 ]
[ "$(cap_clock 720000 675000 0)" = 675000 ]
[ "$(max_bpp "$fixture")" = 24 ]
[ "$(edid_modes "$fixture" | wc -l | tr -d ' ')" = 3 ]
edid_modes "$fixture" | grep -qx '2560 1440 144 580080'
valid_mode 2560 1440 144 24
for args in '0 1440 144 24' '2560 1440 0 24' '2560 1440 144 31' '2560 1440 x 24' '2560 1440 099 24' '99999999999999999999 1 1 24'; do
  if valid_mode $args; then echo "validation incorrectly accepted $args"; exit 1; fi
done
sed -i 's/link_rate=540000/link_rate=0/' "$fixture/dp_debug"
if link_budget "$fixture"; then echo 'unknown link accepted'; exit 1; fi
cat > "$fixture/sf" <<'EOF'
Display 111
    connectionType=Internal
    displayModes=
        {id=7, hwcId=7, resolution=2560x1440, vsyncRate=144.00 Hz, group=0}
    displayManagerPolicy=unused
Display 222
    connectionType=External
    activeMode={id=0, hwcId=0, resolution=2560x1440, vsyncRate=60.00 Hz}
    displayModes=
        {id=2, hwcId=3, resolution=2560x1440, vsyncRate=143.99 Hz, group=0}
        {id=4, hwcId=4, resolution=1920x1080, vsyncRate=60.00 Hz, group=0}
    displayManagerPolicy=unused
EOF
[ "$(sf_mode_ids 222 2560x1440 144 < "$fixture/sf")" = '2 3 143.99' ]
[ -z "$(sf_mode_ids 333 2560x1440 144 < "$fixture/sf")" ]
[ "$(printf 'Display 222 (HWC display 1): port=21\nDisplay 111 (HWC display 0): port=1\n' | phys_hwc 222)" = 1 ]
cp -r src "$fixture/module"
mkdir "$fixture/mock-bin"
# Require the fd to actually be open, as Android toybox flock does.
printf '#!/usr/bin/env bash\n: >&"$2"\n' > "$fixture/mock-bin/flock"
printf '#!/usr/bin/env bash\necho called >> "${DPX_TEST_WRITES:?}"\nexit 1\n' > "$fixture/mock-bin/setprop"
chmod +x "$fixture/mock-bin/"*
DPX_TEST_WRITES="$fixture/writes"; export DPX_TEST_WRITES
PATH="$fixture/mock-bin:$PATH"; export PATH
printf 'disconnected\n' > "$fixture/status"
sed -i "s@^DP_STATUS=.*@DP_STATUS=\"$fixture/status\"@" "$fixture/module/common.sh"
for script in bin/modes.sh bin/diag.sh action.sh; do
  rc=0
  out=$(sh "$fixture/module/$script") || rc=$?
  [ "$rc" = 2 ]
  case "$script" in action.sh) [[ "$out" == *未检测到外接显示器* ]] ;; *) [ "$out" = '#ERROR no_display' ] ;; esac
done
[ ! -e "$fixture/module/hold" ] && [ ! -e "$DPX_TEST_WRITES" ]
# A watcher launched by the controller has no FD 9. Simulate the stale
# environment, advance time without sleeping, and exercise its stop path.
mkdir -p "$fixture/module/.runtime"
printf '2560 1440 120 24\n' > "$fixture/module/hold"
printf '#!/usr/bin/env bash\nexit 0\n' > "$fixture/mock-bin/setprop"
printf '#!/usr/bin/env bash\nexit 0\n' > "$fixture/mock-bin/sleep"
cat > "$fixture/mock-bin/date" <<'EOF'
#!/usr/bin/env bash
if [[ $1 != +%s ]]; then exec /usr/bin/date "$@"; fi
n=100
[[ ! -f $DPX_TEST_CLOCK ]] || read -r n < "$DPX_TEST_CLOCK"
echo "$((n+31))" > "$DPX_TEST_CLOCK"
echo "$n"
EOF
printf '#!/usr/bin/env bash\nexit 0\n' > "$fixture/mock-bin/getprop"
printf '#!/usr/bin/env bash\nexit 1\n' > "$fixture/mock-bin/pidof"
chmod +x "$fixture/mock-bin/"*
export DPX_TEST_CLOCK="$fixture/clock"
DPX_CONTROL_LOCK="$fixture/module" timeout 10 sh "$fixture/module/bin/holdwatch.sh" 9>&-
[ ! -e "$fixture/module/hold" ] && [ ! -e "$fixture/module/.runtime/stopping" ]
# Scheduling states and automatic ownership lifecycle use the richer mocks in
# test-auto.sh, including real PID/start identity and the controller lock path.
echo 'PASS shell syntax, budgets, EDID, SF isolation and watchdog lock'
