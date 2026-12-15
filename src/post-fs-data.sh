#!/system/bin/sh
MODDIR=$(cd "${0%/*}" && pwd)
. "$MODDIR/common.sh"
# Runtime targets never survive a reboot. Preserve the existing early-refresh
# behavior on the supported firmware, saving the values used before this boot.
rm -f "$MODDIR/hold" "$MODDIR/hold.tmp" "$RUN/original_bpp" "$RUN/stopping" "$RUN/pace120.owner" "$RUN/auto_pace_paused" "$RUN"/prop_*
# Persistent opt-in is independent of boot-scoped ownership and hold state.
# 默认开启，用户显式关闭（0）会保留。
[ -f "$MODDIR/auto_pace120" ] || printf '1\n' > "$MODDIR/auto_pace120"
update_desc 待连接
firmware_ok || exit 0
mkdir -p "$RUN"
chmod 700 "$RUN"
for rp in /data/adb/ksu/bin/resetprop /data/adb/magisk/resetprop "$(command -v resetprop)"; do
  [ -x "$rp" ] || continue
  for name in support_builtin_high_fps_when_pluggable_connected enable_optimal_refresh_rate; do
    getprop "vendor.display.$name" > "$RUN/prop_$name"
    "$rp" -n "vendor.display.$name" 1
  done
  break
done
exit 0
