import { build } from 'esbuild';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const destination = path.join(root, 'dist');
const require = createRequire(import.meta.url);
await rm(destination, { recursive: true, force: true });
await Promise.all(['panel', 'icons', 'fonts'].map((folder) => mkdir(path.join(destination, folder), { recursive: true })));
const shared = { bundle: true, platform: 'browser', target: 'chrome116', minify: true, sourcemap: false, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'info' };
await Promise.all([
  build({ ...shared, entryPoints: [path.join(root, 'src/background.ts')], outfile: path.join(destination, 'background.js'), format: 'esm' }),
  build({ ...shared, entryPoints: [path.join(root, 'src/page/index.ts')], outfile: path.join(destination, 'page.js'), format: 'iife' }),
  build({ ...shared, entryPoints: [path.join(root, 'src/panel/index.tsx')], outfile: path.join(destination, 'panel/index.js'), format: 'esm' }),
  copyFile(path.join(root, 'manifest.json'), path.join(destination, 'manifest.json')),
  ...['index.html', 'styles.css'].map((name) => copyFile(path.join(root, 'src/panel', name), path.join(destination, 'panel', name))),
  ...[16, 32, 48].map((size) => copyFile(path.join(root, '../web/public', `favicon-${size}x${size}.png`), path.join(destination, 'icons', `icon-${size}.png`))),
  copyFile(path.join(root, '../web/public/icon-192.png'), path.join(destination, 'icons/icon-192.png')),
  copyFile(require.resolve('@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2'), path.join(destination, 'fonts/manrope.woff2')),
]);
const fontRoot = path.dirname(require.resolve('@fontsource-variable/manrope/package.json'));
await copyFile(path.join(fontRoot, 'LICENSE'), path.join(destination, 'fonts/LICENSE'));
