import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import { zipDirectory } from './zip.mjs';
import './build.mjs';

// No Bee connection, key, purchase or upload is performed by this build.
await rm('swarm-dist', { recursive: true, force: true });
await cp('dist', 'swarm-dist', { recursive: true });
const stage = 'work/swarm-package';
await rm(stage, { recursive: true, force: true });
await mkdir(stage, { recursive: true });
await cp('swarm-dist', join(stage, 'website'), { recursive: true });
await cp('SWARM.md', join(stage, 'START_HERE.md'));
const checksums = [];
async function hashDirectory(directory) {
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) await hashDirectory(file);
    else if (entry.isFile()) checksums.push(`${createHash('sha256').update(await readFile(file)).digest('hex')}  ${relative(stage, file).replaceAll('\\', '/')}`);
    else throw new Error('Unexpected non-regular entry in the Swarm release.');
  }
}
await hashDirectory(stage);
await writeFile(join(stage, 'SHA256SUMS.txt'), checksums.join('\n') + '\n');
await writeFile('work/zkstrava-swarm.zip', await zipDirectory(stage));
console.log('Swarm upload folder: swarm-dist/; portable package: work/zkstrava-swarm.zip. No upload or payment was made.');
