#!/usr/bin/env bash
set -euo pipefail

node scripts/build-source-runtime-check.cjs
node scripts/build-http-tts-login-check.cjs
node scripts/build-uncached-speech-check.cjs
xcodegen generate --spec scripts/ios-browser-checks/project.yml
uname -m
xcodebuild -version
failed=0
simulator=""
cleanup() { if [[ -n "$simulator" ]]; then xcrun simctl shutdown "$simulator" || true; fi; }
trap cleanup EXIT
for family in iPhone iPad; do
  simulator=$(xcrun simctl list devices available -j | python3 -c 'import json,sys; family=sys.argv[1]; runtime,device=next((runtime,d) for runtime,devices in json.load(sys.stdin)["devices"].items() if runtime == "com.apple.CoreSimulator.SimRuntime.iOS-18-5" for d in devices if family in d["name"]); print(runtime,device["name"],file=sys.stderr); print(device["udid"])' "$family")
  echo "Testing $family on iOS 18.5: $simulator"
  xcrun simctl bootstatus "$simulator" -b
  log="$RUNNER_TEMP/source-browser-$family-tests.log"
  if ! xcodebuild test -project scripts/ios-browser-checks/SourceBrowserChecks.xcodeproj -scheme SourceBrowserChecks -destination "platform=iOS Simulator,id=$simulator" -destination-timeout 120 -parallel-testing-enabled NO CODE_SIGNING_ALLOWED=NO 2>&1 | tee "$log" | awk '/Test Case|Executed .* tests|error:|failed|TEST SUCCEEDED|TEST FAILED/ {print;fflush()}'; then
    cat "$log"
    failed=1
  fi
  tail -35 "$log"
  xcrun simctl shutdown "$simulator"
  simulator=""
done
exit "$failed"
