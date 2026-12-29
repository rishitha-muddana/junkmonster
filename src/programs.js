// Finds the programs using the most memory, and asks one to close. Never forces it.
import { homedir } from 'node:os';
import { basename } from 'node:path';
import { call, powershell } from './system.js';

const SMALLEST = 50_000_000;

// The desktop, the terminal and the parts that keep the computer running.
const PROTECTED = new Set(
  `systemd init dbus-daemon dbus-broker gnome-shell gnome-session gsd-xsettings plasmashell kwin_x11 kwin_wayland kded5 kded6 ksmserver Xorg Xwayland sway Hyprland
  hyprland i3 xfwm4 xfdesktop xfce4-panel xfce4-session cinnamon mate-panel marco niri river wayfire labwc cosmic-comp cosmic-session cosmic-panel
  budgie-wm budgie-panel budgie-desktop- gnome-session-b openbox awesome bspwm qtile dwm herbstluftwm enlightenment deepin-kwin_x11 lxqt-session
  lxqt-panel lxpanel muffin mutter weston ibus-daemon fcitx5 pipewire pipewire-pulse wireplumber pulseaudio sshd ssh-agent sudo login agetty
  bash zsh fish sh dash tmux screen nu gnome-terminal- gnome-terminal konsole xterm alacritty kitty wezterm-gui ghostty foot tilix terminator xfce4-terminal ptyxis
  containerd dockerd snapd polkitd NetworkManager gdm sddm lightdm
  Terminal iTerm2 iTerm Ghostty Warp WezTerm Alacritty Hyper Finder Dock SystemUIServer loginwindow WindowServer ControlCenter Spotlight
  explorer cmd powershell pwsh WindowsTerminal OpenConsole conhost dwm csrss winlogon lsass services svchost sihost ctfmon ShellExperienceHost StartMenuExperienceHost
  SearchHost TextInputHost ApplicationFrameHost SystemSettings LockApp Taskmgr`.split(/\s+/).map((n) => n.toLowerCase()),
);
const isProtected = (name) => PROTECTED.has(name.toLowerCase());

/** Every process: { pid, parent, memory, started, name }. */
async function processes() {
  const out = await call('ps', ['-axo', 'pid=,ppid=,uid=,rss=,stat=,lstart=,comm=']);
  const all = [];
  for (const line of out.split('\n')) {
    const found = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\w+\s+\w+\s+\d+\s+[\d:]+\s+\d+)\s+(.+?)\s*$/);
    // Z: it has closed, and only its name is still on the list.
    if (found && found[5][0] !== 'Z') all.push({ pid: +found[1], parent: +found[2], uid: +found[3], memory: found[4] * 1024, started: found[6], path: found[7] });
  }
  return all;
}

export function groupPrograms(all, { me = process.getuid?.() ?? 0, self = process.pid, platform = process.platform, home = homedir() } = {}) {
  const byPid = new Map(all.map((p) => [p.pid, p])), ours = new Set();
  for (let p = byPid.get(self); p && !ours.has(p.pid); p = byPid.get(p.parent)) ours.add(p.pid);
  const groups = new Map();
  for (const p of all) {
    if (p.uid !== me || p.pid <= 1 || p.parent === 2 || !p.memory) continue;
    let name = basename(p.path);
    if (platform === 'darwin') {
      // Only real apps, and all their helpers together under the app's name.
      const app = p.path.match(/^(.*?\/Applications)\/(.+?)\.app\//); // the outer one
      if (!app || !(app[1] === '/Applications' || app[1] === `${home}/Applications`)) continue;
      name = basename(app[2]);
    }
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(p);
  }
  const programs = [];
  for (const [name, members] of groups) {
    if (isProtected(name) || members.some((p) => ours.has(p.pid))) continue;
    const pids = new Set(members.map((p) => p.pid));
    const leaders = members.filter((p) => !pids.has(p.parent)).map(({ pid, started }) => ({ pid, started }));
    const memory = members.reduce((sum, p) => sum + p.memory, 0);
    if (memory >= SMALLEST) programs.push({ name, memory, leaders, parts: members.length, started: Math.min(...members.map((p) => Date.parse(p.started))) });
  }
  return programs.sort((a, b) => b.memory - a.memory);
}

// Only programs with a window of their own. Ones run as administrator hide their start time, so they are left out.
const WINDOWS_LIST = `$all=Get-Process; $open=$all|Where-Object{$_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -and $(try{$_.StartTime}catch{$null})};
  @($open|Group-Object ProcessName|ForEach-Object{$n=$_.Name;$g=@($all|Where-Object{$_.ProcessName -eq $n});
  [pscustomobject]@{name=$n;title=($_.Group|Select-Object -First 1).Description;memory=($g|Measure-Object WorkingSet64 -Sum).Sum;parts=$g.Count;
  leaders=@($_.Group|ForEach-Object{[pscustomobject]@{pid=$_.Id;started=$_.StartTime.ToFileTimeUtc().ToString()}});
  started=[DateTimeOffset]::new(($_.Group|Sort-Object StartTime|Select-Object -First 1).StartTime).ToUnixTimeMilliseconds()}})|ConvertTo-Json -Depth 4 -Compress`;

export function readWindowsList(text) {
  const parsed = JSON.parse(text.trim() || '[]'), list = Array.isArray(parsed) ? parsed : [parsed];
  return list
    .filter((p) => p?.name && !isProtected(p.name) && p.memory >= SMALLEST)
    .map((p) => ({ ...p, process: p.name, name: p.title || p.name, leaders: [p.leaders].flat() }))
    .sort((a, b) => b.memory - a.memory);
}

export async function listPrograms() {
  if (process.platform === 'win32') return readWindowsList(await powershell(WINDOWS_LIST));
  return groupPrograms(await processes());
}

/** The leaders that are still the same program. A number can be reused by another one. */
async function stillOpen(program) {
  if (process.platform === 'win32') {
    const now = readWindowsList(await powershell(WINDOWS_LIST)).find((p) => p.process === program.process);
    return program.leaders.filter((l) => now?.leaders.some((n) => n.pid === l.pid && n.started === l.started));
  }
  const now = new Map((await processes()).map((p) => [p.pid, p]));
  return program.leaders.filter((l) => now.get(l.pid)?.started === l.started);
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** Asks the program to close, like clicking its X. It may still ask you to save. */
export async function closeProgram(program, { patience = 6000 } = {}) {
  const open = await stillOpen(program);
  if (!open.length) return 'gone';
  if (process.platform === 'win32') {
    const pids = open.map((l) => Math.trunc(l.pid)).join(',');
    await powershell(`Get-Process -Id ${pids} -ErrorAction SilentlyContinue|ForEach-Object{[void]$_.CloseMainWindow()}`);
  } else if (process.platform === 'darwin') {
    await call('osascript', ['-e', 'on run argv', '-e', 'with timeout of 5 seconds', '-e', 'tell application (item 1 of argv) to quit', '-e', 'end timeout', '-e', 'end run', program.name]).catch(() => {});
  } else
    for (const { pid } of open)
      try {
        process.kill(pid, 'SIGTERM');
      } catch (error) {
        if (error.code === 'EPERM') throw new Error("you aren't allowed to close it");
      }
  for (const end = Date.now() + patience; Date.now() < end; ) {
    await pause(250);
    if (!(await stillOpen(program)).length) return 'closed';
  }
  throw new Error('it is still open. It may be asking you to save something');
}
