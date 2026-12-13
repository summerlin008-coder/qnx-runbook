import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { compareLiveCaptures } from './engine/diff_report.mjs';
import { lintBuildfile } from './engine/buildfile_lint.mjs';
import { runHostPreflight } from './host/preflight.mjs';
import { runLiveQemuCapture } from './host/qemu_capture.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultRoot = path.resolve(__dirname, '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.md': 'text/markdown; charset=utf-8'
};

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload, null, 2));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 512 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function loadVerifiedSession(projectRoot) {
  const verifiedDir = path.join(projectRoot, 'data', 'verified-session');
  const diffPath = path.join(verifiedDir, 'diff.verified.json');
  const beforePath = path.join(verifiedDir, 'before.verified.json');
  const afterPath = path.join(verifiedDir, 'after.verified.json');
  if (!fs.existsSync(diffPath) || !fs.existsSync(beforePath) || !fs.existsSync(afterPath)) {
    return null;
  }
  const diff = JSON.parse(fs.readFileSync(diffPath, 'utf8'));
  const before = JSON.parse(fs.readFileSync(beforePath, 'utf8'));
  const after = JSON.parse(fs.readFileSync(afterPath, 'utf8'));
  // Recompute the guest-derived fields. File timestamps and host lint are separate metadata.
  const expected = compareLiveCaptures(before, after);
  for (const key of Object.keys(expected)) {
    if (key !== 'generatedAt' && !isDeepStrictEqual(diff[key], expected[key])) {
      throw new Error('[E_PROVENANCE_MISMATCH] Saved report differs from the guest captures.');
    }
  }
  return { diff, before, after };
}

/** Build a deterministic, auditable Markdown post-mortem report from verified captures. */
export function formatMarkdownPostmortem(session) {
  const { before, after, diff } = session;
  const ifaces = (diff.interfaces?.after || [])
    .map((i) => `- \`${i.name}\`: ${i.flags.join(', ')}`)
    .join('\n');

  return `# QNX Runbook Post-Mortem Report

- **Provenance**: \`${diff.provenance}\`
- **Target**: \`${diff.targetUname}\`
- **Transport**: \`${after.provenance?.transport || 'QEMU serial stdio'}\`
- **Guest capture completed**: \`${after.capturedAt || 'unavailable'}\`
- **Generated At**: \`${diff.generatedAt}\`
- **Before SHA-256**: \`${before.provenance?.sha256}\`
- **After SHA-256**: \`${after.provenance?.sha256}\`
- **Remediation Verified**: \`${diff.remediationVerified}\`

## 1. Execution Exit-Code & Script Diff

- **Before (Broken QNX 7.1 Migration Script) Exit Code**: \`${diff.scriptComparison?.beforeExitCode}\`
- **After (Repaired QNX 8.0 Script) Exit Code**: \`${diff.scriptComparison?.afterExitCode}\`

### Before Output (Verbatim QNX Guest)

\`\`\`text
${diff.scriptComparison?.beforeExcerpt || ''}
\`\`\`

### After Output (Verbatim QNX Guest)

\`\`\`text
${diff.scriptComparison?.afterExcerpt || ''}
\`\`\`

## 2. Host Static Linter Summary

- Broken recipe findings: \`${diff.hostLint?.broken?.counts?.error ?? 0}\` error(s), \`${diff.hostLint?.broken?.counts?.warning ?? 0}\` warning(s), \`${diff.hostLint?.broken?.counts?.info ?? 0}\` info
- Fixed recipe findings: \`${diff.hostLint?.fixed?.counts?.error ?? 0}\` error(s), \`${diff.hostLint?.fixed?.counts?.warning ?? 0}\` warning(s), \`${diff.hostLint?.fixed?.counts?.info ?? 0}\` info

## 3. Process & System Log Telemetry

- Active processes (\`pidin\`): ${diff.processes?.beforeCount} before -> ${diff.processes?.afterCount} after
- \`slog2info -S\` counts (After): critical=${diff.slog2Severities?.after?.critical ?? 0}, error=${diff.slog2Severities?.after?.error ?? 0}, warning=${diff.slog2Severities?.after?.warning ?? 0}, notice=${diff.slog2Severities?.after?.notice ?? 0}, info=${diff.slog2Severities?.after?.info ?? 0}

## 4. Network Interfaces (\`ifconfig -a\`)

${ifaces}
`;
}

