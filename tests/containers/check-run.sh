#!/usr/bin/env bash
# check-run.sh: ./run start with a stand-in for Podman, so nothing is built. A failed build must stop the start. Exit 1 on any FAIL.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); bad=0; mkdir -p "$T/bin" "$T/home" "$T/tests"
cp -r "$HERE" "$T/tests/containers"
cat > "$T/bin/podman" <<'P'
#!/bin/sh
case "$1 $*" in
  build*"$BREAKS "*) echo "Error: building at STEP"; exit 1 ;;
  "container "* | "pod "*) exit 1 ;;
  exec*) echo answered ;;
esac
P
chmod 755 "$T/bin/podman"
start() { OUT=$(HOME="$T/home" PATH="$T/bin:$PATH" BREAKS="$1" "$T/tests/containers/run" start 2>&1); RC=$?; }
for image in garden-test-accounts garden-test-servers-build garden-test-servers garden-test-app; do
  start "$image"
  if [ $RC = 1 ] && grep -q "The build failed" <<< "$OUT" && ! grep -q Ready <<< "$OUT"; then echo "PASS $image fails to build: start stops"; else echo "FAIL $image fails to build: start stops (exit $RC)"; bad=1; fi
done
start none
if [ $RC = 0 ] && grep -q Ready <<< "$OUT"; then echo "PASS every build works: start says Ready"; else echo "FAIL every build works: start says Ready (exit $RC): $OUT"; bad=1; fi
rm -r -- "$T"; exit $bad
