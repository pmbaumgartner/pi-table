# Project instructions

## Kata issue workflow

- Run `kata quickstart` from this repository for current CLI usage and completion rules.
- Find the next available issue with `kata next --unowned --agent` (this selected `v0z8` when these instructions were added). Use `kata ready --unowned --agent` to inspect the queue.
- Read the issue with `kata show <ref> --agent`, then claim it with `kata claim <ref>` before implementation. Prefer `--agent` for ordinary reads and mutations.
- Record useful progress with `kata comment <ref> --body "..." --agent`. Close only after the work is complete and verified: `kata close <ref> --done --message "What changed and how it was verified" --commit <sha> --agent`.
- If work remains, leave the issue open and explain what remains in a comment; use `kata label add <ref> needs-review --agent` when review is needed.

- Always commit code changes and add the commit hash as evidence on the associated Kata issue; work without code changes, such as a human review or documentation-only update, is exempt.
