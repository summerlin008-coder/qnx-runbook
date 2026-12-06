import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { lintBuildfile } from '../src/engine/buildfile_lint.mjs';
import { assertLiveQnxProvenance, compareLiveCaptures, computeCaptureDigestV2, sha256Text } from '../src/engine/diff_report.mjs';
import { runHostPreflight } from '../src/host/preflight.mjs';
import { createRequestHandler } from '../src/server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

test('runHostPreflight returns verified host metadata without fabricating guest unlock', () => {
  const report = runHostPreflight(projectRoot);
  assert.equal(report.provenance, 'HOST_PREFLIGHT_VERIFIED');
  assert.equal(report.host.platform, process.platform);
  assert.equal(report.host.arch, process.arch);
  assert.ok(Array.isArray(report.gate.unlockSteps));
  if (!report.gate.guestUnlocked) {
    assert.ok(report.gate.unlockSteps.length >= 2);
  }
});

test('lintBuildfile catches broken QNX 7.1 -> 8.0 patterns and passes fixed recipe', () => {
  const broken = fs.readFileSync(path.join(projectRoot, 'examples', 'broken-qnx8-net.build'), 'utf8');
  const fixed = fs.readFileSync(path.join(projectRoot, 'examples', 'fixed-qnx8-net.build'), 'utf8');

  const brokenRes = lintBuildfile(broken, 'broken-qnx8-net.build');
  assert.equal(brokenRes.passed, false);
  const brokenIds = new Set(brokenRes.findings.map((f) => f.ruleId));
  assert.ok(brokenIds.has('QNX8-NET-001'));
  assert.ok(brokenIds.has('QNX8-PATH-001'));
  assert.ok(brokenIds.has('QNX8-LOG-001'));
  assert.ok(brokenIds.has('QNX8-SER-001'));

  const fixedRes = lintBuildfile(fixed, 'fixed-qnx8-net.build');
  assert.equal(fixedRes.passed, true);
  assert.equal(fixedRes.findings.length, 0);
});

test('lintBuildfile redacts hardcoded secrets before persisting excerpts and detects slogger2 ordering', () => {
  const secretValue = 'SuperSecretToken999';
  const snippet = `[+script] .script = {\n  io-sock -m pci\n  slogger2 -U 21:21\n  password=${secretValue}\n}`;
  const res = lintBuildfile(snippet, 'secret.build');
  const serialized = JSON.stringify(res);
  assert.equal(serialized.includes(secretValue), false);
  assert.ok(res.findings.some((f) => f.ruleId === 'QNX8-SEC-001'));
  assert.ok(res.findings.some((f) => f.ruleId === 'QNX8-LOG-002'));
});

test('assertLiveQnxProvenance strictly rejects simulated, unsigned, or incomplete captures', () => {
  assert.throws(
    () =>
      assertLiveQnxProvenance({
        provenance: { mode: 'DETERMINISTIC_SIMULATION', unameOutput: 'QNX qnxpi 8.0.0', sha256: 'a'.repeat(64) },
        commands: { pidin: '1 procnto', slog2info: 'INFO ok' }
      }),
    /E_PROVENANCE_LOCKED/
  );

  assert.throws(
    () =>
      assertLiveQnxProvenance({
        provenance: { mode: 'LIVE_QNX_QEMU_CAPTURE', unameOutput: 'QNX qnxpi 8.0.0' },
        commands: { pidin: '1 procnto', slog2info: 'INFO ok' }
      }),
    /E_PROVENANCE_LOCKED/
  );
});

