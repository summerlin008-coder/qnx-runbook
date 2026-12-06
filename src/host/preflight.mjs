import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Check whether a CLI binary exists on PATH and capture its version string. */
function probeBinary(bin, args = ['--version']) {
  try {
    const out = execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 4000 });
    const firstLine = out.trim().split(/\r?\n/)[0] || 'installed';
    return { installed: true, version: firstLine, location: 'host' };
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { installed: false, version: null, location: null };
    }
    const stderr = (err?.stderr || err?.stdout || '').toString().trim().split(/\r?\n/)[0];
    return { installed: Boolean(stderr), version: stderr || null, location: stderr ? 'host' : null };
  }
}

/** Probe the isolated `qnx-host` Lima VM if `limactl` is installed and running. */
function probeLimaQnxHost(limaInstalled) {
  if (!limaInstalled) {
    return { running: false, status: 'not_installed', qemuX86: null, qemuArm64: null, qscNativeReady: false };
  }
  try {
    const listOut = execFileSync('limactl', ['list', '--json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 4000
    });
    const instances = listOut
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    const qnxVm = instances.find((inst) => inst.name === 'qnx-host');
    if (!qnxVm || qnxVm.status !== 'Running') {
      return {
        running: false,
        status: qnxVm ? qnxVm.status : 'not_created',
        qemuX86: null,
        qemuArm64: null,
        qscNativeReady: false
      };
    }

    const probeCmd = [
      'echo "X86=$(qemu-system-x86_64 --version 2>/dev/null | head -n1)"',
      'echo "ARM=$(qemu-system-aarch64 --version 2>/dev/null | head -n1)"',
      '(test -x "$HOME/qnx/qnxsoftwarecenter/qnxsoftwarecenter_clt_x86" || test -x "$HOME/qnx/qnxsoftwarecenter/qnxsoftwarecenter_clt_native") && echo "QSC=READY" || echo "QSC=MISSING"'
    ].join('; ');

    const vmOut = execFileSync('limactl', ['shell', 'qnx-host', 'bash', '-lc', probeCmd], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 6000
    });

    const x86Line = vmOut.match(/^X86=(.+)$/m)?.[1]?.trim() || '';
    const armLine = vmOut.match(/^ARM=(.+)$/m)?.[1]?.trim() || '';
    const qscReady = /^QSC=READY$/m.test(vmOut);

    return {
      running: true,
      status: 'Running',
      qemuX86: x86Line ? { installed: true, version: `${x86Line} (qnx-host VM)`, location: 'qnx-host' } : null,
      qemuArm64: armLine ? { installed: true, version: `${armLine} (qnx-host VM)`, location: 'qnx-host' } : null,
      qscNativeReady: qscReady
    };
  } catch {
    return { running: false, status: 'probe_error', qemuX86: null, qemuArm64: null, qscNativeReady: false };
  }
}

/** List non-hidden files inside a directory if it exists. */
function listDirFiles(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  return fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.'))
    .map((entry) => ({
      name: entry.name,
      isDirectory: entry.isDirectory(),
      path: path.join(dirPath, entry.name)
    }));
}

/**
 * Probe local host readiness, QNX SDP 8.0 license/installer staging, and QEMU capability.
 * Never fabricates QNX guest availability.
 */
