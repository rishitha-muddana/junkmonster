// Makes the versions you double-click. Each has the game and Node.js inside, so
// there is nothing else to install.
//
//   node scripts/build.js windows   ->  dist/JunkMonster.exe
//   node scripts/build.js mac       ->  dist/Junk Monster.app   (only on a Mac)
//
// The Windows one uses the Node.js that runs this script, or the node.exe in NODE_EXE.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION } from '../src/version.js';

const home = join(dirname(fileURLToPath(import.meta.url)), '..'), dist = join(home, 'dist');
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit', cwd: dist });
mkdirSync(dist, { recursive: true });

await build({
  stdin: { contents: "import { main } from './src/main.js'; main(process.argv.slice(2), { app: true });", resolveDir: home },
  outfile: join(dist, 'junkmonster.cjs'), bundle: true, platform: 'node', target: 'node18', format: 'cjs', legalComments: 'none',
});

const target = process.argv[2];
if (target === 'windows') await windows();
else if (target === 'mac') mac();
else throw new Error('Say "windows" or "mac"');

async function windows() {
  const { inject } = await import('postject'), { NtExecutable, NtExecutableResource, Data, Resource } = await import('resedit');
  writeFileSync(join(dist, 'sea.json'), JSON.stringify({ main: 'junkmonster.cjs', output: 'sea.blob', disableExperimentalSEAWarning: true }));
  run(process.execPath, ['--experimental-sea-config', 'sea.json']);
  const out = join(dist, 'JunkMonster.exe');
  writeFileSync(out, readFileSync(process.env.NODE_EXE || process.execPath));
  await inject(out, 'NODE_SEA_BLOB', readFileSync(join(dist, 'sea.blob')), { sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2' });

  // The icon, and the name that Windows shows for the file
  const exe = NtExecutable.from(readFileSync(out), { ignoreCert: true }), all = NtExecutableResource.from(exe);
  const icons = Data.IconFile.from(readFileSync(join(home, 'assets/icon.ico'))).icons.map((icon) => icon.data);
  for (const group of Resource.IconGroupEntry.fromEntries(all.entries)) Resource.IconGroupEntry.replaceIconsForResource(all.entries, group.id, group.lang, icons);
  const [about] = Resource.VersionInfo.fromEntries(all.entries), language = { lang: 1033, codepage: 1200 };
  about.setFileVersion(`${VERSION}.0`);
  about.setProductVersion(`${VERSION}.0`);
  about.removeStringValue(language, 'InternalName');
  about.setStringValues(language, {
    ProductName: 'Junk Monster', FileDescription: 'Junk Monster', CompanyName: 'Rishitha Muddana', OriginalFilename: 'JunkMonster.exe',
    LegalCopyright: 'Copyright Rishitha Muddana. MIT license. Includes Node.js, copyright Node.js contributors, MIT license.',
  });
  about.outputToResourceEntries(all.entries);
  all.outputResource(exe);
  writeFileSync(out, Buffer.from(exe.generate()));
  console.log('Made dist/JunkMonster.exe');
}

function mac() {
  // NODE_ARM64 and NODE_X64 are the node programs from nodejs.org, which stay exactly as they are.
  const app = join(dist, 'Junk Monster.app/Contents'), resources = join(app, 'Resources');
  for (const folder of ['MacOS', 'Resources']) mkdirSync(join(app, folder), { recursive: true });
  for (const [name, from] of [['node-arm64', process.env.NODE_ARM64], ['node-x64', process.env.NODE_X64]]) {
    copyFileSync(resolve(from), join(resources, name));
    chmodSync(join(resources, name), 0o755);
  }
  copyFileSync(join(dist, 'junkmonster.cjs'), join(resources, 'junkmonster.cjs'));
  copyFileSync(join(home, 'assets/icon.icns'), join(resources, 'icon.icns'));
  copyFileSync(join(home, 'LICENSE'), join(resources, 'LICENSE'));
  writeFileSync(join(app, 'Info.plist'), readFileSync(join(home, 'scripts/mac/Info.plist'), 'utf8').replaceAll('VERSION', VERSION));
  run('clang', ['-O2', '-Wall', '-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=11.0', '-o', join(app, 'MacOS/JunkMonster'), join(home, 'scripts/mac/launcher.c')]);
  run('codesign', ['--force', '--sign', '-', join(dist, 'Junk Monster.app')]); // only a seal, not an Apple signature
  run('codesign', ['--verify', '--strict', '--verbose', join(dist, 'Junk Monster.app')]);
  run('ditto', ['-c', '-k', '--keepParent', 'Junk Monster.app', 'JunkMonster-Mac.zip']);
  console.log('Made dist/JunkMonster-Mac.zip');
}
