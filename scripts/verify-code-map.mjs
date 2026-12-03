import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { isBuiltin } from 'node:module';
import { isCodeSource } from './graphify/map-files.cjs';

const graph = JSON.parse(readFileSync(process.argv[2] ?? 'graphify-out/graph.json', 'utf8'));
if (!graph.nodes.length) throw new Error('Empty code graph');
const tracked = new Set(execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean));
const checkSource = (file) => {
  if (!isCodeSource(file) || !tracked.has(file))
    throw new Error('Unexpected code-map source ' + file);
};
for (const edge of graph.links) checkSource(edge.source_file);
for (const node of graph.nodes) {
  const path = node.source_file;
  if (path === '' && node.external === true) continue;
  // Imported packages are graph vertices, but their files are outside the corpus.
  if (typeof path === 'string' && node.type === 'module' && node.label === path
    && (isBuiltin(path) || /^(?:@[a-z0-9-]+\/)?[a-z0-9][a-z0-9-]*$/.test(path))) continue;
  // Graphify emits SQL namespace references as a symbol without a file of its own.
  if (path === '' && node.id === 'lattice') {
    const references = graph.links.filter((edge) => edge.source === node.id || edge.target === node.id);
    if (references.length && references.every((edge) => edge.source_file === 'packages/storage/schema.sql')) continue;
  }
  checkSource(path);
}
if (!graph.links.some(edge => edge.source_file === 'packages/storage/schema.sql'))
  throw new Error('Graphify SQL relationships are missing. Install graphifyy[sql].');
console.log('Verified ' + graph.nodes.length + ' nodes in the public source corpus.');
