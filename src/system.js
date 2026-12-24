// Runs the computer's own small tools. Paths and numbers are never pasted into a script.
import { execFile, spawn } from 'node:child_process';

export const call = (command, args, { env, timeout = 60_000 } = {}) =>
  new Promise((done, fail) =>
    execFile(command, args, { env: { ...process.env, LC_ALL: 'C', ...env }, timeout, maxBuffer: 64 << 20, windowsHide: true }, (error, out, problem) =>
      error ? fail(Object.assign(error, { said: String(problem).trim() })) : done(String(out))));

export const powershell = (script, env, timeout) =>
  call('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.Encoding]::UTF8;${script}`], { env, timeout });

/** Opens the folder with the file picked out. Never opens the file itself. */
export function showInFolder(path, folder) {
  const [command, args, options] =
    process.platform === 'win32' ? ['explorer.exe', [`/select,"${path}"`], { windowsVerbatimArguments: true }]
    : process.platform === 'darwin' ? ['open', ['-R', path], {}]
    : ['xdg-open', [folder], {}];
  return new Promise((done, fail) => {
    const child = spawn(command, args, { ...options, detached: true, stdio: 'ignore' });
    child.on('error', () => fail(new Error("I couldn't open the folder")));
    child.on('spawn', () => (child.unref(), done()));
  });
}
