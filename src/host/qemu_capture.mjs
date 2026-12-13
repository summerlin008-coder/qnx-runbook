import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { lintBuildfile } from '../engine/buildfile_lint.mjs';
import { compareLiveCaptures, computeCaptureDigestV2, sha256Text } from '../engine/diff_report.mjs';

const BROKEN_PROBE_SCRIPT = [
  'PATH=/proc/boot:/system/xbin',
  'echo "Checking legacy /system/xbin..."',
  'ls /system/xbin 2>&1',
  'rc1=$?',
  'echo "Attempting legacy io-pkt-v6-hc..."',
  'io-pkt-v6-hc -d e1000 2>&1',
  'rc2=$?',
  'echo "Checking legacy en0 interface..."',
  'ifconfig en0 2>&1',
  'rc3=$?',
  'test $rc1 -eq 0 -a $rc2 -eq 0 -a $rc3 -eq 0'
].join('\n');

const FIXED_PROBE_SCRIPT = [
  'set -e',
  'PATH=/proc/boot:/system/bin:/bin:/usr/bin',
  'echo "Verifying QNX 8.0 /system/bin toolchain..."',
  'test -d /system/bin && test -e /dev/slog && test -e /dev/socket',
  'ls -d /system/bin /dev/slog /dev/socket 2>&1',
  'echo "Verifying io-sock, slogger2, and vtnet0 active link..."',
  'pidin -F "%a %N" | grep -E "slogger2|io-sock|devc-ser8250" 2>&1',
  'pidin -F "%a %N" | grep -q "io-sock"',
  'pidin -F "%a %N" | grep -q "slogger2"',
  'ifconfig vtnet0 2>&1',
  'ifconfig vtnet0 | grep -q "status: active"'
].join('\n');

/** Strip CR noise from serial terminal captures. */
function normalizeSerial(text) {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '').trim();
}

/**
 * Drive a live QNX OS 8.0 QEMU guest inside `qnx-host` over serial stdio,
 * run Before (broken QNX 7.1 script) -> Lint -> After (fixed QNX 8.0 script),
 * and write SHA-256 consistency-verified captures + diff report.
 */
