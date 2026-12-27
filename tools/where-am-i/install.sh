#!/bin/bash
# Builds WhereAmI and has launchd run it every three hours, and whenever you log in.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
support="$HOME/Library/Application Support/WhereAmI"
app="$support/WhereAmI.app"
label="com.willmandeno.where-am-i"
agent="$HOME/Library/LaunchAgents/$label.plist"

mkdir -p "$app/Contents/MacOS"
cp "$here/Info.plist" "$app/Contents/Info.plist"
# The command-line tools can ship an SDK newer than their compiler, so try each SDK, newest first.
built=""
for sdk in "" $(ls -d /Library/Developer/CommandLineTools/SDKs/MacOSX[0-9]*.sdk 2>/dev/null | sort -rV); do
  if swiftc -O ${sdk:+-sdk "$sdk"} "$here/main.swift" -o "$app/Contents/MacOS/WhereAmI" 2>/dev/null; then built=1; break; fi
done
[ -n "$built" ] || { echo "Could not compile WhereAmI with any installed SDK" >&2; exit 1; }
codesign --force --sign - "$app"

cat > "$agent" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key><array><string>$app/Contents/MacOS/WhereAmI</string></array>
  <key>StartInterval</key><integer>10800</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardErrorPath</key><string>$support/log.txt</string>
</dict>
</plist>
PLIST

[ "${1:-}" = "--build-only" ] && { echo "Built $app"; exit 0; }
launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$agent"
echo "Installed. Log: $support/log.txt"
