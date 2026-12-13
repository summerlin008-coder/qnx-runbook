# Changelog

All notable engineering iterations of **QNX Runbook** are documented here.

## 2026-12-12 · Local handoff

Reviewed implementation `a3f2d9dd14a911a59de4d335dd289ef52d20be0c` with Node.js 24.18.1. The changes are local. No remote release or submission update has been made.

- **Recording review.** The viewer now distinguishes saved recordings from a successful capture in the current page. Refreshing the host preserves the source. The report and Markdown export check the guest transcript digests and reject inconsistent guest summaries. The timestamp uses the second capture. The original recordings are unchanged.
- **Reproduction review.** [Quickstart](./README.md) now separates the Node-only path from the VM capture path. [Codelab](./docs/codelab/CODELAB.md) describes the shared directory and image checks, and includes the corrected serial prompt. The mobile linter controls now wrap within the panel. [Screenshots](./docs/screenshots/) cover all four tabs.
- **Verification.** All 11 tests and `npm run verify:truth` passed. The broken sample exited 2 with two errors, five warnings and one informational finding. The repaired sample exited 0 with no findings. Local headless Chromium checked all four tabs at 1280×800, 1440×900 and 390×844, with 52 px headers, no page overflow and no console errors. Export, lint and process search worked.
- **Scope.** A test server replayed the existing fixture and a failure response to exercise the capture button. This review did not rebuild the image or boot a new QNX guest. The SHA-256 checks cover consistency of the captured commands and script results. They do not authenticate the origin or cover timing and host lint metadata.

## v3.0.0 — GPT-6.2-Astra Architecture Hardening & 3-Pass Browser Audit
- **Security & Linter Accuracy (`src/engine/buildfile_lint.mjs`)**: Added `redactLineSecrets()` before constructing any diagnostic excerpt so `QNX8-SEC-001` never persists secret literals; separated `[+script]` command scope from file manifest entries and added `QNX8-LOG-002` ordering check (`slogger2` before drivers).
- **Capture Integrity (`src/engine/diff_report.mjs`, `src/host/qemu_capture.mjs`)**: Upgraded to canonical v2 SHA-256 digests (`computeCaptureDigestV2`) covering `phase`, `unameOutput`, `pidin`, `slog2info`, `ifconfig`, and `scriptRun`; replaced `pkill -x` with run-scoped `-pidfile` cleanup; tightened `FIXED_PROBE_SCRIPT` with `set -e` assertions.
- **3-Pass Browser Geometry Fixes (`web/`)**: Removed literal backticks from lint cards, wrapped `.terminal-block` cleanly without horizontal clipping, made all 4 mobile tabs fit inside `390px` (`scrollWidth === innerWidth`), and verified `0` console errors across `1280x800`, `1440x900`, and `390x844`.

## v2.0.0 — Mobbin Design Elevation & Verbatim Live Codelab
- **Visual Calibration**: Aligned KPI strip, single-row `<= 52px` header with `28x28` geometric logo, flush-right panel action bars, and inline-code Markdown Codelab rendering against Mobbin developer tooling benchmarks (`WorkOS`, `Better Stack`, `Vercel Monitoring`).
- **Live Codelab (`docs/codelab/CODELAB.md`)**: Replaced all placeholders with verbatim `QNX qnx-runbook 8.0.0` serial captures from `data/verified-session/`.
- **Optional Gemini Media Upgrade**: Added `.env.example` and `scripts/upgrade_with_gemini_media.sh`.

## v1.0.0 — Real QNX OS 8.0.0 QEMU Boot, Capture Pipeline & Multi-Tab Viewer
- **QNX SDP 8.0 Unlock & Build**: Configured isolated Lima `qnx-host` VM + `tonistiigi/binfmt` `amd64` runner + `mkqnximage --type=qemu --arch=x86_64` producing compact `150 MB` `disk-qemu` and `11 MB` `ifs.bin`.
- **Serial Capture Driver (`src/host/qemu_capture.mjs`)**: Built deterministic marker-framed serial stdio driver capturing real `Before` (exit `1`) vs. `After` (exit `0`) telemetry on live `QNX qnx-runbook 8.0.0`.
- **Backend & Web Viewer (`src/server.mjs`, `web/`)**: Added `/api/live-report`, `/api/export/markdown`, `/api/codelab`, `/api/capture`, and 4-tab viewer (`Diff Report`, `.build Linter`, `Guest Telemetry`, `Codelab`).
