# Semantic example styling — `pi-table#a8w1`

## Change

The shared example fixture uses the existing general-purpose `theme.cell`
row/column context. Only the Status column is decorated: Queued uses `muted`,
Running uses `accent` plus bold, and Done uses `success`. Unknown values and
ordinary names/numbers remain neutral. Labels are retained, so color is not the
only state cue. No status vocabulary or coding-agent dependency was added to
the core table.

Callbacks read the active host theme through `() => ctx.ui.theme`. The live
widget now updates rows without reinstalling theme callbacks each second.
Both wrappers forward invalidation through their `Container`, clearing the
table's cached ANSI when the host replaces the theme.

## Automated evidence

`npm run check` passed build/typechecking and all 41 tests, with no failures or
skips. The focused example test verifies status token selection, neutral
names/numbers, unchanged readable labels, styled multiline filler segments,
SGR isolation even with unclosed decorators, and live accessor replacement
followed by invalidation without installing new callbacks. Existing stub-host
tests cover invalidation propagation through both example wrappers and the
widget's one-redraw-per-tick behavior. `git diff --check` passed.

These are automated render/stub-host checks, not screenshots or physical
terminal observations.

## Actual runtime evidence

Actual global Pi **1.1.0** was launched offline in isolated agent directories
at **80×30**, in both regular and fullscreen modes, loading the two example
extensions. Both processes exited **0**. No model calls or personal configuration
changes were made. The watched `probe` theme copied the local pinned **1.0.4**
dark/light palettes; this is not a claim of runtime testing against host 1.0.4.

The actual ANSI stream was interpreted with `pyte` into coordinate-preserving
terminal cell grids. Both surfaces in both modes showed:

- Queued: dark `9da5a9`, light `677176`, nonbold.
- Running: dark `a798d7`, light `7459b4`, bold.
- Done: dark `68b78d`, light `337e58`, nonbold.
- Names and durations: default foreground/background, nonbold. All captured
  data-row backgrounds were default. Status padding inherits foreground/bold,
  as expected for a full-segment decorator; time/trailing cells at x36–79 stayed
  neutral across all 52 captured data rows.

Widget checkpoints covered queued/running/done phases in both palettes.
Atomic dark-to-light replacement recolored Done and the header on the existing
widget. The custom screen showed all three labels immediately; replacing its
theme while it remained open recolored all statuses without reopening or
navigation. Existing headers changed from bold `a798d7` to bold `7459b4`.
The emulated 80×30 screen retained the caption, six task rows and close/paging
hints. Multiline behavior is covered by the automated integration test, not by
these single-line runtime fixtures.

Local diagnostic artifacts (not committed):

- Driver: `/tmp/pi-table-style-check/validate.py`
- Execution log: `/tmp/pi-table-style-check/run.log`
- Captures:
  `/var/folders/49/l0xcvz7x4hj5_6434zsf6lhc0000gn/T/pi-table-style-vculrm7m`
  contains per-mode raw ANSI, text displays, JSON cell grids and `summary.json`.

The parent inspected the checkpoint displays and independently verified
neutral name/time cells, backgrounds, and trailing-cell state from the captured
JSON. These are actual runtime and terminal-emulator observations, **not pixel
screenshots or human perception checks**. Physical font weight, perceived
contrast, and a user's terminal-default background remain unverified. Narrow
and short-height composition was not re-audited for this styling-only change;
the previously recorded limitations in
[Stage 5 validation](stage-5-validation.md) still apply.
