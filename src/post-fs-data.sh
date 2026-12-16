#!/system/bin/sh
MODDIR=$(cd "${0%/*}" && pwd)
. "$MODDIR/common.sh"
# Runtime targets never survive a reboot. Preserve the existing early-refresh
# behavior on the supported firmware, saving the values used before this boot.
mkdir -p "$STATE" "$RUN"
chmod 700 "$STATE" "$RUN"
rm -f "$STATE/hold" "$STATE/hold.tmp" "$MODDIR/hold" "$MODDIR/hold.tmp" "$RUN/original_bpp" "$RUN/stopping" "$RUN/pace120.owner" "$RUN/auto_pace_paused" "$RUN"/prop_*
# Persistent opt-in is independent of boot-scoped ownership and hold state.
# Migrate legacy preference in $MODDIR if present; otherwise default on (1).
if [ ! -f "$STATE/auto_pace120" ]; then
  if [ -f "$MODDIR/auto_pace120" ]; then
    cp -f "$MODDIR/auto_pace120" "$STATE/auto_pace120"
  else
    printf '1\n' > "$STATE/auto_pace120"
  fi
fi
update_desc 待连接
firmware_ok || exit 0
for rp in /data/adb/ksu/bin/resetprop /data/adb/magisk/resetprop "$(command -v resetprop)"; do
  [ -x "$rp" ] || continue
  for name in support_builtin_high_fps_when_pluggable_connected enable_optimal_refresh_rate; do
    getprop "vendor.display.$name" > "$RUN/prop_$name"
    "$rp" -n "vendor.display.$name" 1
  done
  break
done
exit 0
