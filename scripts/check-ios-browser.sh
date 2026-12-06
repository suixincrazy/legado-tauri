#!/usr/bin/env bash
set -euo pipefail

node scripts/build-source-runtime-check.cjs
xcodegen generate --spec scripts/ios-browser-checks/project.yml
for family in iPhone iPad; do
  simulator=$(xcrun simctl list devices available -j | python3 -c 'import json,sys; family=sys.argv[1]; runtime,device=next((runtime,d) for runtime,devices in json.load(sys.stdin)["devices"].items() if ".iOS-18-" in runtime for d in devices if family in d["name"]); print(runtime,device["name"],file=sys.stderr); print(device["udid"])' "$family")
  echo "Testing $family on iOS 18: $simulator"
  xcrun simctl bootstatus "$simulator" -b
  log="$RUNNER_TEMP/source-browser-$family-tests.log"
  if ! xcodebuild test -project scripts/ios-browser-checks/SourceBrowserChecks.xcodeproj -scheme SourceBrowserChecks -destination "platform=iOS Simulator,id=$simulator" -destination-timeout 120 -parallel-testing-enabled NO CODE_SIGNING_ALLOWED=NO > "$log" 2>&1; then
    cat "$log"
    xcrun simctl shutdown "$simulator"
    exit 1
  fi
  tail -35 "$log"
  xcrun simctl shutdown "$simulator"
done
