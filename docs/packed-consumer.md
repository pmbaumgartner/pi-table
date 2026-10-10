# Packed consumer verification

## Scope and recorded artifact

Verified an **actual `npm pack` tarball**, not a dry run, workspace link, or source-path import. The independent consumer is `/tmp/pi-table-bpst-packed/consumer` (macOS real path `/private/tmp/pi-table-bpst-packed/consumer`), outside the repository. Temporary evidence is retained under `/tmp/pi-table-bpst-packed`; it is not a permanent repository fixture.

- Node **24.13.1**, npm **11.8.0**, TypeScript **6.0.3**.
- Host development dependency: `@earendil-works/pi-coding-agent@1.0.4`.
- Runtime peer: `@earendil-works/pi-tui@1.0.4`.
- Latest tested artifact: `/tmp/pi-table-bpst-packed/latest-artifacts/local-pi-table-0.0.0.tgz`.
- Package: `@local/pi-table@0.0.0`; **33 files**, 35,377 packed bytes, 108,585 unpacked bytes.
- SHA-256: `4f5aaa927c0718cbaa3ba4451ffbb9ae8204ed0aed32bc47731ce2d2ab9c8554`.
- Original 30-file baseline remains at `/tmp/pi-table-bpst-packed/artifacts/local-pi-table-0.0.0.tgz` (SHA-256 `389a359dad209ebd903dff0e6dbdccd862e8248acbb23f00e23ae634349bb604`).
- npm reported `bundled: []`.

The latest archive includes the then-current README and all six docs, including the previous revision of this document; it precedes the runtime-results update below. `latest-pack.json` records the exact file inventory and the retained tarball is the authoritative tested snapshot, not the moving working tree. **Re-pack and repeat installation after those changes**; do not expect the same checksum or file count. That tested snapshot used `@local/pi-table`, `0.0.0`, `private: true` and `UNLICENSED`. The owner has since approved version **0.1.0** and **MIT**, retaining `@local/pi-table` and `private: true` for continued local manual testing. Final public naming/scope ownership, local acceptance and publication authorization remain release gates. Nothing was published.

## Shipped contents and dependency boundary

The recorded archive contains `package.json`, `README.md`, `PLAN.md`, six documents (`docs/packed-consumer.md`, `docs/performance.md`, `docs/stage-1-integration.md`, `docs/stage-3-theme.md`, `docs/stage-4-integration.md`, `docs/stage-5-validation.md`), and six `dist` module families: `cell-text`, `index`, `layout`, `render`, `table`, `types`. Each family ships `.js`, `.js.map`, `.d.ts`, and `.d.ts.map`. Source maps are shipped; there is no standalone `src`, `test`, `examples`, or `node_modules` directory in this archive. The new consumer example is a repository development fixture, not an automatically discovered shipped extension.

The installed package has no `dependencies` and no `pi` resource manifest. Its only peer is Pi TUI. Emitted JavaScript retains external TUI imports rather than bundling host code. Initial production installation had five audited packages (consumer, table, TUI, `get-east-asian-width@1.6.0`, `marked@18.0.11`), no coding-agent dependency, and zero audit vulnerabilities. After adding development tools, `npm ls --omit=dev` still lists only table and TUI as direct production packages; `npm audit --omit=dev` reports zero vulnerabilities.

`npm ls @local/pi-table @earendil-works/pi-tui @earendil-works/pi-coding-agent typescript` shows one TUI **1.0.4** shared/deduped by table and host. A filesystem search finds only one `@earendil-works/pi-tui/package.json`. No bundled Pi duplicates or production coding-agent dependency were found.

## Reproduction

Run from the repository (use a new empty directory if reproducing):

```sh
mkdir -p /tmp/pi-table-bpst-packed/latest-artifacts /tmp/pi-table-bpst-packed/consumer
npm pack --json --pack-destination /tmp/pi-table-bpst-packed/latest-artifacts \
  > /tmp/pi-table-bpst-packed/latest-pack.json
shasum -a 256 /tmp/pi-table-bpst-packed/latest-artifacts/*.tgz
tar -tzf /tmp/pi-table-bpst-packed/latest-artifacts/local-pi-table-0.0.0.tgz
cp examples/packed-consumer/updating-table.ts /tmp/pi-table-bpst-packed/consumer/
cd /tmp/pi-table-bpst-packed/consumer
npm init -y
npm pkg set type=module
npm install --save-exact ../latest-artifacts/local-pi-table-0.0.0.tgz \
  @earendil-works/pi-tui@1.0.4
npm ls --all
npm install --save-dev --save-exact @earendil-works/pi-coding-agent@1.0.4 \
  typescript@6.0.3 @types/node@24 @modelcontextprotocol/sdk@1.32.1
npm ls @local/pi-table @earendil-works/pi-tui @earendil-works/pi-coding-agent typescript
```

`npm pack` successfully ran the real `prepack` build. The installed table resolves inside the consumer's own `node_modules`; there are no repository symlinks or TypeScript path aliases.

### ESM and import behavior

The retained `consumer/smoke.mjs` passed with `node smoke.mjs`. It asserts:

- Public `import('@local/pi-table')` has exactly one runtime export, `Table`.
- A separate Node process importing only that public entry exits within five seconds with exit code zero and **empty stdout/stderr**.
- Resolution points to this independent consumer's installed artifact.
- Rendering changes from `Before` to `After` after `setRows()`.
- Installed metadata points declarations to `./dist/index.d.ts`, has version `0.0.0`, and has no runtime dependency or Pi resource manifest.

