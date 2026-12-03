#!/system/bin/sh
MODDIR=$(cd "${0%/*}" && pwd)
. "$MODDIR/common.sh"
[ -d "$RUN" ] || exit 0
failed=0
sh "$MODDIR/bin/dpxctl.sh" stop || failed=1
restorer=0
for rp in /data/adb/ksu/bin/resetprop /data/adb/magisk/resetprop "$(command -v resetprop)"; do
  [ -x "$rp" ] || continue
  restorer=1
  for name in support_builtin_high_fps_when_pluggable_connected enable_optimal_refresh_rate; do
    [ -f "$RUN/prop_$name" ] || continue
    prev=$(cat "$RUN/prop_$name")
    if { if [ -n "$prev" ]; then "$rp" -n "vendor.display.$name" "$prev"; else "$rp" --delete "vendor.display.$name"; fi; }; then
      rm -f "$RUN/prop_$name" || failed=1
    else
      log "✗ 无法恢复 vendor.display.$name"
      failed=1
    fi
  done
  break
done
if [ "$restorer" -eq 0 ]; then
  for name in support_builtin_high_fps_when_pluggable_connected enable_optimal_refresh_rate; do
    [ ! -f "$RUN/prop_$name" ] || { log "✗ 缺少 resetprop，无法恢复 vendor.display.$name"; failed=1; }
  done
fi
exit "$failed"
