# QNX Runbook — Design Specification (`DESIGN_SPEC.md`)

Anti-slop visual system for the local Web Runbook Post-Mortem Viewer (`web/`), calibrated directly against **Mobbin** (`WorkOS Web Dark Mode Dashboard`, `Better Stack Web Incident Dashboard`, and `Vercel Monitoring`).

## 1. Mobbin Benchmark Calibration Notes

- **Neutral Obsidian & Hairline Precision (WorkOS / Better Stack)**: Use `1px` crisp dividers (`#1F2837`) with zero drop-shadow card walls; anchor large `tabular-nums` KPI numerals at the top of the workspace (`Before Exit`, `After Exit`, `Active Processes`, `Network Stack`, `NIC Status`).
- **Single-Row Compact Header (`<= 52px`)**: `28x28` fixed brand mark (`flex: 0 0 28px`), inline tab navigation (`Diff Report`, `.build Linter`, `Guest Telemetry`, `Codelab`), and right-aligned live provenance pill.
- **Asymmetric Two-Column Layout**: `minmax(0, 1fr) 356px` desktop workspace with `min-width: 0; overflow: hidden` on the focal column and a `356px` sticky telemetry/provenance rail.

## 2. Color Tokens (Strictly Named Hex Palette)

| Token | Hex | Role |
|---|---|---|
| `--bg-canvas` | `#0B0E14` | Primary dark obsidian workspace background |
| `--bg-surface` | `#121721` | Panel, editor, and trace inspector surface |
| `--bg-well` | `#080B10` | Code editor, terminal log, and input well |
| `--border-hairline` | `#1F2837` | 1px structural dividers |
| `--ink-primary` | `#E6EDF3` | High-contrast text and diagnostic labels |
| `--ink-muted` | `#8B98AB` | Secondary metadata and timestamps |
| `--accent-qnx` | `#F59E0B` | Primary QNX telemetry / amber action accent |
| `--sem-pass` | `#22C55E` | Verified host pass / resolved check |
| `--sem-fail` | `#EF4444` | Error diagnostic / failing exit code |

## 3. Typography & Numeric Discipline

- **UI Sans**: `-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif`
- **Monospace**: `"JetBrains Mono", "SF Mono", ui-monospace, Menlo, monospace`
- All counts, PIDs, port numbers, exit codes, and SHA-256 digests enforce `font-variant-numeric: tabular-nums`.

## 4. Anti-Slop Guardrails

- Zero uniform card grids with box shadows.
- Zero purple/cyan gradients or decorative glowing blobs.
- Zero ALL-CAPS eyebrow clutter above every section.
- Zero arrow suffixes on buttons; action labels use direct verbs (`Run Linter`, `Export Markdown`, `Re-Run QEMU Capture`).
- Zero literal markdown backticks rendered inside UI labels.