test('compareLiveCaptures validates v2 SHA-256 provenance and computes deterministic deltas', () => {
  const beforeUname = 'QNX localhost 8.0.0 2026/01/15-10:00:00EST x86_64';
  const beforePidin = '1 1 procnto-smp-instr 10r\n2 1 slogger2 10r\n3 1 devc-ser8250 10r';
  const beforeSlog = 'Jan 01 00:00:01 SLOG2_ERROR net: failed to attach legacy driver';

  const afterUname = beforeUname;
  const afterPidin = '1 1 procnto-smp-instr 10r\n2 1 slogger2 10r\n3 1 devc-ser8250 10r\n4 1 io-sock 10r';
  const afterSlog = 'Jan 01 00:00:01 SLOG2_INFO io-sock: interface up';

  const before = {
    phase: 'before_broken',
    provenance: { mode: 'LIVE_QNX_QEMU_CAPTURE', hashVersion: 2, unameOutput: beforeUname },
    scriptRun: { exitCode: 1, output: 'io-pkt-v6-hc: not found' },
    commands: { pidin: beforePidin, slog2info: beforeSlog, ifconfig: '' }
  };
  before.provenance.sha256 = computeCaptureDigestV2(before);

  const after = {
    phase: 'after_fixed',
    provenance: { mode: 'LIVE_QNX_QEMU_CAPTURE', hashVersion: 2, unameOutput: afterUname },
    scriptRun: { exitCode: 0, output: 'io-sock active' },
    commands: { pidin: afterPidin, slog2info: afterSlog, ifconfig: '' }
  };
  after.provenance.sha256 = computeCaptureDigestV2(after);

  const diff = compareLiveCaptures(before, after);
  assert.equal(diff.provenance, 'LIVE_QNX_RUNBOOK_DIFF');
  assert.deepEqual(diff.processes.added, ['io-sock']);
  assert.equal(diff.slog2Severities.errorDelta, -1);
  assert.equal(diff.scriptComparison.beforeExitCode, 1);
  assert.equal(diff.scriptComparison.afterExitCode, 0);
  assert.equal(diff.remediationVerified, true);
});

test('local HTTP server serves HTML viewer, preflight, live-report, markdown export, codelab, and lint API', async () => {
  const server = http.createServer(createRequestHandler(projectRoot));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const htmlRes = await fetch(`${base}/`);
    assert.equal(htmlRes.status, 200);
    assert.match(await htmlRes.text(), /QNX Runbook/);

    const preRes = await fetch(`${base}/api/preflight`);
    assert.equal(preRes.status, 200);
    assert.equal((await preRes.json()).provenance, 'HOST_PREFLIGHT_VERIFIED');

    const lintRes = await fetch(`${base}/api/lint`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceText: 'io-pkt-v6-hc', sourceName: 'test.build' })
    });
    assert.equal(lintRes.status, 200);
    const lintJson = await lintRes.json();
    assert.equal(lintJson.passed, false);
    assert.ok(lintJson.findings.some((f) => f.ruleId === 'QNX8-NET-001'));

    const liveRes = await fetch(`${base}/api/live-report`);
    assert.equal(liveRes.status, 200);
    const liveJson = await liveRes.json();
    assert.equal(liveJson.locked, false);
    assert.equal(liveJson.diff.provenance, 'LIVE_QNX_RUNBOOK_DIFF');

    const mdRes = await fetch(`${base}/api/export/markdown`);
    assert.equal(mdRes.status, 200);
    assert.match(await mdRes.text(), /QNX Runbook Post-Mortem Report/);

    const clRes = await fetch(`${base}/api/codelab`);
    assert.equal(clRes.status, 200);
    assert.match((await clRes.json()).markdown, /Step 1: Host Preflight/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('verified live QNX 8.0 QEMU session passes SHA-256 consistency and diff invariants', () => {
  const verifiedDir = path.join(projectRoot, 'data', 'verified-session');
  const before = JSON.parse(fs.readFileSync(path.join(verifiedDir, 'before.verified.json'), 'utf8'));
  const after = JSON.parse(fs.readFileSync(path.join(verifiedDir, 'after.verified.json'), 'utf8'));

  assertLiveQnxProvenance(before, 'before.verified');
  assertLiveQnxProvenance(after, 'after.verified');
  const diff = compareLiveCaptures(before, after);

  assert.match(diff.targetUname, /^QNX qnx-runbook 8\.0\.0/);
  assert.equal(diff.scriptComparison.beforeExitCode, 1);
  assert.equal(diff.scriptComparison.afterExitCode, 0);
  assert.equal(diff.remediationVerified, true);
});
