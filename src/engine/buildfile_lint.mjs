const SECRET_VALUE_REGEX = /((?:passwd|password|secret|private_key)\s*[:=]\s*['"]?)([A-Za-z0-9_/+=-]{6,})(['"]?)/gi;

const RULES = [
  {
    id: 'QNX8-NET-001',
    severity: 'error',
    title: 'Legacy io-pkt networking stack detected',
    pattern: /\bio-pkt(?:-[\w.-]+)?\b|\/dev\/io-net\b|\bdevnp-[\w.-]+\.so\b/,
    message: 'QNX OS 8.0 removes io-pkt and devnp-* drivers in favor of the io-sock networking stack.',
    remediation: 'Replace io-pkt-* with io-sock -m pci -d virtio-net (or target NIC driver) and wait for /dev/socket.'
  },
  {
    id: 'QNX8-PATH-001',
    severity: 'warning',
    title: 'Legacy /system/xbin binary path detected',
    pattern: /\/system\/xbin\b/,
    message: 'Starting in QNX SDP 8.0.2, mkqnximage installs executables into /system/bin instead of /system/xbin.',
    remediation: 'Update paths to /system/bin or define #define __BIN_PATH__ bin for cross-version mkqnximage snippets.'
  },
  {
    id: 'QNX8-SEC-001',
    severity: 'error',
    title: 'Plaintext password or private key material in buildfile',
    pattern: /(?:passwd|password|secret|private_key)\s*[:=]\s*['"]?[A-Za-z0-9_/+=-]{6,}/i,
    message: 'Build scripts and IFS manifests must never embed hardcoded credentials or secret tokens.',
    remediation: 'Inject credentials dynamically at target provisioning or mount ephemeral dev keys outside git.'
  }
];

/** Redact any credential literal before storing line excerpts in diagnostics. */
export function redactLineSecrets(line) {
  return line.replace(SECRET_VALUE_REGEX, '$1<REDACTED>$3');
}

/**
 * Statically lint a QNX 8.0 .build recipe, mkqnximage snippet, or startup script.
 * Separates [+script] boot commands from file manifest entries and redacts secrets before emitting excerpts.
 */
export function lintBuildfile(sourceText, sourceName = 'inline.build') {
  if (typeof sourceText !== 'string' || !sourceText.trim()) {
    throw new Error('Buildfile content must be a non-empty string.');
  }

  const lines = sourceText.split(/\r?\n/);
  const findings = [];
  const scriptLines = [];
  const manifestLines = [];
  let inScriptBlock = false;
  let scriptBraceDepth = 0;

  lines.forEach((rawLine, index) => {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) return;

    const safeExcerpt = redactLineSecrets(trimmed);

    for (const rule of RULES) {
      if (rule.pattern.test(trimmed)) {
        findings.push({
          ruleId: rule.id,
          severity: rule.severity,
          line: index + 1,
          title: rule.title,
          excerpt: safeExcerpt,
          message: rule.message,
          remediation: rule.remediation
        });
      }
    }

    if (/\[\+script\]/.test(trimmed)) {
      inScriptBlock = true;
      scriptBraceDepth += (trimmed.match(/\{/g) || []).length - (trimmed.match(/\}/g) || []).length;
      scriptLines.push({ line: index + 1, text: trimmed });
      return;
    }

    if (inScriptBlock) {
      scriptLines.push({ line: index + 1, text: trimmed });
      scriptBraceDepth += (trimmed.match(/\{/g) || []).length - (trimmed.match(/\}/g) || []).length;
      if (scriptBraceDepth <= 0) {
        inScriptBlock = false;
        scriptBraceDepth = 0;
      }
    } else {
      manifestLines.push({ line: index + 1, text: trimmed });
    }
  });

  const commandScope = scriptLines.length > 0 ? scriptLines : lines.map((l, idx) => ({ line: idx + 1, text: l.trim() }));
  const slogIdx = commandScope.findIndex((item) => /\bslogger2\b/.test(item.text));
  const driverIdx = commandScope.findIndex((item) => /\b(?:io-sock|io-pkt|devb-|pci-server)\b/.test(item.text));

  if (slogIdx === -1) {
    findings.push({
      ruleId: 'QNX8-LOG-001',
      severity: 'warning',
      line: 1,
      title: 'slogger2 daemon not started in boot script',
      excerpt: '[+script] .script',
      message: 'Without early slogger2 startup, drivers and io-sock events cannot be captured by slog2info.',
      remediation: 'Start slogger2 -U 21:21 and waitfor /dev/slog before launching drivers.'
    });
  } else if (driverIdx !== -1 && slogIdx > driverIdx) {
    findings.push({
      ruleId: 'QNX8-LOG-002',
      severity: 'warning',
      line: commandScope[slogIdx].line,
      title: 'slogger2 launched after driver or network startup',
      excerpt: redactLineSecrets(commandScope[slogIdx].text),
      message: 'Starting slogger2 after io-sock or storage drivers drops early boot log events.',
      remediation: 'Move slogger2 before pci-server, devb-*, and io-sock inside [+script].'
    });
  }

  if (!commandScope.some((item) => /\bdevc-ser(?:8250|pl011|\w+)\b/.test(item.text))) {
    findings.push({
      ruleId: 'QNX8-SER-001',
      severity: 'warning',
      line: 1,
      title: 'Missing QEMU serial console driver (devc-ser*)',
      excerpt: '[+script] .script',
      message: 'Headless QEMU serial capture requires devc-ser8250 (x86_64) or devc-serpl011 (aarch64 virt) plus reopen /dev/ser1.',
      remediation: 'Add devc-ser8250 -e (or devc-serpl011 -e -b115200) and reopen /dev/ser1 in .script.'
    });
  }

  const manifestText = (manifestLines.length > 0 ? manifestLines : commandScope).map((i) => i.text).join('\n');
  if (!/\bpidin\b/.test(manifestText) || !/\bslog2info\b/.test(manifestText)) {
    findings.push({
      ruleId: 'QNX8-DIAG-001',
      severity: 'info',
      line: 1,
      title: 'Diagnostic utilities missing from manifest',
      excerpt: 'image manifest',
      message: 'Including pidin and slog2info ensures automated QNX Runbook capture works over serial or SSH.',
      remediation: 'Add /system/bin/pidin = pidin and /system/bin/slog2info = slog2info to the buildfile.'
    });
  }

  const counts = findings.reduce(
    (acc, item) => {
      acc[item.severity] = (acc[item.severity] || 0) + 1;
      return acc;
    },
    { error: 0, warning: 0, info: 0 }
  );

  return {
    provenance: 'HOST_STATIC_LINT',
    sourceName,
    lineCount: lines.length,
    passed: counts.error === 0,
    counts,
    findings
  };
}
