import { describeSession } from './session.js';

const provenancePill = document.getElementById('provenance-pill');
const preflightMatrix = document.getElementById('preflight-matrix');
const provenanceBox = document.getElementById('provenance-box');
const editor = document.getElementById('buildfile-editor');
const lintSummary = document.getElementById('lint-summary');
const findingsList = document.getElementById('findings-list');

const kpiBeforeExit = document.getElementById('kpi-before-exit');
const kpiAfterExit = document.getElementById('kpi-after-exit');
const kpiProcs = document.getElementById('kpi-procs');
const kpiIosock = document.getElementById('kpi-iosock');
const kpiNic = document.getElementById('kpi-nic');

const targetUnameLine = document.getElementById('target-uname-line');
const beforeExcerptEl = document.getElementById('before-excerpt');
const afterExcerptEl = document.getElementById('after-excerpt');
const beforeExitPill = document.getElementById('before-exit-pill');
const afterExitPill = document.getElementById('after-exit-pill');
const lintCompareText = document.getElementById('lint-compare-text');
const captureStatusLine = document.getElementById('capture-status-line');

const pidinTbody = document.getElementById('pidin-tbody');
const procSearch = document.getElementById('proc-search');
const severityBar = document.getElementById('severity-bar');
const slogOutput = document.getElementById('slog-output');
const ifaceGrid = document.getElementById('iface-grid');
const codelabBody = document.getElementById('codelab-body');

let samplesCache = {};
let parsedProcs = [];
let slogLines = [];
let activeSev = 'ALL';
let codelabRaw = '';

function switchTab(tabId) {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === tabId;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabId}`);
  });
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

function renderMetricRows(container, rows) {
  container.innerHTML = '';
  for (const [label, value, ok] of rows) {
    const row = document.createElement('div');
    row.className = 'metric-row';
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.className = 'num';
    if (ok === true) dd.classList.add('status-ok');
    if (ok === false) dd.classList.add('status-err');
    dd.textContent = value;
    dd.title = value;
    row.append(dt, dd);
    container.appendChild(row);
  }
}

function renderPreflight(data) {
  const shortHost = `${data.host.platform}/${data.host.arch}`;
  const qemu = data.toolchain.qemuX86;
  const qemuVersion = qemu.version?.match(/version ([\d.]+)/)?.[1];
  renderMetricRows(preflightMatrix, [
    ['Host OS / CPU', shortHost],
    ['QEMU x86_64', qemu.installed ? (qemuVersion || 'Detected') : 'Missing', qemu.installed],
    ['Lima qnx-host VM', data.toolchain.qnxHostVm?.running ? 'Running' : 'Offline', Boolean(data.toolchain.qnxHostVm?.running)],
    ['QSC CLI', data.toolchain.qnxHostVm?.qscNativeReady ? 'Ready' : 'Missing', Boolean(data.toolchain.qnxHostVm?.qscNativeReady)],
    ['QNX SDP 8.0', data.qnx.qnxRootPresent ? 'Installed' : 'Missing', data.qnx.qnxRootPresent],
    ['Gate Status', data.gate.guestUnlocked ? 'UNLOCKED' : data.gate.status, data.gate.guestUnlocked]
  ]);
}

function parsePidin(pidinText) {
  const byPid = new Map();
  for (const line of pidinText.split(/\r?\n/)) {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\S+)/);
    if (!m) continue;
    const [, pid, , name, prio, state] = m;
    if (!byPid.has(pid)) {
      byPid.set(pid, { pid: Number(pid), name, threads: 0, prios: new Set(), state });
    }
    const entry = byPid.get(pid);
    entry.threads += 1;
    entry.prios.add(prio);
  }
  return [...byPid.values()];
}

function renderProcessTable() {
  const query = procSearch.value.trim().toLowerCase();
  const filtered = parsedProcs.filter((p) => !query || p.name.toLowerCase().includes(query) || String(p.pid).includes(query));
  pidinTbody.innerHTML = '';
  for (const proc of filtered) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="num">${proc.pid}</td>
      <td class="num">${proc.name}</td>
      <td class="num">${proc.threads}</td>
      <td class="num">${[...proc.prios].slice(0, 3).join(', ')}</td>
      <td class="num">${proc.state}</td>
    `;
    pidinTbody.appendChild(tr);
  }
}

function renderSlog() {
  const filtered = activeSev === 'ALL' ? slogLines : slogLines.filter((l) => l.includes(activeSev));
  slogOutput.textContent = filtered.join('\n') || 'No matching slog2info entries.';
}

