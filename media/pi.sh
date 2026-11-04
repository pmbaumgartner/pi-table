#!/bin/sh
# Run Pi for screenshots with a fresh agent dir seeded from media/pi-agent: no
# credentials, user settings, sessions or network. The only model points at a
# closed local port, so an accidental prompt fails locally. VHS's xterm.js renders
# truecolor, which Pi only uses when COLORTERM says so.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
agent=$root/media/.pi-agent
rm -rf "$agent"
cp -R "$root/media/pi-agent" "$agent"
cd "$root"
COLORTERM=truecolor PI_CODING_AGENT_DIR=$agent PI_OFFLINE=1 exec ./node_modules/.bin/pi \
  --no-session --no-extensions --no-skills --no-context-files --no-mcp \
  --no-prompt-templates --no-approve "$@"
