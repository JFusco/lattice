import { readFileSync } from 'node:fs';
const graph = JSON.parse(readFileSync('graphify-out/graph.json', 'utf8'));
if (!graph.nodes.length) throw new Error('Empty code graph');
for (const node of graph.nodes) {
  const path = node.source_file;
  // Graphify emits SQL namespace references as a symbol without a file of its own.
  if (path === '' && node.id === 'lattice') {
    const references = graph.links.filter((edge) => edge.source === node.id || edge.target === node.id);
    if (references.length && references.every((edge) => edge.source_file === 'packages/storage/schema.sql')) continue;
  }
  if (
    typeof path !== 'string' ||
    !/^(apps|packages)\//.test(path) ||
    /(?:node_modules|\.env|\.next|storybook-static|private-run|templates)\//.test(path)
  )
    throw new Error('Unexpected code-map source ' + path);
}
console.log('Verified ' + graph.nodes.length + ' nodes in the public source corpus.');
