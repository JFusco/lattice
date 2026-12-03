'use strict';

const { execFileSync } = require('node:child_process');

const files = new Set([
  'graphify-out/graph.json',
  'graphify-out/graph.html',
  'graphify-out/GRAPH_REPORT.md',
  'graphify-out/.graphify_analysis.json',
  'graphify-out/.graphify_labels.json',
  'graphify-out/.graphify_labels.json.sig',
]);
const mapConfiguration = new Set([
  '.graphifyignore',
  '.gitignore',
  '.github/workflows/graphify-refresh.yml',
  'scripts/graphify/map-files.cjs',
  'scripts/graphify/refresh.cjs',
  'scripts/verify-code-map.mjs',
]);

function changedPaths(range, run = execFileSync) {
  return run('git', ['diff', '--name-only', '--no-renames', '-z', range], { encoding: 'utf8' })
    .split('\0').filter(Boolean);
}

function isCodeSource(file) {
  return typeof file === 'string'
    && /^(apps|packages)\/[^\\]+\.(?:[cm]?[jt]s|[jt]sx|sql)$/.test(file)
    && !/(?:^|\/)\.[^/]+/.test(file)
    && !/(?:^|\/)(?:dist|build|node_modules|fixtures|tests?|__tests__|templates|generated|__generated__|private-run|storybook-static|test-results)\//.test(file)
    && !/\.(?:spec|test|selftest|generated)\./.test(file);
}

function isMapInput(file) {
  return mapConfiguration.has(file) || isCodeSource(file);
}

function mapOnly(paths) {
  return paths.length > 0 && paths.every(file => files.has(file));
}

module.exports = { changedPaths, isCodeSource, isMapInput, mapOnly, files };