Together with inspection of the emitted import graph (table/layout/render/cell-text and external TUI only), this supports no automatic extension registration, command registration, or UI activation on library import. This is not a claim that every possible host environment or dependency side effect has been exhaustively instrumented.

### Emitted declarations and consumer extension

`consumer/library-types.ts` imports `Table` and all eight public type exports by **package name**, assigns the table to Pi's `Component`, and exercises render/invalidate/setRows/setColumns/setTheme. A `@ts-expect-error` verifies that invalid row values are rejected. It passed with library checking enabled:

```sh
./node_modules/.bin/tsc --ignoreConfig --strict --noEmit --skipLibCheck false \
  --module NodeNext --moduleResolution NodeNext --target ES2023 \
  --types node library-types.ts
```

The repository fixture `examples/packed-consumer/updating-table.ts`, copied into the consumer, registers `/packed-table` **only in its explicit extension factory**. The first invocation mounts a namespaced widget and retains its `Table` and injected redraw callback. Subsequent invocations update that **same mounted Table** via `setRows()` followed by host `requestRender()`, rather than replacing it. `/packed-table clear` removes it and releases retained refs/reset step; session start/shutdown also release refs. Non-TUI mode does nothing. The table uses the injected theme. There are no timers, authentication operations, or persistent settings changes.

The copied extension passed full declaration checking with TypeScript 6.0.3:

```sh
./node_modules/.bin/tsc --ignoreConfig --strict --noEmit --skipLibCheck false \
  --module ESNext --moduleResolution Bundler --resolveJsonModule \
  --target ES2023 --types node updating-table.ts
```

**Host declaration limitations observed, not hidden:** strict NodeNext checking of the extension initially fails with TS1543 in Pi AI's generated model declarations (JSON imports without import attributes). Bundler resolution avoids that unrelated host issue, but initially exposes TS2307 in `@google/genai` for missing `@modelcontextprotocol/sdk/client/index.js`. Explicitly installing SDK **1.32.1** as a consumer development dependency resolves the latter. `skipLibCheck` stayed false. The table-only NodeNext check passes without either workaround to table code. TypeScript 6 also requires `--ignoreConfig` when explicit source files are passed beside a tsconfig.

Evidence files include `pack.json`, `tar-files.txt`, `production-tree.txt`, `final-production-tree.txt`, `typecheck.log` (initial NodeNext failure), `bundler-typecheck.log` (final empty/success), and the independent consumer package lock and scripts.

## Actual Pi PTY runtime observations

Following coordination with the parent/integration agent, reused the Python `pty.openpty` technique from `/tmp/pi-table-pty.py`. The independent-consumer driver is `/tmp/pi-table-bpst-packed/packed-pty.py`; run with `python3 /tmp/pi-table-bpst-packed/packed-pty.py`. It launches the **consumer-installed** Pi 1.0.4 with a real 80x30 PTY and separate empty configuration directories per mode, `runtime/agent-regular` and `runtime/agent-fullscreen`. No user settings, theme, or auth were modified, and no model prompts/calls were submitted. Startup warned that no models were available.

Invocation from the independent consumer:

```sh
PI_CODING_AGENT_DIR=/tmp/pi-table-bpst-packed/runtime/agent-regular \
  ./node_modules/.bin/pi --offline --no-session --no-extensions --no-mcp \
  --no-skills --no-prompt-templates --no-context-files --no-themes \
  --use-theme dark --tui-mode regular -e ./updating-table.ts
# Repeated with --tui-mode fullscreen and a separate agent directory.
```

In **both regular and fullscreen**, sent `/packed-table` twice, `/packed-table clear`, reopened, cleared again, and `/quit`. Both processes exited **0**. Captured first-command output contains the rounded Step/Status table and `1 | Updated`; the second contains the incremental changed row `2 | Updated`. Clear output repaints host content without a table row; reopening shows step **1** again. Subsequent slash commands and quit are accepted after clear, establishing runtime command-input restoration. This exercises mutation/redraw of the retained mounted component on the second invocation, not merely setter use before first render.

Raw streams, stripped text, and per-action captures are retained under `/tmp/pi-table-bpst-packed/runtime/`: `regular.ansi`, `fullscreen.ansi`, and `*-step1`, `*-step2`, `*-clear`, `*-reopen`, `*-clear-again`, `*-quit` files with `.ansi`/`.txt` suffixes. The raw clear stream includes host repaint/erase operations; text stripping alone is not a terminal emulator and cannot prove absence of residual visual artifacts.

After installing the latest actual tarball and copying the revised fixture, `node smoke.mjs`, the strict table-only NodeNext declaration check, and the full-library-checking Bundler extension check all passed again. The installed artifact is identified by the SHA-256 above; the runtime used that consumer, not repository source imports.

**Evidence boundary:** this consumer exercised the initial dark theme at 80x30.
Broader resize, active theme replacement and terminal-emulator composition checks
are recorded for the main examples in [Stage 5 validation](stage-5-validation.md),
not claimed for this consumer. Physical font/contrast and arbitrary terminal
sizes are not guaranteed. MIT and version 0.1.0 are now approved for release
preparation, but final public naming, further local acceptance and publication
authorization remain outstanding. This historical runtime evidence does **not**
declare v0.1 ready or authorize publication.
Final documentation-only re-packs can be recorded in Kata without recursively
embedding a tarball's own checksum in its shipped report.
