# The jobs browser at 64 columns: lower-priority columns hide and a notice says which.
# Regenerate with `npm run media`.
Set Rows 20
Source media/setup.tape
Set Columns 64

Hide
Type "media/pi.sh -e ./examples/custom-screen.ts" Enter
Wait+Screen@20s /demo/
Show

Type "/table-screen" Enter
Sleep 1s
Screenshot media/responsive.png
Sleep 500ms
