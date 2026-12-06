import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

const FORBIDDEN_PATTERNS = [
  { label: 'Lorem ipsum placeholder', regex: /lorem\s+ipsum/i },
  { label: 'TBD placeholder', regex: /\bTBD\b/ },
  { label: 'Fake capture marker', regex: /\b(?:fake_tx|mock_guest_output|mock_signature)\b/i },
  { label: 'Potential hardcoded API key', regex: /\bsk-[A-Za-z0-9]{20,}\b/ }
];

const REQUIRED_GITIGNORE = ['.qnx-artifacts/', 'qnx800/', '*.run', '*.qcow2', '*.img', '.secrets/'];

function collectFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.qnx-artifacts') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectFiles(full, out);
    else if (/\.(mjs|js|html|css|md|build|json)$/i.test(entry.name)) out.push(full);
  }
  return out;
}

const failures = [];

if (!fs.existsSync(path.join(projectRoot, 'LICENSE'))) {
  failures.push('Missing root LICENSE file (required by Devpost open-source submission rules).');
}

const gitignorePath = path.join(projectRoot, '.gitignore');
if (!fs.existsSync(gitignorePath)) {
  failures.push('Missing .gitignore file.');
} else {
  const gitignore = fs.readFileSync(gitignorePath, 'utf8');
  for (const pattern of REQUIRED_GITIGNORE) {
    if (!gitignore.includes(pattern)) {
      failures.push(`.gitignore missing required exclusion pattern: ${pattern}`);
    }
  }
}

for (const file of collectFiles(projectRoot)) {
  if (path.resolve(file) === path.resolve(__dirname, 'verify_truth.mjs')) continue;
  const content = fs.readFileSync(file, 'utf8');
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.regex.test(content)) {
      failures.push(`${path.relative(projectRoot, file)} triggered ${rule.label}`);
    }
  }
}

if (failures.length > 0) {
  console.error('verify:truth FAILED:');
  failures.forEach((f) => console.error(` - ${f}`));
  process.exit(1);
}

console.log('verify:truth PASSED: zero prohibited placeholders, zero secret leaks, LICENSE and .gitignore verified.');
