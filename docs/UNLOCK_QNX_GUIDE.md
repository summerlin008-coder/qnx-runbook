# 1-Step Manual Unlock Guide — QNX SDP 8.0 Everywhere

## Why Automation Paused Here

Our Phase 1 Hard Feasibility Gate verified two empirical facts directly against official BlackBerry QNX servers:

1. **Authentication & License Wall**:
   - Obtaining a free non-commercial **QNX SDP 8.0 Everywhere** license at `https://www.qnx.com/products/everywhere/` requires logging into a personal **myQNX** account (`https://www.qnx.com/account/login.html?returnaddress=/products/everywhere/`), manually accepting the non-commercial EULA, and deploying the license in the **myQNX License Manager**.
   - Downloading the **QNX Software Center 2.0.4** installer (`https://www.qnx.com/download/download/79441/qnx-setup-2.0.4-202501021438-linux.run`) returns `HTTP 302` to `https://www.qnx.com/account/authenticate.html?id=79441`.
2. **Host Architecture Constraint (Apple Silicon macOS)**:
   - Official QNX SDP 8.0 Quickstart documentation states: *"QNX SDP isn't supported on host systems that use ARM processors. QNX SDP 8.0 doesn't support macOS."*
   - QNX Software Center 2.0.4 provides installers only for **64-bit Linux** (`qnx-setup-2.0.4-202501021438-linux.run`, 99.85 MB) and **Windows** (`qnx-setup-2.0.4-202501021438-win.exe`, 98.05 MB). (QSC 1.7 in the archive is only for legacy QNX SDP 7.x on macOS.)

We never bypass authentication walls or fabricate QNX guest outputs. Follow the single manual unlock step below to resume full automated build, QEMU boot, capture, and demo production.

---

## The 1-Step Manual Unlock Procedure

### Step 1 (Human Action): Activate License & Download the Linux Installer (or Pre-Unpacked QEMU Image)

1. Sign in or register at **`https://www.qnx.com/products/everywhere/`** using your personal `myQNX` account, accept the Free Non-Commercial License terms, and deploy the QNX SDP 8.0 license to your account in **myQNX License Manager**.
2. Visit **`https://www.qnx.com/download/group.html?programid=29178`** (while logged in) and download:
   - **`qnx-setup-2.0.4-202501021438-linux.run`** (Linux x86_64 host installer — recommended for Docker/VM bridge on macOS).
   - *(Optional fast-path if you already ran QNX Software Center on a Linux/Windows machine)*: install package **`com.qnx.qnx800.quickstart.qemu`** (*QNX SDP 8.0 Quick Start Target Image for QEMU*) via QSC, unpack it via `./unpack_qemu_image.sh`, and copy the resulting image directory.

### Step 2: Place the Downloaded Artifact in the Staged Directory

Place the downloaded installer (or unpacked QEMU target folder) at the exact path below inside `qnx-runbook/`:

```text
qnx-runbook/
└── .qnx-artifacts/
    ├── installers/
    │   └── qnx-setup-2.0.4-202501021438-linux.run   <-- Place Linux installer here
    └── qemu-image/                                   <-- OR place unpacked ~/qnx800/images/qemu here
```

*(Note: `.qnx-artifacts/` is listed in `.gitignore` so licensed QNX binaries are never committed to Git.)*

### Step 3: Install Local Host Hypervisor Prerequisites (on macOS Apple Silicon)

If launching QNX QEMU guest locally on macOS Apple Silicon (`arm64`):
- Install QEMU: `brew install qemu`
- Install an `x86_64` Linux container/VM bridge if you are running `qnx-setup-2.0.4-202501021438-linux.run` locally (e.g., OrbStack or Docker Desktop with `linux/amd64` emulation enabled).

### Step 4: Resume Automation

Run:

```bash
npm run preflight
```

Once `preflight` reports `"guestUnlocked": true` (or `"installerStaged": true` with Linux bridge ready), automation can immediately proceed to boot QNX 8.0 in QEMU, capture genuine `Before (Broken)` vs `After (Fixed)` serial/SSH outputs, run `V1 -> V2 -> V3` web viewer visual verification, and record the `< 3 min` narrated Demo MP4.
