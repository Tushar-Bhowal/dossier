import { createRequire } from 'node:module';
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const target = fileURLToPath(new URL('../public/vendor/ocr/', import.meta.url));
const packages = Object.fromEntries(['tesseract.js', 'tesseract.js-core', '@tesseract.js-data/eng'].map((name) => [name, path.dirname(require.resolve(`${name}/package.json`))]));
await Promise.all(['core', 'lang', 'licenses'].map((name) => mkdir(path.join(target, name), { recursive: true })));
await copyFile(path.join(packages['tesseract.js'], 'dist/worker.min.js'), path.join(target, 'worker.min.js'));
await copyFile(path.join(packages['tesseract.js'], 'dist/worker.min.js.LICENSE.txt'), path.join(target, 'worker.min.js.LICENSE.txt'));
for (const name of (await readdir(packages['tesseract.js-core'])).filter((name) => /^tesseract-core.*\.wasm(?:\.js)?$/.test(name))) {
  await copyFile(path.join(packages['tesseract.js-core'], name), path.join(target, 'core', name));
}
await copyFile(path.join(packages['@tesseract.js-data/eng'], '4.0.0/eng.traineddata.gz'), path.join(target, 'lang/eng.traineddata.gz'));
await copyFile(path.join(packages['tesseract.js'], 'LICENSE.md'), path.join(target, 'licenses/tesseract.js-LICENSE.md'));
await copyFile(path.join(packages['tesseract.js-core'], 'LICENSE'), path.join(target, 'licenses/tesseract.js-core-LICENSE'));
await copyFile(path.join(packages['@tesseract.js-data/eng'], 'README.md'), path.join(target, 'licenses/eng-README.md'));
const metadata = await Promise.all(Object.entries(packages).map(async ([name, directory]) => {
  const source = JSON.parse(await readFile(path.join(directory, 'package.json'), 'utf8'));
  return { name, version: source.version, license: source.license, repository: source.repository };
}));
await writeFile(path.join(target, 'licenses/packages.json'), `${JSON.stringify(metadata, null, 2)}\n`);