/** Create HTTP request handler for QNX Runbook Post-Mortem Viewer. */
export function createRequestHandler(projectRoot = defaultRoot) {
  const webRoot = path.join(projectRoot, 'web');
  const examplesDir = path.join(projectRoot, 'examples');
  let captureInFlight = null;

  return async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');

    if (req.method === 'GET' && reqUrl.pathname === '/api/preflight') {
      return sendJson(res, 200, runHostPreflight(projectRoot));
    }

    if (req.method === 'GET' && ['/api/live-report', '/api/export/markdown'].includes(reqUrl.pathname)) {
      let session;
      try {
        session = loadVerifiedSession(projectRoot);
      } catch (err) {
        const error = err.message.startsWith('[E_PROVENANCE')
          ? err.message : '[E_PROVENANCE_LOCKED] Cannot read the recorded session.';
        return sendJson(res, 409, { locked: true, error });
      }
      const isReport = reqUrl.pathname === '/api/live-report';
      if (!session) {
        return sendJson(res, isReport ? 200 : 409, {
          locked: true, provenance: 'GUEST_CAPTURE_LOCKED', error: 'No verified QNX session available.'
        });
      }
      if (isReport) return sendJson(res, 200, { locked: false, ...session });
      const markdown = formatMarkdownPostmortem(session);
      res.writeHead(200, {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': 'attachment; filename="qnx-runbook-postmortem.md"'
      });
      res.end(markdown);
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/api/codelab') {
      const codelabPath = path.join(projectRoot, 'docs', 'codelab', 'CODELAB.md');
      if (!fs.existsSync(codelabPath)) {
        return sendJson(res, 404, { error: 'CODELAB.md not found' });
      }
      return sendJson(res, 200, {
        path: 'docs/codelab/CODELAB.md',
        markdown: fs.readFileSync(codelabPath, 'utf8')
      });
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/capture') {
      try {
        if (!captureInFlight) {
          captureInFlight = runLiveQemuCapture(projectRoot).finally(() => {
            captureInFlight = null;
          });
        }
        const result = await captureInFlight;
        return sendJson(res, 200, {
          locked: false,
          diff: result.diffReport,
          before: result.beforeBundle,
          after: result.afterBundle
        });
      } catch (err) {
        return sendJson(res, 500, { error: err.message });
      }
    }

    if (req.method === 'GET' && reqUrl.pathname === '/api/samples') {
      const broken = fs.readFileSync(path.join(examplesDir, 'broken-qnx8-net.build'), 'utf8');
      const fixed = fs.readFileSync(path.join(examplesDir, 'fixed-qnx8-net.build'), 'utf8');
      return sendJson(res, 200, {
        provenance: 'HOST_CONFIG_TEMPLATES',
        samples: {
          'broken-qnx8-net.build': broken,
          'fixed-qnx8-net.build': fixed
        }
      });
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/lint') {
      try {
        const body = await readJsonBody(req);
        const result = lintBuildfile(body.sourceText, body.sourceName || 'editor.build');
        return sendJson(res, 200, result);
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    const relPath = reqUrl.pathname === '/' ? 'index.html' : reqUrl.pathname.replace(/^\/+/, '');
    const resolvedPath = path.resolve(webRoot, relPath);
    if (!resolvedPath.startsWith(webRoot) || !fs.existsSync(resolvedPath) || fs.statSync(resolvedPath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    const ext = path.extname(resolvedPath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(resolvedPath).pipe(res);
  };
}

/** Start local QNX Runbook HTTP viewer server bound to 127.0.0.1. */
export function startServer({ projectRoot = defaultRoot, port = 4800 } = {}) {
  const server = http.createServer(createRequestHandler(projectRoot));
  server.listen(port, '127.0.0.1', () => {
    console.log(`QNX Runbook viewer listening at http://127.0.0.1:${port}/`);
  });
  return server;
}
