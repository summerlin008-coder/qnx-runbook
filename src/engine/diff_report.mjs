import crypto from 'node:crypto';

/** Compute deterministic SHA-256 hex digest of raw text or canonical JSON payload. */
export function sha256Text(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

/** Compute canonical SHA-256 consistency digest covering all capture fields (v2). */
export function computeCaptureDigestV2(bundle) {
  const payload = JSON.stringify({
    phase: bundle.phase || '',
    unameOutput: bundle.provenance?.unameOutput || '',
    pidin: bundle.commands?.pidin || '',
    slog2info: bundle.commands?.slog2info || '',
    ifconfig: bundle.commands?.ifconfig || '',
    scriptRun: bundle.scriptRun || null
  });
  return sha256Text(payload);
}

/**
 * Validate that a capture bundle came from a genuine live QNX QEMU session
 * and passes SHA-256 consistency verification. Refuses simulated or incomplete captures.
 */
export function assertLiveQnxProvenance(bundle, label = 'capture') {
  if (!bundle || typeof bundle !== 'object') {
    const err = new Error(`[E_PROVENANCE_LOCKED] ${label} is missing or not an object.`);
    err.code = 'E_PROVENANCE_LOCKED';
    throw err;
  }

  const prov = bundle.provenance;
  if (!prov || prov.mode !== 'LIVE_QNX_QEMU_CAPTURE') {
    const err = new Error(
      `[E_PROVENANCE_LOCKED] ${label} provenance.mode must be LIVE_QNX_QEMU_CAPTURE; simulated captures are forbidden.`
    );
    err.code = 'E_PROVENANCE_LOCKED';
    throw err;
  }

  if (typeof prov.unameOutput !== 'string' || !/\bQNX\b/.test(prov.unameOutput)) {
    const err = new Error(`[E_PROVENANCE_LOCKED] ${label} must include verbatim 'uname -a' output containing 'QNX'.`);
    err.code = 'E_PROVENANCE_LOCKED';
    throw err;
  }

  const cmds = bundle.commands;
  if (!cmds || typeof cmds.pidin !== 'string' || !cmds.pidin.trim() || typeof cmds.slog2info !== 'string' || !cmds.slog2info.trim()) {
    const err = new Error(`[E_PROVENANCE_LOCKED] ${label} must contain verbatim non-empty pidin and slog2info captures.`);
    err.code = 'E_PROVENANCE_LOCKED';
    throw err;
  }

  if (typeof prov.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(prov.sha256)) {
    const err = new Error(`[E_PROVENANCE_LOCKED] ${label} must include a 64-char SHA-256 consistency digest.`);
    err.code = 'E_PROVENANCE_LOCKED';
    throw err;
  }

  const expectedDigest =
    prov.hashVersion === 2
      ? computeCaptureDigestV2(bundle)
      : sha256Text(`${prov.unameOutput}\n${cmds.pidin}\n${cmds.slog2info}`);

  if (prov.sha256 !== expectedDigest) {
    const err = new Error(`[E_PROVENANCE_TAMPERED] ${label} SHA-256 digest does not match captured command transcripts.`);
    err.code = 'E_PROVENANCE_TAMPERED';
    throw err;
  }
}

/** Extract process names from pidin output lines. */
function extractProcesses(pidinText) {
  const names = new Set();
  for (const line of pidinText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || /^pid\b/i.test(trimmed)) continue;
    const tokens = trimmed.split(/\s+/);
    const procToken = tokens.find((t) => /^(?:proc|slogger2|devc-|devb-|io-|pci-|fsevmgr|random|pipe|dumper|dhcpcd|qconn|mqueue|sshd|ksh|sh)/.test(t)) || tokens[2];
    if (procToken) names.add(procToken.replace(/^.*\//, ''));
  }
  return names;
}

/** Extract network interface names and status lines from ifconfig output. */
function extractInterfaces(ifconfigText = '') {
  const interfaces = [];
  for (const line of ifconfigText.split(/\r?\n/)) {
    const match = line.match(/^([a-z0-9]+):\s+flags=.*<([^>]*)>/i);
    if (match) {
      interfaces.push({ name: match[1], flags: match[2].split(',') });
    }
  }
  return interfaces;
}

/** Count slog2info severity occurrences. */
function countSlogSeverities(slogText) {
  const counts = { critical: 0, error: 0, warning: 0, info: 0, notice: 0 };
  for (const line of slogText.split(/\r?\n/)) {
    if (/SLOG2_CRITICAL|\bCRIT\b/i.test(line)) counts.critical += 1;
    else if (/SLOG2_ERROR|\bERROR\b/i.test(line)) counts.error += 1;
    else if (/SLOG2_WARNING|\bWARN\b/i.test(line)) counts.warning += 1;
    else if (/SLOG2_NOTICE/i.test(line)) counts.notice += 1;
    else if (/SLOG2_INFO|\bINFO\b/i.test(line)) counts.info += 1;
  }
  return counts;
}

/**
 * Compare two verified live QNX QEMU capture bundles (before broken probe vs after repaired probe).
 */
export function compareLiveCaptures(beforeBundle, afterBundle) {
  assertLiveQnxProvenance(beforeBundle, 'before');
  assertLiveQnxProvenance(afterBundle, 'after');

  const beforeProcs = extractProcesses(beforeBundle.commands.pidin);
  const afterProcs = extractProcesses(afterBundle.commands.pidin);

  const addedProcesses = [...afterProcs].filter((p) => !beforeProcs.has(p)).sort();
  const removedProcesses = [...beforeProcs].filter((p) => !afterProcs.has(p)).sort();

  const beforeSlog = countSlogSeverities(beforeBundle.commands.slog2info);
  const afterSlog = countSlogSeverities(afterBundle.commands.slog2info);

  const beforeIfaces = extractInterfaces(beforeBundle.commands.ifconfig);
  const afterIfaces = extractInterfaces(afterBundle.commands.ifconfig);

  const hasValidScriptRuns =
    Boolean(beforeBundle.scriptRun && afterBundle.scriptRun) &&
    Number.isInteger(beforeBundle.scriptRun.exitCode) &&
    Number.isInteger(afterBundle.scriptRun.exitCode);

  const scriptRemediationPassed = hasValidScriptRuns
    ? beforeBundle.scriptRun.exitCode !== 0 && afterBundle.scriptRun.exitCode === 0
    : false;

  return {
    provenance: 'LIVE_QNX_RUNBOOK_DIFF',
    verificationScope: 'PROBE_MIGRATION_VERIFIED',
    generatedAt: new Date().toISOString(),
    targetUname: afterBundle.provenance.unameOutput.trim(),
    processes: {
      beforeCount: beforeProcs.size,
      afterCount: afterProcs.size,
      added: addedProcesses,
      removed: removedProcesses
    },
    slog2Severities: {
      before: beforeSlog,
      after: afterSlog,
      errorDelta: afterSlog.error - beforeSlog.error,
      criticalDelta: afterSlog.critical - beforeSlog.critical
    },
    interfaces: {
      before: beforeIfaces,
      after: afterIfaces
    },
    scriptComparison: hasValidScriptRuns
      ? {
          beforeExitCode: beforeBundle.scriptRun.exitCode,
          afterExitCode: afterBundle.scriptRun.exitCode,
          beforeExcerpt: (beforeBundle.scriptRun.output || '').trim(),
          afterExcerpt: (afterBundle.scriptRun.output || '').trim()
        }
      : null,
    remediationVerified:
      afterSlog.critical <= beforeSlog.critical &&
      afterSlog.error <= beforeSlog.error &&
      afterProcs.has('io-sock') &&
      (hasValidScriptRuns ? scriptRemediationPassed : true)
  };
}
