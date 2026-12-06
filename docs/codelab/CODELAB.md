# Codelab: Diagnosing & Repairing QNX SDP 8.0 QEMU Boot and Networking Misconfigurations with QNX Runbook

- **Hackathon Tracks**: Devpost QNX Global Hackathon — **Best Codelab / Tutorial** + **Best of Developer Tooling & Host Tools**
- **Target OS**: QNX Software Development Platform (SDP) 8.0 (`QNX qnx-runbook 8.0.0 2026/10/30-09:10:05EDT x86pc x86_64`)
- **Estimated Time**: 20 minutes
- **Verification Provenance**: Every QNX guest output in Steps 3–5 below is verbatim from a live `qemu-system-x86_64` serial capture (`LIVE_QNX_QEMU_CAPTURE`, SHA-256 consistency-checked in `data/verified-session/`). In Step 4, both the legacy QNX 7.1 probe script (`Before`, exit `1`) and the repaired QNX 8.0 probe script (`After`, exit `0`) are executed against the live QNX 8.0.0 target to verify script/probe migration alongside host `.build` lint remediation.

---

## What You Will Learn

1. Verify host readiness and run QNX SDP 8.0 Linux host tools (`qnxsoftwarecenter_clt`, `mkqnximage`) both natively on x86_64 Linux and from Apple Silicon macOS using an isolated Lima `vz` + `amd64` binfmt bridge.
2. Catch breaking QNX 7.1 to QNX 8.0 migration errors (`io-pkt` to `io-sock`, SDP 8.0.2+ `/system/xbin` to `/system/bin`, `slogger2` ordering, serial driver setup) before booting QEMU.
3. Build and boot a compact (~150 MB) QNX OS 8.0 QEMU target using `mkqnximage --type=qemu --arch=x86_64 --build`.
4. Trigger a controlled legacy configuration failure on the live QNX 8.0 guest, capture verbatim `uname -a`, `pidin -f abNpJB`, `slog2info -S`, and `ifconfig -a` telemetry, apply the remediation, re-run, and export a cryptographic before/after post-mortem report.

---

## Step 1: Host Preflight & QNX SDP 8.0 Environment

Clone the repository and run the host preflight check:

```bash
npm run preflight
```

Expected verified output once QNX SDP 8.0 and QEMU are ready:

```text
[HOST_PREFLIGHT_VERIFIED] QNX Runbook Host Preflight
Host: darwin (arm64) | Apple Silicon Bridge Needed: true
QEMU x86_64: QEMU emulator version 8.2.2 (Debian 1:8.2.2+ds-0ubuntu1.20) (qnx-host VM)
QEMU aarch64: QEMU emulator version 8.2.2 (Debian 1:8.2.2+ds-0ubuntu1.20) (qnx-host VM)
Lima qnx-host VM: Running (QSC CLI ready: true)
QNX Gate Status: UNLOCKED_READY_FOR_QEMU
```

> **Apple Silicon macOS Note**: Official QNX SDP 8.0 host tools target x86_64 Linux/Windows. On Apple Silicon Macs, `qnx-runbook` runs `qemu-system-x86_64` inside a lightweight Ubuntu 24.04 Lima VM (`qnx-host`) and runs `mkqnximage` inside an `amd64` container backed by `tonistiigi/binfmt`. Never commit `.qnx-artifacts/` or QNX binaries to Git.

---

## Step 2: Static Pre-Boot Diagnostics on `.build` Recipes

Before building or booting a QEMU image, test a broken QNX 7.1-era buildfile against QNX 8.0 migration rules:

```bash
npm run lint:broken
```

`qnx-runbook lint` detects:
- `QNX8-NET-001` (Error): Legacy `io-pkt-v6-hc` and `/dev/io-net/en0` instead of QNX 8.0 `io-sock` and `/dev/socket`.
- `QNX8-PATH-001` (Warning): Legacy `/system/xbin` paths replaced by `/system/bin` (or `__BIN_PATH__` macro) in SDP 8.0.2+.
- `QNX8-LOG-001` (Warning): Missing early `slogger2` initialization before drivers start.
- `QNX8-SER-001` (Warning): Missing `devc-ser8250` / `devc-serpl011` serial console driver for headless capture.
- `QNX8-DIAG-001` (Info): Missing `pidin` or `slog2info` in target manifest.

