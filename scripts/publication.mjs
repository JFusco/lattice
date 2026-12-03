import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const [base = 'origin/main', head = 'HEAD', ...outputs] = process.argv.slice(2);
const git = (...args) => execFileSync('git', args, { maxBuffer: 64 * 1024 * 1024 });
const markers = (process.env.LATTICE_PRIVATE_MARKERS ?? '').split('\n').filter(Boolean);
const secret =
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{26,}/;
const seen = new Set();
function check(bytes, path) {
  // Limit results to the owning path. A detected value must never enter CI output.
  if (markers.some((v) => bytes.includes(Buffer.from(v))) || secret.test(bytes.toString('utf8')))
    throw new Error('Private material in ' + path);
}
for (const rev of git('rev-list', base + '..' + head)
  .toString()
  .trim()
  .split('\n')
  .filter(Boolean)) {
  check(git('show', '-s', '--format=%B', rev), 'commit ' + rev);
  for (const row of git('ls-tree', '-r', '-z', rev).toString().split('\0').filter(Boolean)) {
    const [metadata, ...parts] = row.split('\t'),
      path = parts.join('\t'),
      oid = metadata.split(' ')[2];
    if (
      /(^|\/)(?:\.env(?:\..+)?|\.lattice|\.next|storybook-static|private-run)(?:\/|$)/.test(path) &&
      basename(path) !== '.env.example'
    )
      throw new Error('Private output in Git history: ' + path);
    if (seen.has(oid)) continue;
    check(git('cat-file', 'blob', oid), path);
    seen.add(oid);
  }
}
for (const file of outputs) check(readFileSync(file), file);
console.log('Publication check passed for ' + seen.size + ' unique Git objects.');
