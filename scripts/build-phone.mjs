/**
 * Builds FindDira for phones (Termux on Android) and other machines without npm:
 *
 *   dist/phone/find-dira/find-dira.mjs   the whole server in one file (needs only Node.js 22.13+)
 *   dist/phone/find-dira/web/            the app
 *   dist/phone/find-dira/finddira        the Termux launcher (phone/finddira)
 *   dist/phone/find-dira-phone.tar.gz    all of the above, what phone/install.sh downloads
 *
 * Run it with: npm run build:phone
 */
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outRoot = path.join(root, 'dist/phone');
const out = path.join(outRoot, 'find-dira');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

let commit = process.env.GITHUB_SHA ?? '';
try {
  commit ||= execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
} catch {
  /* not a git checkout */
}

fs.rmSync(outRoot, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

execSync('npm run build', { cwd: root, stdio: 'inherit' });
fs.cpSync(path.join(root, 'apps/web/dist'), path.join(out, 'web'), { recursive: true });

await build({
  entryPoints: [path.join(root, 'apps/server/src/index.ts')],
  outfile: path.join(out, 'find-dira.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  // Bundled CommonJS dependencies still call require() (for Node built-ins); give the module one.
  banner: { js: "import { createRequire as __findDiraRequire } from 'node:module';\nconst require = __findDiraRequire(import.meta.url);" },
  legalComments: 'eof',
  logLevel: 'warning',
});

fs.copyFileSync(path.join(root, 'phone/finddira'), path.join(out, 'finddira'));
fs.chmodSync(path.join(out, 'finddira'), 0o755);
const date = new Date().toISOString().slice(0, 10);
fs.writeFileSync(path.join(out, 'VERSION'), `FindDira ${version} (${commit.slice(0, 7) || 'local'}, ${date})\n`);

execFileSync('tar', ['-czf', path.join(outRoot, 'find-dira-phone.tar.gz'), '-C', outRoot, 'find-dira']);
const mb = (f) => (fs.statSync(f).size / 1e6).toFixed(1);
console.log(`\nPhone build ready: dist/phone/find-dira-phone.tar.gz (${mb(path.join(outRoot, 'find-dira-phone.tar.gz'))} MB)`);
