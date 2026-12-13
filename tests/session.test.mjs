import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequestHandler, formatMarkdownPostmortem } from '../src/server.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(root, 'data', 'verified-session');
const read = name => JSON.parse(fs.readFileSync(path.join(source, name + '.verified.json')));
const session = { before: read('before'), after: read('after'), diff: read('diff'), locked: false };

test('only a successful capture in the current viewer gets a fresh label', async () => {
  const { describeSession } = await import('../web/session.js');
  const recorded = describeSession(session);
  assert.equal(recorded.label, 'Recorded QNX 8.0.0 session');
  assert.equal(recorded.timestamp, session.after.capturedAt);
  const fresh = describeSession(session, { capturedNow: true });
  assert.equal(fresh.label, 'Captured this session');
  assert.equal(fresh.timestamp, session.after.capturedAt);
  assert.equal(describeSession(session).label, recorded.label);
  assert.equal(describeSession({ locked: true }, { capturedNow: true }).label, 'No verified session');
  assert.equal(describeSession(null).timestamp, null);
});

test('capture timestamp is independent of report generation and export time', async () => {
  const { describeSession } = await import('../web/session.js');
  const later = { ...session, diff: { ...session.diff, generatedAt: '2030-01-01T00:00:00.000Z' } };
  assert.equal(describeSession(later).timestamp, session.after.capturedAt);
  assert.ok(formatMarkdownPostmortem(later).includes(session.after.capturedAt));
  assert.equal(describeSession({ ...session, after: { ...session.after, capturedAt: null } }).timestamp, null);
});

test('report and export reject mismatched transcripts and stale diff summaries', async t => {
  const dir = fs.mkdtempSync(path.join(root, '.test-session-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dest = path.join(dir, 'data', 'verified-session');
  fs.cpSync(source, dest, { recursive: true });
  const server = http.createServer(createRequestHandler(dir));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const save = (name, value) => fs.writeFileSync(path.join(dest, name + '.verified.json'), JSON.stringify(value));
  const checkLocked = async () => {
    for (const endpoint of ['/api/live-report', '/api/export/markdown']) {
      const response = await fetch(base + endpoint);
      assert.equal(response.status, 409);
      const data = await response.json();
      assert.equal(data.locked, true);
      assert.equal(data.after, undefined);
      assert.match(data.error, /E_PROVENANCE/);
    }
  };
  save('after', { ...session.after, scriptRun: { exitCode: 9, output: 'corrupted' } });
  await checkLocked();
  save('after', session.after);
  save('diff', { ...session.diff, remediationVerified: !session.diff.remediationVerified });
  await checkLocked();
  save('diff', session.diff);
  assert.equal((await fetch(base + '/api/live-report')).status, 200);
});

test('Codelab preserves both probe prompts and explains the image mount', () => {
  const guide = fs.readFileSync(path.join(root, 'docs/codelab/CODELAB.md'), 'utf8');
  for (const bundle of [session.before, session.after]) {
    // PIDs and network addresses change when the user records a new guest.
    const prompts = bundle.scriptRun.output.split('\n').filter(line => /^(Checking|Attempting|Verifying) /.test(line));
    assert.ok(prompts.length >= 2);
    for (const line of prompts) assert.ok(guide.includes(line), 'Missing Codelab output: ' + line);
  }
  assert.match(guide, /limactl shell qnx-host test -s/);
  assert.match(guide, /ifs\.bin disk-qemu\.vmdk disk-qemu/);
});
