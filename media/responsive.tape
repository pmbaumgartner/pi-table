# A 40-column split keeps the search, run numbers and job status visible.
# Regenerate with `npm run media`.
Set Rows 17
Source media/setup.tape
Set Columns 40

Hide
Type "media/pi.sh -e ./examples/custom-screen.ts" Enter
Wait+Screen@20s /demo/
Show

Type "/table-screen" Enter
Sleep 600ms
Type "unit"
Sleep 300ms
Down
Sleep 500ms
Screenshot media/responsive.png
Sleep 500ms