function renderReport(session, options) {
  const { label, timestamp } = describeSession(session, options);
  provenancePill.textContent = label;
  const locked = !session || session.locked;
  document.getElementById('export-md-btn').disabled = locked;
  if (locked) {
    targetUnameLine.textContent = session?.error || 'No verified QNX guest capture available.';
    beforeExcerptEl.textContent = afterExcerptEl.textContent = 'Restore the recorded files or run a fresh capture.';
    lintCompareText.textContent = 'Guest comparison unavailable. The host linter still works.';
    renderMetricRows(provenanceBox, [['Status', label, false]]);
    return;
  }

  const { diff, before, after } = session;
  const captureTime = timestamp ? new Date(timestamp).toISOString().slice(0, 19).replace('T', ' ') + ' UTC' : 'unavailable';
  targetUnameLine.textContent = `Target: ${diff.targetUname} | Captured: ${captureTime}`;
  targetUnameLine.title = timestamp || '';

  const bExit = diff.scriptComparison?.beforeExitCode ?? '—';
  const aExit = diff.scriptComparison?.afterExitCode ?? '—';
  kpiBeforeExit.textContent = `EXIT ${bExit}`;
  kpiAfterExit.textContent = `EXIT ${aExit}`;
  kpiProcs.textContent = String(diff.processes?.afterCount ?? '--');
  const hasIosock = /io-sock/.test(after.commands?.pidin || '');
  kpiIosock.textContent = hasIosock ? 'io-sock' : 'MISSING';
  const vtnet = (diff.interfaces?.after || []).find((i) => i.name === 'vtnet0');
  kpiNic.textContent = vtnet?.flags.includes('UP') ? 'vtnet0 UP' : 'DOWN';

  beforeExitPill.textContent = `EXIT ${bExit}`;
  afterExitPill.textContent = `EXIT ${aExit}`;
  beforeExcerptEl.textContent = diff.scriptComparison?.beforeExcerpt || '';
  afterExcerptEl.textContent = diff.scriptComparison?.afterExcerpt || '';

  const brokenCnt = diff.hostLint?.broken?.counts;
  const fixedCnt = diff.hostLint?.fixed?.counts;
  lintCompareText.textContent = brokenCnt && fixedCnt
    ? `Host lint · Broken sample: ${brokenCnt.error} errors, ${brokenCnt.warning} warnings. Fixed sample: ${fixedCnt.error} errors, ${fixedCnt.warning} warnings.`
    : 'No host lint summary saved. Run each sample in the linter.';

  renderMetricRows(provenanceBox, [
    ['Source', label],
    ['Captured', captureTime],
    ['Transport', 'QEMU /dev/ser1', true],
    ['Before SHA-256', (before.provenance?.sha256 || '').slice(0, 16) + '...'],
    ['After SHA-256', (after.provenance?.sha256 || '').slice(0, 16) + '...'],
    ['Verified', diff.remediationVerified ? 'PASS' : 'FAIL', diff.remediationVerified]
  ]);

  parsedProcs = parsePidin(after.commands?.pidin || '');
  renderProcessTable();

  slogLines = (after.commands?.slog2info || '').split(/\r?\n/).filter(Boolean);
  const sev = diff.slog2Severities?.after || { error: 0, notice: 0, info: 0 };
  const total = Math.max(1, (sev.error || 0) + (sev.notice || 0) + (sev.info || 0));
  severityBar.innerHTML = `
    <div class="sev-seg-err" style="width:${((sev.error || 0) / total) * 100}%"></div>
    <div class="sev-seg-notice" style="width:${((sev.notice || 0) / total) * 100}%"></div>
    <div class="sev-seg-info" style="width:${((sev.info || 0) / total) * 100}%"></div>
  `;
  renderSlog();

  ifaceGrid.innerHTML = '';
  for (const iface of diff.interfaces?.after || []) {
    const card = document.createElement('div');
    card.className = 'iface-card';
    card.innerHTML = `<div class="num" style="font-weight:600">${iface.name}</div><div class="muted num" style="font-size:12px;margin-top:4px">${iface.flags.join(', ')}</div>`;
    ifaceGrid.appendChild(card);
  }
}

