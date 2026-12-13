# Codelab: Diagnosing & Repairing QNX SDP 8.0 QEMU Boot and Networking Misconfigurations with QNX Runbook

- **Hackathon Tracks**: Devpost QNX Global Hackathon — **Best Codelab / Tutorial** + **Best of Developer Tooling & Host Tools**
- **Target OS**: QNX Software Development Platform (SDP) 8.0 (`QNX qnx-runbook 8.0.0 2026/10/30-09:10:05EDT x86pc x86_64`)
- **Estimated time** is 20 minutes with a prepared image. Installing the SDK and preparing the VM take additional time.
- **Source of the transcripts** is a QNX 8.0.0 guest under QEMU. Both probes run during the same boot. Static checks on the two example buildfiles run separately on the host.

For a review using only Node.js 20 or newer and npm, run `npm test` and `npm run serve` from the repository root. Follow Steps 2 and 5 with the recorded session in `data/verified-session/`. To generate a fresh recording, complete all steps.

---

## What You Will Learn

1. Check host readiness and prepare a QNX SDP 8.0 image in a Linux x86_64 build environment for the Lima runner.
2. Catch breaking QNX 7.1 to QNX 8.0 migration errors (`io-pkt` to `io-sock`, SDP 8.0.2+ `/system/xbin` to `/system/bin`, `slogger2` ordering, serial driver setup) before booting QEMU.
3. Build and boot a compact (~150 MB) QNX OS 8.0 QEMU target using `mkqnximage --type=qemu --arch=x86_64 --build`.
4. Trigger a controlled legacy configuration failure on the live QNX 8.0 guest, capture verbatim `uname -a`, `pidin -f abNpJB`, `slog2info -S`, and `ifconfig -a` telemetry, apply the remediation, re-run, and export a cryptographic before/after post-mortem report.

---

## Step 1: Host Preflight & QNX SDP 8.0 Environment

From the repository root, check which tools are available. If no image has been staged yet, the gate may report a locked state. Repeat this check after Step 3.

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

### Prepare the shared image directory

The runner invokes `limactl shell qnx-host`. The Ubuntu 24.04 VM needs `qemu-system-x86_64` and access to the host checkout’s `.qnx-artifacts` directory at `/qnx-artifacts` through a shared mount or a symlink to that mount. The Linux x86_64 build environment needs the same directory at the same path. The tested Apple Silicon setup used an amd64 container inside the VM for the SDK tools.

With a licensed QNX SDP 8.0 installation at `/qnx-artifacts/qnx800`, run the following commands from a Bash shell in that Linux build environment.

```bash
source /qnx-artifacts/qnx800/qnxsdp-env.sh
mkdir -p /qnx-artifacts/qemu-image/x86_64-runbook
cd /qnx-artifacts/qemu-image/x86_64-runbook
mkqnximage --type=qemu --arch=x86_64 --hostname=qnx-runbook --build
```

Key generated boot components inspected in `output/build/startup.sh`:
- `slogger2 -U 21:21` followed by `waitfor /dev/slog`
- `devc-ser8250 -e` + `on -d -t /dev/ser1 ksh -l`
- `io-sock -m phy -m pci -m usb -d vtnet_pci`

### Verify both sides of the mount

Back in the repository root on the host, check that all three files are nonempty on both sides. Keep the VMDK descriptor beside its backing disk. Keep SDK and image files outside Git.

```bash
npm run preflight
(
  set -e
  for file in ifs.bin disk-qemu.vmdk disk-qemu; do
    test -s ".qnx-artifacts/qemu-image/x86_64-runbook/output/$file"
    limactl shell qnx-host test -s "/qnx-artifacts/qemu-image/x86_64-runbook/output/$file"
    echo "Checked $file on host and VM"
  done
)
```

Continue when you see three confirmations. If a check fails, verify the selected image directory, the shared mount and the VM name before proceeding.

---

## Step 4: Execute the Live Before / Fix / After Drill on QNX 8.0 QEMU

From the host repository root, boot the prepared image and run both probes. This command replaces the three JSON files in `data/verified-session/`. Save a copy first if you want to retain your current recording.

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

The second probe in the same guest uses `/system/bin`, checks for the `io-sock` and `slogger2` processes, and tests the `vtnet0` link. The following output comes from the recorded session. Process IDs and addresses can vary.

```text
Verifying QNX 8.0 /system/bin toolchain...
/dev/slog  /dev/socket  /system/bin
Verifying io-sock, slogger2, and vtnet0 active link...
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

If the viewer is already running, reload it to read the latest saved session. Otherwise start the local viewer from the repository root.

```bash
npm run serve
```

Open `http://127.0.0.1:4800/`. The badge says **Recorded QNX 8.0.0 session** when reading saved files. Only a successful **Re-Run QEMU Capture** in this page changes it to **Captured this session**. The capture timestamp identifies when the second probe finished. **Refresh Host** checks local tools without changing the source of the guest data.

1. **Diff Report**: Side-by-side Before/After guest stdout/stderr and one-click `Export Markdown`.
2. **Guest Telemetry**: Searchable `pidin -f abNpJB` process table (`17` process names in the recording), severity-filtered `slog2info -S` logs (`io_sock.163853`, `dhcpcd`, `io_usb_otg`), and `ifconfig -a` interface cards.
3. **Truth & License Verification**: Confirm zero synthetic outputs and zero leaked SDK binaries before committing:

```bash
npm test && npm run verify:truth
```
