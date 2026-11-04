# Semantic spans and match highlighting from examples/styled-spans.ts.
# Regenerate with `npm run media`.
Set Rows 9
Source media/setup.tape

Hide
Type "media/pi.sh -e ./examples/styled-spans.ts" Enter
Wait+Screen@20s /demo/
Show

Type "/table-spans" Enter
Sleep 1s
Type "re"
Sleep 1s
Screenshot media/styled-spans.png
Sleep 500ms