function renderLintResult(result) {
  lintSummary.textContent = `${result.sourceName} — ${result.counts.error} errors, ${result.counts.warning} warnings, ${result.counts.info} info`;
  findingsList.innerHTML = '';
  if (result.findings.length === 0) {
    const ok = document.createElement('div');
    ok.className = 'finding-item';
    ok.textContent = 'Zero QNX 8.0 diagnostic issues detected.';
    findingsList.appendChild(ok);
    return;
  }
  for (const f of result.findings) {
    const card = document.createElement('div');
    card.className = `finding-item sev-${f.severity}`;
    const cleanMsg = `${f.message} Fix: ${f.remediation}`.replace(/`/g, '');
    card.innerHTML = `
      <div class="finding-head"><span>${escapeHtml(f.ruleId)}: ${escapeHtml(f.title)}</span><span class="num">Line ${f.line} (${f.severity.toUpperCase()})</span></div>
      <div class="finding-meta">${escapeHtml(cleanMsg)}</div>
    `;
    findingsList.appendChild(card);
  }
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function formatInlineMarkdown(text) {
  let html = escapeHtml(text);
  html = html.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  return html;
}

function renderMarkdownLite(md) {
  const blocks = md.split(/```/);
  return blocks
    .map((part, idx) => {
      if (idx % 2 === 1) {
        const firstNl = part.indexOf('\n');
        const code = firstNl >= 0 ? part.slice(firstNl + 1) : part;
        return `<pre><code>${escapeHtml(code.trim())}</code></pre>`;
      }
      const out = [];
      let inList = false;
      for (const line of part.split(/\r?\n/)) {
        const bulletMatch = line.match(/^(?:-|\d+\.)\s+(.+)$/);
        if (bulletMatch) {
          if (!inList) { out.push('<ul>'); inList = true; }
          out.push(`<li>${formatInlineMarkdown(bulletMatch[1])}</li>`);
          continue;
        }
        if (inList) { out.push('</ul>'); inList = false; }
        if (line.startsWith('### ')) out.push(`<h3>${formatInlineMarkdown(line.slice(4))}</h3>`);
        else if (line.startsWith('## ')) out.push(`<h2>${formatInlineMarkdown(line.slice(3))}</h2>`);
        else if (line.startsWith('# ')) out.push(`<h1>${formatInlineMarkdown(line.slice(2))}</h1>`);
        else if (line.startsWith('> ')) out.push(`<p class="muted">${formatInlineMarkdown(line.slice(2))}</p>`);
        else if (line.trim() === '---') out.push('<hr style="border:0;border-top:1px solid var(--border-hairline);margin:14px 0" />');
        else if (line.trim()) out.push(`<p>${formatInlineMarkdown(line)}</p>`);
      }
      if (inList) out.push('</ul>');
      return out.join('\n');
    })
    .join('\n');
}

async function loadPreflight() {
  const res = await fetch('/api/preflight');
  renderPreflight(await res.json());
}

async function loadReport() {
  try {
    const res = await fetch('/api/live-report');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    renderReport(data);
  } catch (err) {
    renderReport({ locked: true, error: err.message });
  } finally {
    document.getElementById('rerun-capture-btn').disabled = false;
  }
}

async function loadSamples() {
  const res = await fetch('/api/samples');
  const data = await res.json();
  samplesCache = data.samples;
  editor.value = samplesCache['broken-qnx8-net.build'] || '';
  await runLint('broken-qnx8-net.build');
}

async function loadCodelab() {
  const res = await fetch('/api/codelab');
  if (!res.ok) return;
  const data = await res.json();
  codelabRaw = data.markdown || '';
  codelabBody.innerHTML = renderMarkdownLite(codelabRaw);
}

async function runLint(sourceName = 'editor.build') {
  const res = await fetch('/api/lint', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sourceText: editor.value, sourceName })
  });
  const data = await res.json();
  if (!res.ok) {
    lintSummary.textContent = `Lint error: ${data.error}`;
    findingsList.innerHTML = '';
    return;
  }
  renderLintResult(data);
}

document.getElementById('refresh-preflight-btn').addEventListener('click', loadPreflight);
document.getElementById('load-broken-btn').addEventListener('click', () => {
  editor.value = samplesCache['broken-qnx8-net.build'] || '';
  runLint('broken-qnx8-net.build');
});
document.getElementById('load-fixed-btn').addEventListener('click', () => {
  editor.value = samplesCache['fixed-qnx8-net.build'] || '';
  runLint('fixed-qnx8-net.build');
});
document.getElementById('run-lint-btn').addEventListener('click', () => runLint('custom-editor.build'));

document.getElementById('export-md-btn').addEventListener('click', () => {
  window.location.href = '/api/export/markdown';
});
document.getElementById('jump-linter-btn').addEventListener('click', () => switchTab('linter'));

document.getElementById('rerun-capture-btn').addEventListener('click', async (ev) => {
  const btn = ev.currentTarget;
  btn.disabled = true;
  captureStatusLine.textContent = 'Booting QNX OS 8.0 QEMU guest and capturing Before/After transcripts...';
  try {
    const res = await fetch('/api/capture', { method: 'POST' });
    const data = await res.json();
    if (!res.ok || data.locked || !data.after || !data.diff) throw new Error(data.error || 'Capture failed');
    renderReport(data, { capturedNow: true });
    captureStatusLine.textContent = 'Capture complete. Reloading this page will open the saved recording.';
  } catch (err) {
    captureStatusLine.textContent = `Capture error: ${err.message}`;
  } finally {
    btn.disabled = false;
  }
});

procSearch.addEventListener('input', renderProcessTable);
document.querySelectorAll('#slog-filters .pill-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#slog-filters .pill-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    activeSev = btn.dataset.sev;
    renderSlog();
  });
});

document.querySelectorAll('.cli-chip').forEach((chip) => {
  chip.addEventListener('click', async () => {
    await navigator.clipboard?.writeText(chip.dataset.cmd).catch(() => {});
    document.getElementById('cli-feedback').textContent = `Copied: ${chip.dataset.cmd}`;
  });
});

document.getElementById('copy-codelab-btn').addEventListener('click', async () => {
  await navigator.clipboard?.writeText(codelabRaw).catch(() => {});
});

await loadReport();
await Promise.all([loadPreflight(), loadSamples(), loadCodelab()]);
