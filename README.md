# QNX Runbook

[Watch the demo on YouTube](https://youtu.be/PpkgkBMQQtQ)

**Host-side pre-boot diagnostics, live QNX OS 8.0 QEMU serial telemetry diffing, and reproducible Codelab for QNX Software Development Platform (SDP) 8.0.**

- **Devpost Hackathon Tracks**: **Best of Developer Tooling & Host Tools** + **Best Codelab / Tutorial**
- **Target OS**: QNX Software Development Platform (SDP) 8.0 (`QNX qnx-runbook 8.0.0 2026/10/30-09:10:05EDT x86pc x86_64`)
- **License**: [MIT](./LICENSE) *(no QNX SDK binaries or target disk images are included in this repository)*

![QNX Runbook Diff Report](./docs/screenshots/v3_desktop.png)

---

## How QNX SDP 8.0 & QEMU Are Used

1. **QNX 8.0 Buildfile & Migration Static Linter (`src/engine/buildfile_lint.mjs`)**: Catches QNX 7.1 to 8.0 migration errors before boot — legacy `io-pkt` / `devnp-*` networking (`QNX8-NET-001`), SDP 8.0.2+ `/system/xbin` to `/system/bin` path changes (`QNX8-PATH-001`), `slogger2` ordering before drivers (`QNX8-LOG-001` / `QNX8-LOG-002`), missing `devc-ser*` serial consoles (`QNX8-SER-001`), missing `pidin`/`slog2info` diagnostics (`QNX8-DIAG-001`), and credential redaction (`QNX8-SEC-001`).
2. **Official `mkqnximage` Target & Headless QEMU Serial Runner (`src/host/qemu_capture.mjs`)**:
   - Builds a compact (~150 MB `disk-qemu`, ~11 MB `ifs.bin`) QNX OS 8.0 `x86_64` QEMU image using official `mkqnximage --type=qemu --arch=x86_64`.
   - Boots `qemu-system-x86_64` with `-snapshot -display none -serial stdio` (via an isolated Ubuntu 24.04 Lima VM + `tonistiigi/binfmt` on Apple Silicon macOS, or natively on x86_64 Linux).
   - Executes both a legacy QNX 7.1 probe script (`Before`, exit `1`) and a repaired QNX 8.0 probe script (`After`, exit `0`) inside the live guest while capturing verbatim `uname -a`, `pidin -f abNpJB`, `slog2info -S`, and `ifconfig -a` outputs.
3. **SHA-256 Integrity-Checked Diff Engine (`src/engine/diff_report.mjs`)**: Refuses simulated captures (`E_PROVENANCE_LOCKED`), verifies canonical v2 SHA-256 digests over all guest outputs, and exports auditable Markdown post-mortem reports (`GET /api/export/markdown`).
4. **Local Post-Mortem Viewer (`web/` + `src/server.mjs`)**: Multi-tab dark-terminal dashboard featuring `Diff Report`, `.build Linter`, `Guest Telemetry` (`pidin` process table + `slog2info` severity breakdown + `ifconfig`), and single-source `Codelab`.

| `.build` Static Linter | Live `pidin` & `slog2info` Telemetry | Interactive Codelab |
|---|---|---|
| ![Linter](./docs/screenshots/v3_linter.png) | ![Telemetry](./docs/screenshots/v3_telemetry.png) | ![Codelab](./docs/screenshots/v3_codelab.png) |

---

## Reproducible Setup & Quickstart

### Prerequisites
- **Node.js >= 20**
- **QNX SDP 8.0** (free non-commercial license via [QNX Everywhere](https://www.qnx.com/products/everywhere/), staged outside git in `.qnx-artifacts/`)
- **QEMU (`qemu-system-x86_64`)**: native on x86_64 Linux, or inside a Lima `vz` Ubuntu 24.04 VM on Apple Silicon macOS (see [docs/codelab/CODELAB.md](./docs/codelab/CODELAB.md))

### Commands

```bash
cp .env.example .env            # Optional keys (not required for core QNX diagnostics)
npm run preflight               # Probe host OS, Lima VM, QEMU 8.2.2, and QNX SDP 8.0 readiness
npm run lint:broken             # Static check on QNX 7.1-era broken template (exits 2)
npm run lint:fixed              # Static check on QNX 8.0 repaired template (exits 0)
npm run capture                 # Boot live QNX OS 8.0 QEMU guest and capture Before/After diff
npm run serve                   # Start local Runbook Viewer at http://127.0.0.1:4800/
npm test                        # Run unit & integration test suite (7/7 tests)
npm run verify:truth            # Verify LICENSE, .gitignore SDK exclusions, and zero secrets/placeholders
```

---

## Codelab (Best Codelab / Tutorial)

Follow the complete step-by-step hands-on tutorial with verbatim QNX OS 8.0.0 outputs in [docs/codelab/CODELAB.md](./docs/codelab/CODELAB.md) (also rendered directly inside the `Codelab` tab of `npm run serve`).

## Architecture & Design Docs

- [ARCHITECTURE.md](./ARCHITECTURE.md)
- [DESIGN_SPEC.md](./DESIGN_SPEC.md)
- [CHANGELOG.md](./CHANGELOG.md)
- [scripts/upgrade_with_gemini_media.sh](./scripts/upgrade_with_gemini_media.sh) — optional helper to generate Lyria 3.5 music, Omni 1.2 Flash video, and Gemini 3.8 Flash TTS once `GEMINI_API_KEY` is set.
