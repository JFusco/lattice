'use strict';

const { execFileSync } = require('node:child_process');
const { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { changedPaths, isMapInput, mapOnly, files } = require('./map-files.cjs');

function refreshNeeded(source, head, git = execFileSync) {
  if (source === head) return false;
  if (!/^[a-f0-9]{40}$/.test(source || '')) return true;
  try {
    git('git', ['merge-base', '--is-ancestor', source, head], { stdio: 'ignore' });
  } catch (error) {
    if (error.status === 1 || error.status === 128) return true;
    throw error;
  }
  return changedPaths(source + '..' + head, git).some(isMapInput);
}

function mappedCommit(path = 'graphify-out/graph.json') {
  try {
    return JSON.parse(readFileSync(path, 'utf8')).built_at_commit;
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
}

// Rebuild from source without a model or prior graph extraction.
function rebuildMap(head) {
  const scratch = mkdtempSync(join(tmpdir(), 'lattice-graphify-'));
  const graph = join(scratch, 'graphify-out', 'graph.json');
  try {
    execFileSync('graphify', ['extract', '.', '--code-only', '--force', '--out', scratch], { stdio: 'inherit' });
    execFileSync('graphify', ['cluster-only', '.', '--no-label', '--graph', graph], { stdio: 'inherit' });
    execFileSync(process.execPath, ['scripts/verify-code-map.mjs', graph], { stdio: 'inherit' });
    if (mappedCommit(graph) !== head) {
      throw new Error('Graphify output must identify the checked-out source revision.');
    }
    mkdirSync('graphify-out', { recursive: true });
    for (const file of files) {
      const generated = join(scratch, file);
      if (existsSync(generated)) copyFileSync(generated, file);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function refresh(head) {
  if (!refreshNeeded(mappedCommit(), head)) {
    console.log('The tracked Graphify map covers the current source.');
    return false;
  }

  rebuildMap(head);
  const paths = changedPaths('HEAD');
  if (!mapOnly(paths)) {
    throw new Error('Graphify output must be confined to tracked map files. Commit the initial map before enabling automatic refresh.');
  }
  return true;
}

if (require.main === module) {
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const checking = process.argv[2] === '--check';
  const building = process.argv[2] === '--build';
  if (building) rebuildMap(head);
  const result = building || (checking ? refreshNeeded(mappedCommit(), head) : refresh(head));
  const output = (checking ? 'needed=' : 'changed=') + result + '\n';
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
  else process.stdout.write(output);
}

module.exports = { refreshNeeded, rebuildMap };