export function runHostPreflight(projectRoot = process.cwd()) {
  const homeDir = os.homedir();
  const platform = os.platform();
  const arch = os.arch();

  const hostQemuX86 = probeBinary('qemu-system-x86_64');
  const hostQemuArm64 = probeBinary('qemu-system-aarch64');
  const docker = probeBinary('docker');
  const lima = probeBinary('limactl');
  const brew = platform === 'darwin' ? probeBinary('brew') : { installed: false, version: null, location: null };
  const qnxHostVm = probeLimaQnxHost(lima.installed);

  const qemuX86 = hostQemuX86.installed ? hostQemuX86 : qnxHostVm.qemuX86 || hostQemuX86;
  const qemuArm64 = hostQemuArm64.installed ? hostQemuArm64 : qnxHostVm.qemuArm64 || hostQemuArm64;

  const artifactsDir = path.join(projectRoot, '.qnx-artifacts');
  const installersDir = path.join(artifactsDir, 'installers');
  const qemuStageDir = path.join(artifactsDir, 'qemu-image');
  const stagedQnxRoot = path.join(artifactsDir, 'qnx800');
  const defaultQnxRoot = path.join(homeDir, 'qnx800');
  const capturesDir = path.join(projectRoot, 'captures');

  const qnxHostEnv = process.env.QNX_HOST || null;
  const qnxTargetEnv = process.env.QNX_TARGET || null;
  const qnxRootPresent = fs.existsSync(defaultQnxRoot) || fs.existsSync(stagedQnxRoot);
  const qnxQuickstartPresent =
    fs.existsSync(path.join(defaultQnxRoot, 'images', 'qemu')) ||
    fs.existsSync(path.join(stagedQnxRoot, 'images', 'qemu'));

  const stagedInstallers = listDirFiles(installersDir).filter((f) => /\.(run|pkg|exe|tar\.gz)$/i.test(f.name));
  const stagedImages = listDirFiles(qemuStageDir).filter((f) => /\.(qcow2|img|raw|ifs|sh)$/i.test(f.name) || f.isDirectory);
  const liveCaptures = listDirFiles(capturesDir).filter((f) => f.name.endsWith('.live.json'));

  const qemuAvailable = qemuX86.installed || qemuArm64.installed;
  const qnxImageAvailable = qnxQuickstartPresent || stagedImages.length > 0 || Boolean(qnxTargetEnv && fs.existsSync(qnxTargetEnv));
  const guestUnlocked = qemuAvailable && qnxImageAvailable;
  const bridgeReady = qemuAvailable && qnxHostVm.qscNativeReady && stagedInstallers.length > 0;

  let status = 'LOCKED_AWAITING_MYQNX_AUTH';
  let reason =
    'QNX SDP 8.0 Everywhere requires myQNX account authentication + EULA acceptance, and local QEMU/target image is not yet staged.';
  if (guestUnlocked) {
    status = 'UNLOCKED_READY_FOR_QEMU';
    reason = 'QEMU binary and QNX target artifacts detected locally.';
  } else if (bridgeReady) {
    status = 'BRIDGE_READY_AWAITING_QSC_PULL';
    reason = 'Lima qnx-host VM, QEMU 8.2.2, and QSC 2.0.4 CLI are ready; run .qnx-artifacts/pull_qnx800.sh to pull QNX SDP 8.0.';
  }

  return {
    provenance: 'HOST_PREFLIGHT_VERIFIED',
    checkedAt: new Date().toISOString(),
    projectRoot,
    host: {
      platform,
      arch,
      release: os.release(),
      appleSiliconBridgeRequired: platform === 'darwin' && arch === 'arm64'
    },
    toolchain: {
      qemuX86,
      qemuArm64,
      docker,
      lima,
      qnxHostVm: {
        running: qnxHostVm.running,
        status: qnxHostVm.status,
        qscNativeReady: qnxHostVm.qscNativeReady
      },
      brew
    },
    qnx: {
      qnxRootPresent,
      defaultQnxRoot,
      stagedQnxRoot,
      qnxHostEnv,
      qnxTargetEnv,
      qnxQuickstartPresent,
      stagedInstallers: stagedInstallers.map((f) => f.name),
      stagedImages: stagedImages.map((f) => f.name),
      liveCaptures: liveCaptures.map((f) => f.name)
    },
    gate: {
      guestUnlocked,
      bridgeReady,
      status,
      reason,
      unlockSteps: bridgeReady
        ? [
            `Run bash "${path.join(artifactsDir, 'pull_qnx800.sh')}" in your terminal and enter your myQNX credentials to pull QNX SDP 8.0 + Quick Start QEMU image.`,
            'Re-run `npm run preflight` to confirm UNLOCKED_READY_FOR_QEMU and resume automated QEMU boot + capture.'
          ]
        : [
            'Sign in at https://www.qnx.com/products/everywhere/ and accept the Free Non-Commercial License in myQNX License Manager.',
            'Download qnx-setup-2.0.4-202501021438-linux.run from https://www.qnx.com/download/group.html?programid=29178 (or extract com.qnx.qnx800.quickstart.qemu).',
            `Stage installer at ${path.join(installersDir, 'qnx-setup-2.0.4-202501021438-linux.run')} or unpacked image under ${qemuStageDir}.`,
            'Ensure Lima `qnx-host` VM with QEMU and native QSC CLI is running, then re-run `npm run preflight`.'
          ]
    }
  };
}
