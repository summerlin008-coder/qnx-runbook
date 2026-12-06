#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lintBuildfile } from '../engine/buildfile_lint.mjs';
import { compareLiveCaptures } from '../engine/diff_report.mjs';
import { runHostPreflight } from '../host/preflight.mjs';
import { runLiveQemuCapture } from '../host/qemu_capture.mjs';
import { startServer } from '../server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..', '..');

function printHelp() {
  console.log(`qnx-runbook — QNX SDP 8.0 Host Diagnostic CLI & Runbook Diff Engine

Usage:
  qnx-runbook preflight [--json]
  qnx-runbook lint <file.build> [--json]
  qnx-runbook capture [--json]
  qnx-runbook diff <before.live.json> <after.live.json> [--json]
  qnx-runbook serve [--port 4800]
`);
}

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const asJson = args.includes('--json');

  if (!cmd || cmd === '--help' || cmd === '-h') {
    printHelp();
    return;
  }

  if (cmd === 'preflight') {
    const report = runHostPreflight(projectRoot);
    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    console.log(`[${report.provenance}] QNX Runbook Host Preflight`);
    console.log(`Host: ${report.host.platform} (${report.host.arch}) | Apple Silicon Bridge Needed: ${report.host.appleSiliconBridgeRequired}`);
    console.log(`QEMU x86_64: ${report.toolchain.qemuX86.installed ? report.toolchain.qemuX86.version : 'MISSING'}`);
    console.log(`QEMU aarch64: ${report.toolchain.qemuArm64.installed ? report.toolchain.qemuArm64.version : 'MISSING'}`);
    console.log(`Lima qnx-host VM: ${report.toolchain.qnxHostVm?.running ? `Running (QSC CLI ready: ${report.toolchain.qnxHostVm.qscNativeReady})` : report.toolchain.qnxHostVm?.status || 'MISSING'}`);
    console.log(`QNX Gate Status: ${report.gate.status}`);
    if (!report.gate.guestUnlocked) {
      console.log('Next Unlock Steps:');
      report.gate.unlockSteps.forEach((step, idx) => console.log(`  ${idx + 1}. ${step}`));
    }
    return;
  }

  if (cmd === 'lint') {
    const filePath = args[1];
    if (!filePath || filePath.startsWith('-')) {
      console.error('Error: Please provide a .build or snippet file path.');
      process.exit(1);
    }
    const resolved = path.resolve(process.cwd(), filePath);
    const content = fs.readFileSync(resolved, 'utf8');
    const result = lintBuildfile(content, path.basename(resolved));
    if (asJson) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`[${result.provenance}] ${result.sourceName} (${result.lineCount} lines) — Passed: ${result.passed}`);
      console.log(`Counts: ${result.counts.error} error(s), ${result.counts.warning} warning(s), ${result.counts.info} info`);
      for (const f of result.findings) {
        console.log(`  L${f.line} [${f.severity.toUpperCase()}] ${f.ruleId}: ${f.title}`);
        console.log(`    Fix: ${f.remediation}`);
      }
    }
    if (!result.passed) process.exitCode = 2;
    return;
  }

  if (cmd === 'capture') {
    runLiveQemuCapture(projectRoot)
      .then((res) => {
        if (asJson) {
          console.log(JSON.stringify(res.diffReport, null, 2));
        } else {
          console.log(`[${res.diffReport.provenance}] Target: ${res.diffReport.targetUname}`);
          console.log(`Before Exit Code: ${res.diffReport.scriptComparison?.beforeExitCode}`);
          console.log(`After Exit Code:  ${res.diffReport.scriptComparison?.afterExitCode}`);
          console.log(`Remediation Verified: ${res.diffReport.remediationVerified}`);
          console.log('Saved verified session to data/verified-session/');
        }
        process.exit(0);
      })
      .catch((err) => {
        console.error(`Capture failed: ${err.message}`);
        process.exit(1);
      });
    return;
  }

  if (cmd === 'diff') {
    const beforePath = args[1];
    const afterPath = args[2];
    if (!beforePath || !afterPath) {
      console.error('Error: Provide both <before.live.json> and <after.live.json>.');
      process.exit(1);
    }
    const beforeJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), beforePath), 'utf8'));
    const afterJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), afterPath), 'utf8'));
    const diff = compareLiveCaptures(beforeJson, afterJson);
    console.log(JSON.stringify(diff, null, 2));
    return;
  }

  if (cmd === 'serve') {
    const portIdx = args.indexOf('--port');
    const port = portIdx !== -1 && args[portIdx + 1] ? Number(args[portIdx + 1]) : 4800;
    startServer({ projectRoot, port });
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  printHelp();
  process.exit(1);
}

main();
