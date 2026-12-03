import { execFileSync } from 'node:child_process';
import sharp from 'sharp';

export async function readStarterAssets(repo: string, base: string, paths: string[]) {
  const entries = [];
  for (const path of paths) {
    const object = base + ':' + path;
    const blob = execFileSync('git', ['-C', repo, 'rev-parse', '--verify', object], { encoding: 'utf8' }).trim();
    const bytes = execFileSync('git', ['-C', repo, 'cat-file', 'blob', blob], { maxBuffer: 16 * 1024 * 1024 });
    const { width, height, format } = await sharp(bytes).metadata();
    if (!width || !height || !format) throw new Error('Could not measure starter image ' + path);
    entries.push({ path, url: '/' + path.slice('public/'.length), blob, width, height, format });
  }
  return entries;
}
