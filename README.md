# QNX Runbook

[Watch the demo on YouTube](https://youtu.be/PpkgkBMQQtQ)

**Host-side pre-boot diagnostics, live QNX OS 8.0 QEMU serial telemetry diffing, and reproducible Codelab for QNX Software Development Platform (SDP) 8.0.**

- **Devpost Hackathon Tracks**: **Best of Developer Tooling & Host Tools** + **Best Codelab / Tutorial**
- **Target OS**: QNX Software Development Platform (SDP) 8.0 (`QNX qnx-runbook 8.0.0 2026/10/30-09:10:05EDT x86pc x86_64`)
- **License**: [MIT](./LICENSE) *(no QNX SDK binaries or target disk images are included in this repository)*

## Quickstart

### Review the recorded session with Node.js 20 or newer

Only Node.js and npm are needed to inspect the recording. From a checkout of this repository, run the following commands in the project root.

```bash
npm test
npm run verify:truth
npm run serve
```

Open [the local viewer](http://127.0.0.1:4800/). **Recorded QNX 8.0.0 session** identifies the serial transcripts saved in [data/verified-session](./data/verified-session/). In **Diff Report**, compare the two probe exit codes, then choose **Export Markdown**. In **Guest Telemetry**, filter processes by `io-sock`. The host preflight may show missing tools while you review the recording.

Run `npm run lint:broken` in a second terminal. Expect exit code 2 with two errors, five warnings and one informational finding. Run `npm run lint:fixed` separately. It should exit with code 0 and no findings. These checks examine two sample buildfiles on the host. The guest probes run in a single boot of a separately built image.

### Capture a fresh QNX session

The tested setup uses an Apple Silicon Mac, a Lima VM named `qnx-host` running Ubuntu 24.04, QEMU 8.2.2 and a licensed QNX SDP 8.0 x86_64 image. See [QNX Everywhere](https://www.qnx.com/products/everywhere/) for the SDK and [Codelab steps 1–4](./docs/codelab/CODELAB.md) for the shared directory, image build and file checks. The bundled runner invokes `limactl shell qnx-host`.

Once the image is ready, use **Re-Run QEMU Capture** in the viewer or run `npm run capture` in the host repository root. Both replace the saved session files in `data/verified-session/`. The expected probe exits are 1 and 0. A successful capture from the viewer displays **Captured this session**. Reloading the page reads the saved recording, including any capture made from the CLI. The capture time comes from the second probe.

![QNX Runbook Diff Report](./docs/screenshots/v3_desktop.png)

---

## How QNX SDP 8.0 & QEMU Are Used

1. **QNX 8.0 Buildfile & Migration Static Linter (`src/engine/buildfile_lint.mjs`)**: Catches QNX 7.1 to 8.0 migration errors before boot — legacy `io-pkt` / `devnp-*` networking (`QNX8-NET-001`), SDP 8.0.2+ `/system/xbin` to `/system/bin` path changes (`QNX8-PATH-001`), `slogger2` ordering before drivers (`QNX8-LOG-001` / `QNX8-LOG-002`), missing `devc-ser*` serial consoles (`QNX8-SER-001`), missing `pidin`/`slog2info` diagnostics (`QNX8-DIAG-001`), and credential redaction (`QNX8-SEC-001`).
2. **Official `mkqnximage` Target & Headless QEMU Serial Runner (`src/host/qemu_capture.mjs`)**:
   - Prepare the QNX OS 8.0 `x86_64` image separately with `mkqnximage --type=qemu --arch=x86_64`.
   - The runner boots `qemu-system-x86_64` with `-snapshot -display none -serial stdio` inside the Lima VM.
   - It executes both a legacy QNX 7.1 probe script (`Before`, exit `1`) and a repaired QNX 8.0 probe script (`After`, exit `0`) inside the live guest while capturing verbatim `uname -a`, `pidin -f abNpJB`, `slog2info -S`, and `ifconfig -a` outputs.
3. **SHA-256 Integrity-Checked Diff Engine (`src/engine/diff_report.mjs`)**: Refuses simulated captures (`E_PROVENANCE_LOCKED`), verifies canonical v2 SHA-256 digests over all guest outputs, and exports auditable Markdown post-mortem reports (`GET /api/export/markdown`).
4. **Local Post-Mortem Viewer (`web/` + `src/server.mjs`)**: Multi-tab dark-terminal dashboard featuring `Diff Report`, `.build Linter`, `Guest Telemetry` (`pidin` process table + `slog2info` severity breakdown + `ifconfig`), and single-source `Codelab`.

| `.build` Static Linter | Captured `pidin` & `slog2info` Telemetry | Interactive Codelab |
|---|---|---|
| ![Linter](./docs/screenshots/v3_linter.png) | ![Telemetry](./docs/screenshots/v3_telemetry.png) | ![Codelab](./docs/screenshots/v3_codelab.png) |

---

## Codelab (Best Codelab / Tutorial)

Follow the complete step-by-step hands-on tutorial with verbatim QNX OS 8.0.0 outputs in [docs/codelab/CODELAB.md](./docs/codelab/CODELAB.md) (also rendered directly inside the `Codelab` tab of `npm run serve`).

## Architecture & Design Docs

- [ARCHITECTURE.md](./ARCHITECTURE.md)
- [DESIGN_SPEC.md](./DESIGN_SPEC.md)
- [CHANGELOG.md](./CHANGELOG.md)
- [scripts/upgrade_with_gemini_media.sh](./scripts/upgrade_with_gemini_media.sh) — optional helper to generate Lyria 3.5 music, Omni 1.2 Flash video, and Gemini 3.8 Flash TTS once `GEMINI_API_KEY` is set.
