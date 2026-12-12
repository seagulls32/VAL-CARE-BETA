import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const sdkPath = 'node_modules/firebase';
const sdkVersion = JSON.parse(await readFile(sdkPath + '/package.json', 'utf8')).version;
const sdkPrefix = 'https://www.gstatic.com/firebasejs/' + sdkVersion + '/';
const html = await readFile('index.html', 'utf8');
if (!html.includes(sdkPrefix)) throw Error('The app and package-lock must use the same Firebase SDK version.');

await mkdir('hosting', { recursive: true });
await copyFile('scripts/sign-out.mjs','hosting/sign-out.mjs');
for (const name of ['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js']) {
  const source = await readFile(sdkPath + '/' + name, 'utf8');
  await writeFile('hosting/' + name, source.replaceAll(sdkPrefix, './'));
}
await writeFile('hosting/index.html', html.replaceAll(sdkPrefix, './'));
