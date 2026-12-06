# Changelog

All notable engineering iterations of **QNX Runbook** are documented here.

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
