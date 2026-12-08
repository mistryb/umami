// Sets package.json "packageManager" to the pnpm version upstream requires in engines.pnpm,
// so Laravel Cloud builds use a pinned pnpm. Placed right after "engines"; formatting is preserved.
const fs = require('fs');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const version = pkg.engines && pkg.engines.pnpm;
if (!version) process.exit(0);
const want = `pnpm@${version}`;
if (pkg.packageManager === want) process.exit(0);
const out = {};
for (const [k, v] of Object.entries(pkg)) {
  if (k === 'packageManager') continue;
  out[k] = v;
  if (k === 'engines') out.packageManager = want;
}
if (!out.packageManager) out.packageManager = want;
fs.writeFileSync('package.json', JSON.stringify(out, null, 2) + '\n');
console.log(`packageManager -> ${want}`);