export async function runLiveQemuCapture(projectRoot = process.cwd(), { timeoutMs = 120000 } = {}) {
  const vmImageDir = '/qnx-artifacts/qemu-image/x86_64-runbook';
  const hostImageDir = path.join(projectRoot, '.qnx-artifacts', 'qemu-image', 'x86_64-runbook');
  if (!fs.existsSync(path.join(hostImageDir, 'output', 'ifs.bin'))) {
    throw new Error(`QNX QEMU image not found at ${hostImageDir}/output/ifs.bin`);
  }

  const runId = `${Date.now()}_${process.pid}`;
  const pidFile = `/tmp/qnx-runbook-${runId}.pid`;

  const qemuCmd = [
    `cd ${vmImageDir}`,
    `exec qemu-system-x86_64 -smp 2 -cpu Haswell -m 1G -snapshot -pidfile ${pidFile} -drive file=output/disk-qemu.vmdk,if=ide,id=drv0 -netdev user,id=net0 -device virtio-net-pci,netdev=net0 -object rng-random,filename=/dev/urandom,id=rng0 -device virtio-rng-pci,rng=rng0 -kernel output/ifs.bin -display none -monitor none -serial stdio`
  ].join(' && ');

  const child = spawn('limactl', ['shell', 'qnx-host', 'bash', '-lc', qemuCmd], {
    stdio: ['pipe', 'pipe', 'pipe']
  });

  let streamBuffer = '';
  let bootLog = '';
  let cmdCounter = 0;

  child.stdout.on('data', (chunk) => {
    const str = chunk.toString('utf8');
    streamBuffer += str;
    if (bootLog.length < 32768) bootLog += str;
  });
  child.stderr.on('data', (chunk) => {
    streamBuffer += chunk.toString('utf8');
  });

  function waitForPattern(regex, waitMs = 60000) {
    const start = Date.now();
    return new Promise((resolve, reject) => {
      const timer = setInterval(() => {
        if (regex.test(streamBuffer)) {
          clearInterval(timer);
          resolve(streamBuffer);
          return;
        }
        if (Date.now() - start > waitMs) {
          clearInterval(timer);
          reject(new Error(`Timed out waiting for QNX serial pattern ${regex}. Buffer tail:\n${streamBuffer.slice(-800)}`));
        }
      }, 150);
    });
  }

  async function execQnxCommand(commandText, waitMs = 20000) {
    cmdCounter += 1;
    const tag = `QRB_${cmdCounter}_${Date.now()}`;
    const beginMarker = `__BEGIN_${tag}__`;
    const endMarker = `__END_${tag}__`;

    streamBuffer = '';
    const wrapped = [
      `echo "${beginMarker}"`,
      commandText,
      `echo "${endMarker}:$?"`
    ].join('\n');

    child.stdin.write(`${wrapped}\n`);
    await waitForPattern(new RegExp(`(?:^|\\n)${endMarker}:\\d+`), waitMs);

    const lines = normalizeSerial(streamBuffer).split('\n');
    const beginIdx = lines.findIndex((l) => l.trim() === beginMarker);
    const endIdx = lines.findIndex((l, idx) => idx > beginIdx && new RegExp(`^${endMarker}:\\d+$`).test(l.trim()));
    if (beginIdx === -1 || endIdx === -1) {
      throw new Error(`Failed to frame QNX serial output for ${tag}`);
    }
    const exitCode = Number(lines[endIdx].trim().split(':')[1]);
    const sentFirstLine = commandText.split('\n')[0].trim();
    const cleaned = lines.slice(beginIdx + 1, endIdx).filter((line) => {
      const t = line.trim();
      if (t.startsWith(`# echo "${endMarker}`) || t.startsWith(`echo "${endMarker}`)) return false;
      if (t === `# ${sentFirstLine}` || t === sentFirstLine) return false;
      return true;
    });
    const output = cleaned.join('\n').trim();
    return { exitCode, output };
  }

  try {
    await waitForPattern(/Startup complete|QNX qnx-runbook/, timeoutMs);
    await new Promise((r) => setTimeout(r, 1200));
    const unameRes = await execQnxCommand('uname -a');
    if (!/\bQNX\b/.test(unameRes.output)) {
      throw new Error(`Unexpected uname output: ${unameRes.output}`);
    }

    async function captureBundle(phaseLabel, scriptSource) {
      const writeTag = `EOF_${Date.now()}`;
      streamBuffer = '';
      child.stdin.write(`cat << '${writeTag}' > /tmp/qnx-runbook-probe.sh\n${scriptSource}\n${writeTag}\n`);
      await new Promise((r) => setTimeout(r, 400));

      const scriptRun = await execQnxCommand('ksh /tmp/qnx-runbook-probe.sh', 25000);
      const pidinRes = await execQnxCommand('pidin -f abNpJB', 25000);
      const slogRes = await execQnxCommand('slog2info -S | tail -n 60', 25000);
      const ifconfigRes = await execQnxCommand('ifconfig -a', 20000);

      const unameOutput = unameRes.output.trim();
      const bundle = {
        phase: phaseLabel,
        capturedAt: new Date().toISOString(),
        provenance: {
          mode: 'LIVE_QNX_QEMU_CAPTURE',
          hashVersion: 2,
          transport: 'qemu-system-x86_64 serial stdio (/dev/ser1)',
          unameOutput,
          scriptSha256: sha256Text(scriptSource)
        },
        scriptRun: {
          exitCode: scriptRun.exitCode,
          output: scriptRun.output
        },
        commands: {
          uname: unameOutput,
          pidin: pidinRes.output,
          slog2info: slogRes.output,
          ifconfig: ifconfigRes.output
        }
      };
      bundle.provenance.sha256 = computeCaptureDigestV2(bundle);
      return bundle;
    }

    const brokenLint = lintBuildfile(
      fs.readFileSync(path.join(projectRoot, 'examples', 'broken-qnx8-net.build'), 'utf8'),
      'broken-qnx8-net.build'
    );
    const fixedLint = lintBuildfile(
      fs.readFileSync(path.join(projectRoot, 'examples', 'fixed-qnx8-net.build'), 'utf8'),
      'fixed-qnx8-net.build'
    );

    const beforeBundle = await captureBundle('before_broken', BROKEN_PROBE_SCRIPT);
    const afterBundle = await captureBundle('after_fixed', FIXED_PROBE_SCRIPT);
    const diffReport = {
      ...compareLiveCaptures(beforeBundle, afterBundle),
      hostLint: { broken: brokenLint, fixed: fixedLint }
    };

    const capturesDir = path.join(projectRoot, 'captures');
    const verifiedDir = path.join(projectRoot, 'data', 'verified-session');
    fs.mkdirSync(capturesDir, { recursive: true });
    fs.mkdirSync(verifiedDir, { recursive: true });

    fs.writeFileSync(path.join(capturesDir, 'before.live.json'), JSON.stringify(beforeBundle, null, 2));
    fs.writeFileSync(path.join(capturesDir, 'after.live.json'), JSON.stringify(afterBundle, null, 2));

    fs.writeFileSync(path.join(verifiedDir, 'before.verified.json'), JSON.stringify(beforeBundle, null, 2));
    fs.writeFileSync(path.join(verifiedDir, 'after.verified.json'), JSON.stringify(afterBundle, null, 2));
    fs.writeFileSync(
      path.join(verifiedDir, 'diff.verified.json'),
      JSON.stringify(diffReport, null, 2)
    );

    return {
      bootBanner: normalizeSerial(bootLog).split('\n').slice(-10).join('\n'),
      beforeBundle,
      afterBundle,
      diffReport
    };
  } finally {
    try {
      execFileSync(
        'limactl',
        ['shell', 'qnx-host', 'bash', '-lc', `if [ -f ${pidFile} ]; then kill "$(cat ${pidFile})" 2>/dev/null || true; rm -f ${pidFile}; fi`],
        { stdio: 'ignore', timeout: 4000 }
      );
    } catch {}
    try {
      child.stdin.destroy();
      child.stdout.destroy();
      child.stderr.destroy();
      child.kill('SIGKILL');
    } catch {}
  }
}
