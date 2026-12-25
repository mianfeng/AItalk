import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build, resolveConfig } from 'vite';

// Exercise the real build with disposable values, even on machines without keys.
const markers = ['API_KEY', 'DEEPSEEK_API_KEY'].map(name => {
  const marker = `aitalk-test-${randomUUID()}`;
  process.env[name] = marker;
  return marker;
});

function checkForMarkers(content, location) {
  if (markers.some(marker => content.includes(marker))) {
    throw new Error(`Model credential injected into ${location}`);
  }
}

await build();
for (const file of await readdir('dist', { recursive: true, withFileTypes: true })) {
  if (!file.isFile()) continue;
  const path = join(file.parentPath, file.name);
  checkForMarkers(await readFile(path), path);
}

// Vite sets NODE_ENV during config resolution. Keep that out of the build.
process.env.NODE_ENV = 'development';
const dev = await resolveConfig({}, 'serve');
checkForMarkers(JSON.stringify([dev.define, dev.env]), 'Vite dev configuration');
console.log('Client credential checks passed.');
