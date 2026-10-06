# Pi Table

A small, composable TypeScript table component for Pi extension interfaces.

The goal is to make structured data easy to display in status widgets, inspection screens, and other extension-owned panels—without asking each extension author to manage terminal geometry or escape sequences.

**Early development:** this repository is a scaffold, not a working table library. Rendering is not implemented, and the public API is still provisional.

## Vision

An extension author should be able to describe columns against existing domain objects, place a table in a Pi UI, and replace its rows as data changes.

Inspired by Rich's tables, the intended component will handle:

- Width-aware column sizing, wrapping, truncation, and alignment.
- Multiline and Unicode text that stays within the available terminal width.
- Padding, border presets, and styling through the host's theme.
- Predictable updates as data, terminal width, or themes change.

The aim is a focused Pi-native component, not full Rich compatibility.

## Design principles

- **Composable:** use Pi's public component interfaces rather than introduce another UI framework.
- **Display-focused:** the table owns presentation; the host owns fetching, ordering, input, scrolling, redraw scheduling, and lifecycle.
- **Literal text:** treat data as text, not markup or terminal commands; keep styling explicit.
- **Small API:** favor declarative columns and bulk row updates over multiple competing state models.
- **Safe to import:** no automatic command registration, background tasks, or UI side effects.

Selection, editing, sorting controls, virtualization, and automatic chat or tool integration are outside the initial scope.

## Development

Use Node.js 24 and npm:

```sh
npm ci
npm run check
npm pack --dry-run
```

Implementation work and acceptance criteria are tracked in Kata project `pi-table`, under milestone `c8x2`. Run `kata show c8x2` for the roadmap.

The package is currently private. Its final name, license, and release readiness remain to be decided.
