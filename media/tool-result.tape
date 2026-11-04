# examples/tool-result.ts rendering a replayed todo list in the transcript, no model needed.
# Regenerate with `npm run media`.
Set Rows 24
Source media/setup.tape

Hide
Type "media/pi.sh --session media/.pi-agent/sessions/release.jsonl -e ./node_modules/@earendil-works/pi-coding-agent/examples/extensions/todo.ts -e ./examples/tool-result.ts" Enter
Wait+Screen@20s /demo/
Show

Sleep 1.5s
Screenshot media/tool-result.png
Sleep 500ms
