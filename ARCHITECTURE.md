# QNX Runbook — System Architecture

## 1. Problem Statement

When developers adopt **QNX SDP 8.0** using QEMU (either via `com.qnx.qnx800.quickstart.qemu` or `mkqnximage --type=qemu`), the most time-consuming failures occur across the host-to-guest boundary:
- Migrating legacy QNX 7.1 `io-pkt` networking configurations onto QNX 8.0's **`io-sock`** stack.
- Using legacy `/system/xbin` paths in `mkqnximage` snippets after QNX SDP 8.0.2 moved binaries to `/system/bin`.
- Missing `slogger2` startup ordering or serial console drivers (`devc-ser8250` / `devc-serpl011`), leaving headless QEMU sessions silent or impossible to inspect via `slog2info`.
- Developing from **macOS / Apple Silicon**, where QNX SDP 8.0 native host tools do not run directly and must bridge through an x86_64 Linux container/VM (`qnx-setup-2.0.4-202501021438-linux.run`).

**QNX Runbook** turns those opaque boot/config failures into a deterministic, auditable workflow:
1. **Static Host Preflight & `.build` Lint** before spending boot cycles.
2. **Controlled Guest Probe** over QEMU serial/SSH capturing `uname -a`, `pidin ar`, `slog2info -S`, and `ifconfig`.
3. **Fix & Re-Run Diff Report** showing exact process, log severity, and network state changes before vs. after remediation.

## 2. Pipeline Diagram

```text
+-----------------------------------------------------------------------+
| Host Workspace (macOS / Linux)                                        |
|                                                                       |
|  1. qnx-runbook preflight                                             |
|     - Checks OS/arch, qemu-system-{x86_64,aarch64}, Docker x86_64,     |
|       ~/qnx800, .qnx-artifacts/installers/, .qnx-artifacts/qemu-image |
|                                                                       |
|  2. qnx-runbook lint <file.build>                                     |
|     - Parses QNX .build / mkqnximage snippets                         |
|     - Flags io-pkt, /system/xbin, missing slogger2, missing devc-ser* |
+-----------------------------------+-----------------------------------+
                                    |
                                    v (Unlocked after myQNX EULA + QEMU)
+-----------------------------------------------------------------------+
| QNX 8.0 QEMU Guest Runner (Serial PTY + SSH Port Forward)             |
|                                                                       |
|  3. Scenario A (Broken Config) ---> Capture bundle (before.live.json) |
|  4. Apply Suggested Fix        ---> Capture bundle (after.live.json)  |
|     Captured commands: uname -a, pidin -f abNpJB, slog2info -S,       |
|                        ifconfig -a                                    |
+-----------------------------------+-----------------------------------+
                                    |
                                    v (Strict Provenance Check)
+-----------------------------------------------------------------------+
| Provenance Gate + Diff Viewer (src/engine/diff_report.mjs + web/)     |
|                                                                       |
|  - Verifies SHA-256 & LIVE_QNX_QEMU_CAPTURE markers (never forged)    |
|  - Renders boot/service diff, slog2 error deltas, and Codelab export  |
+-----------------------------------------------------------------------+
```

## 3. Apple Silicon macOS Bridge Strategy

Per QNX SDP 8.0 official documentation (`install_host.html`, updated November 05, 2026):
> *"QNX SDP isn't supported on host systems that use ARM processors. QNX SDP 8.0 doesn't support macOS."*

Accordingly, QNX Software Center 2.0.4 distributes `qnx-setup-2.0.4-202501021438-linux.run` (x86_64 Linux) and `qnx-setup-2.0.4-202501021438-win.exe` (x86_64 Windows). On Apple Silicon macOS:
- **Path A (Containerized Linux x86_64 Bridge)**: Run `qnx-setup-2.0.4-202501021438-linux.run` and `qnxsoftwarecenter_clt` / `mkqnximage` inside an `x86_64` Ubuntu 22.04/24.04 container (OrbStack or Docker Desktop with Rosetta/QEMU user emulation) or x86_64 Linux VM, then mount/export the resulting QEMU image (`aarch64le` or `x86_64`) back to `.qnx-artifacts/qemu-image/`.
- **Path B (Native Mac QEMU Execution)**: Install QEMU via Homebrew (`brew install qemu`) and boot the exported `aarch64le` (or `x86_64`) QNX image directly with serial socket capture attached to `qnx-runbook`.

## 4. License & Repository Boundary

- No QNX SDP installers, binaries, or disk images may ever be committed to git (enforced by `.gitignore` and `scripts/verify_truth.mjs`).
- `diff_report.mjs` enforces `provenance.mode === 'LIVE_QNX_QEMU_CAPTURE'` and requires a real `QNX` `unameOutput` plus raw command transcripts before unlocking live report mode.