Validate the repaired recipe:

```bash
npm run lint:fixed
```

Result: `Counts: 0 error(s), 0 warning(s), 0 info` (`Passed: true`).

---

## Step 3: Build a Compact QNX OS 8.0 QEMU Target

Using official QNX SDP 8.0 `mkqnximage`, generate a reproducible x86_64 target (~150 MB `disk-qemu`, ~11 MB `ifs.bin`) without needing a 47 GB desktop disk image:

```bash
source /qnx-artifacts/qnx800/qnxsdp-env.sh
mkqnximage --type=qemu --arch=x86_64 --hostname=qnx-runbook --build
```

Key generated boot components inspected in `output/build/startup.sh`:
- `slogger2 -U 21:21` followed by `waitfor /dev/slog`
- `devc-ser8250 -e` + `on -d -t /dev/ser1 ksh -l`
- `io-sock -m phy -m pci -m usb -d vtnet_pci`

---

## Step 4: Execute the Live Before / Fix / After Drill on QNX 8.0 QEMU

Run the automated serial runbook capture pipeline:

```bash
npm run capture
```

### 4A. Before (Misconfigured QNX 7.1 Script — Exit Code `1`)

Running legacy `/system/xbin`, `io-pkt-v6-hc`, and `ifconfig en0` on the live `QNX qnx-runbook 8.0.0` guest produces verbatim failure telemetry:

```text
Checking legacy /system/xbin...
ls: /system/xbin: No such file or directory
Attempting legacy io-pkt-v6-hc...
/tmp/qnx-runbook-probe.sh[6]: io-pkt-v6-hc: cannot execute - No such file or directory
Checking legacy en0 interface...
/tmp/qnx-runbook-probe.sh[9]: ifconfig: cannot execute - No such file or directory
```

### 4B. After (Repaired QNX 8.0 Script — Exit Code `0`)

Applying the `io-sock` and `/system/bin` fixes from Step 2 and re-running inside the live QNX 8.0 guest yields:

```text
Verifying QNX 8.0 /system/bin toolchain...
/dev/slog  /dev/socket  /system/bin
Verifying io-sock process & vtnet0 interface...
   16387 slogger2          
   49157 devc-ser8250      
  163853 io-sock           
vtnet0: flags=8843<UP,BROADCAST,RUNNING,SIMPLEX,MULTICAST> metric 0 mtu 1500
	options=880028<VLAN_MTU,JUMBO_MTU,LINKSTATE,HWSTATS>
	ether 52:54:00:12:34:56
	inet6 fe80::5054:ff:fe12:3456%vtnet0 prefixlen 64 scopeid 0x5
	inet6 fec0::ffee:42dd:a296:eaf1 prefixlen 64 autoconf
	media: Ethernet autoselect (10Gbase-T <full-duplex>)
	status: active
	nd6 options=1<PERFORMNUD>
```

CLI summary output:

```text
[LIVE_QNX_RUNBOOK_DIFF] Target: QNX qnx-runbook 8.0.0 2026/10/30-09:10:05EDT x86pc x86_64
Before Exit Code: 1
After Exit Code:  0
Remediation Verified: true
Saved verified session to data/verified-session/
```

---

## Step 5: Inspect Telemetry & Export the Post-Mortem Report

Launch the local Runbook Post-Mortem Viewer:

```bash
npm run serve
```

Open `http://127.0.0.1:4800/` to inspect:
1. **Diff Report**: Side-by-side Before/After guest stdout/stderr and one-click `Export Markdown`.
2. **Guest Telemetry**: Searchable `pidin -f abNpJB` process table (`17` live QNX processes), severity-filtered `slog2info -S` logs (`io_sock.163853`, `dhcpcd`, `io_usb_otg`), and `ifconfig -a` interface cards.
3. **Truth & License Verification**: Confirm zero synthetic outputs and zero leaked SDK binaries before committing:

```bash
npm test && npm run verify:truth
```
