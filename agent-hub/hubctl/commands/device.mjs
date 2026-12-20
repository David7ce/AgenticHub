// device.mjs — `hub device`: put a build on a phone and check it came up.
//
// For the director only: it needs adb and a build toolchain, which a sandbox does
// not have. It never touches signing keys; the project says what to build in a
// committed `hub-device.json` at its root:
//
//   {
//     "package": "eduka.music",                       applicationId on the device
//     "build": [".\\gradlew.bat", ":app:assembleRelease", "--console=plain"],
//     "apk": "app/build/outputs/apk/release/app-release.apk",
//     "testCopy": {                                   optional: install beside the store app
//       "suffix": ".test",
//       "file": "app/build.gradle.kts",
//       "find": "applicationId = \"eduka.music\"",
//       "replace": "applicationId = \"eduka.music\"; applicationIdSuffix = \".test\""
//     },
//     "version": {                                    optional: needed for --bump
//       "file": "gradle.properties",
//       "name": "eduka.version=(\\d+)\\.(\\d+)\\.(\\d+)",
//       "code": "eduka.versionCode=(\\d+)"
//     }
//   }
//
// Everything `install` changes in the project (the task's diff, the version bump,
// the test-copy edit) is undone when it ends, whether the build worked or not.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { claimRepo, releaseClaim } from './claim.mjs';

const CONFIG_FILE = 'hub-device.json';
const CLAIM_AGENT = 'hub-device';

export const USAGE = `usage: hubctl device <command>

  doctor                               adb found? which devices are attached
  install --repo DIR [--task ID | --from DIR] [--bump patch|minor] [--no-launch] [--serial S]
                                       build the project (optionally with a task's uncommitted work
                                       applied on top), install it and check it starts; the tree is
                                       restored afterwards. Reads DIR/hub-device.json.
  shot [--out FILE] [--serial S]       screenshot of the phone
  logs [--serial S]                    crash buffer of the phone

A bumped version is only for the install; set the same one when you accept the task.
`;

// ---------- pure helpers ----------

export function parseConfig(text, repo) {
  let cfg;
  try {
    cfg = JSON.parse(text);
  } catch (error) {
    throw new Error(`${join(repo, CONFIG_FILE)} is not valid JSON: ${error.message}`);
  }
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error(`${CONFIG_FILE} must be an object`);
  if (typeof cfg.package !== 'string' || !cfg.package) throw new Error(`${CONFIG_FILE}: "package" is required`);
  if (!Array.isArray(cfg.build) || !cfg.build.length || cfg.build.some((part) => typeof part !== 'string')) {
    throw new Error(`${CONFIG_FILE}: "build" must be a command as a list of strings`);
  }
  if (typeof cfg.apk !== 'string' || !cfg.apk) throw new Error(`${CONFIG_FILE}: "apk" is required`);
  const copy = cfg.testCopy;
  if (copy !== undefined) {
    for (const key of ['suffix', 'file', 'find', 'replace']) {
      if (typeof copy?.[key] !== 'string' || !copy[key]) throw new Error(`${CONFIG_FILE}: testCopy.${key} is required`);
    }
  }
  const version = cfg.version;
  if (version !== undefined) {
    for (const key of ['file', 'name', 'code']) {
      if (typeof version?.[key] !== 'string' || !version[key]) throw new Error(`${CONFIG_FILE}: version.${key} is required`);
    }
  }
  return cfg;
}

/** The text with its version raised; patch: x.y.Z+1, minor: x.Y+1.0; the code always +1. */
export function bumpVersionText(text, version, kind) {
  const nameRe = new RegExp(version.name);
  const codeRe = new RegExp(version.code);
  const name = nameRe.exec(text);
  const code = codeRe.exec(text);
  if (!name || name.length < 4) throw new Error('version.name must match x.y.z with three groups');
  if (!code || code.length < 2) throw new Error('version.code must match the version code in one group');
  const [major, minor, patch] = [name[1], name[2], name[3]].map(Number);
  if (![major, minor, patch].every(Number.isInteger)) throw new Error('the version in the file is not numeric');
  const next = kind === 'minor' ? [major, minor + 1, 0] : [major, minor, patch + 1];
  const nextCode = Number(code[1]) + 1;
  const nextName = next.join('.');
  const replaceGroups = (match, newParts) => {
    // Rebuild the matched text, replacing each captured number in order.
    let cursor = 0;
    let out = '';
    newParts.forEach((value, index) => {
      const group = match[index + 1];
      const at = match[0].indexOf(group, cursor);
      out += match[0].slice(cursor, at) + String(value);
      cursor = at + group.length;
    });
    return out + match[0].slice(cursor);
  };
  let out = text.replace(nameRe, () => replaceGroups(name, next));
  out = out.replace(codeRe, () => replaceGroups(code, [nextCode]));
  return { text: out, version: nextName, code: nextCode };
}

/** The adb output of `dumpsys package` as { versionName, versionCode }. */
export function parsePackageInfo(text) {
  return {
    versionName: /versionName=(\S+)/.exec(text)?.[1] ?? null,
    versionCode: /versionCode=(\d+)/.exec(text)?.[1] ?? null,
  };
}

/** The serial of the one attached device (or the asked one); throws when it is ambiguous. */
export function pickDevice(devicesOutput, wanted = null) {
  const rows = devicesOutput.split(/\r?\n/).slice(1).map((line) => line.trim().split(/\s+/)).filter((row) => row.length >= 2);
  const ready = rows.filter(([, state]) => state === 'device').map(([serial]) => serial);
  if (wanted) {
    if (!ready.includes(wanted)) throw new Error(`device ${wanted} is not attached and authorised (adb devices: ${rows.map((r) => r.join(' ')).join('; ') || 'none'})`);
    return wanted;
  }
  if (!ready.length) {
    const others = rows.map((r) => r.join(' ')).join('; ');
    throw new Error(`no phone ready${others ? ` (adb sees: ${others})` : ''}: connect it, enable USB debugging and accept the prompt`);
  }
  if (ready.length > 1) throw new Error(`several devices attached (${ready.join(', ')}); pass --serial`);
  return ready[0];
}

// ---------- process helpers ----------

export function adbPath(env = process.env) {
  if (env.ADB) return env.ADB;
  if (env.LOCALAPPDATA) {
    const candidate = join(env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
    if (existsSync(candidate)) return candidate;
  }
  return 'adb';
}

export function defaultRun(command, args, { cwd, timeout = 900_000 } = {}) {
  const shell = process.platform === 'win32' && /\.(bat|cmd)$/i.test(command);
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', windowsHide: true, shell, timeout, maxBuffer: 64 * 1024 * 1024 });
  return {
    status: result.error ? -1 : result.status,
    stdout: String(result.stdout ?? ''),
    stderr: String(result.stderr ?? '') + (result.error ? String(result.error.message) : ''),
  };
}

const sleepMs = (ms) => new Promise((done) => setTimeout(done, ms));

function must(result, what) {
  if (result.status !== 0) {
    const tail = `${result.stdout}\n${result.stderr}`.trim().split(/\r?\n/).slice(-12).join('\n');
    throw new Error(`${what} failed (exit ${result.status})${tail ? `:\n${tail}` : ''}`);
  }
  return result;
}

// ---------- the install ----------

/**
 * Build `repo` and install it on the phone. `deps` exists for tests:
 * { run(cmd, args, {cwd}) -> {status, stdout, stderr}, sleep(ms), adb }.
 * Returns { ok, steps, package, versionName, versionCode, pid, crashLines, bumped? }.
 */
export async function installOnDevice(options, deps = {}) {
  const run = deps.run ?? defaultRun;
  const sleep = deps.sleep ?? sleepMs;
  const adb = deps.adb ?? adbPath();
  const repo = resolve(options.repo);
  const steps = [];
  const note = (text) => steps.push(text);

  const configPath = join(repo, CONFIG_FILE);
  if (!existsSync(configPath)) throw new Error(`${configPath} not found: add one (hubctl device --help shows its fields)`);
  const cfg = parseConfig(readFileSync(configPath, 'utf8'), repo);
  if (options.bump && !cfg.version) throw new Error(`--bump needs "version" in ${CONFIG_FILE}`);
  if (options.bump && !['patch', 'minor'].includes(options.bump)) throw new Error('--bump takes patch or minor');

  const serial = pickDevice(must(run(adb, ['devices']), 'adb devices').stdout, options.serial ?? null);
  const adbArgs = (...rest) => ['-s', serial, ...rest];
  note(`device ${serial}`);

  const claim = claimRepo(repo, { agent: CLAIM_AGENT, ...(deps.claimsDir ? { claimsDir: deps.claimsDir } : {}) });
  // The director's own session claims trees it edits; that is not a conflict for its own tool.
  const ownClaim = !claim.ok && claim.holder?.agent === 'claude';
  if (!claim.ok && !ownClaim) {
    throw new Error(`${repo} is claimed by ${claim.holder?.agent ?? 'another agent'}; try again when it releases`);
  }

  const restores = []; // run in reverse order
  let patchFile = null;
  const edits = new Map();
  const edit = (relative, transform) => {
    const path = join(repo, relative);
    if (!edits.has(path)) edits.set(path, readFileSync(path, 'utf8'));
    writeFileSync(path, transform(readFileSync(path, 'utf8')), 'utf8');
  };
  const result = { ok: false, steps, package: cfg.package + (cfg.testCopy?.suffix ?? '') };

  try {
    if (options.from) {
      const from = resolve(options.from);
      must(run('git', ['-C', from, 'add', '-N', '.']), 'git add -N in the task copy');
      const diff = must(run('git', ['-C', from, 'diff', '--binary']), 'git diff in the task copy').stdout;
      if (!diff.trim()) throw new Error(`${from} has no uncommitted changes to install`);
      const dir = mkdtempSync(join(tmpdir(), 'hub-device-'));
      patchFile = join(dir, 'task.patch');
      writeFileSync(patchFile, diff, 'utf8');
      must(run('git', ['-C', repo, 'apply', '--check', patchFile]), 'the task diff does not apply to the main tree');
      must(run('git', ['-C', repo, 'apply', '--whitespace=nowarn', patchFile]), 'git apply');
      restores.push(() => must(run('git', ['-C', repo, 'apply', '--whitespace=nowarn', '-R', patchFile]), 'undo of the task diff'));
      note(`applied the work of ${from}`);
    }
    if (options.bump) {
      let bumped;
      edit(cfg.version.file, (text) => {
        bumped = bumpVersionText(text, cfg.version, options.bump);
        return bumped.text;
      });
      result.bumped = { version: bumped.version, code: bumped.code };
      note(`version ${bumped.version} (${bumped.code}) for this install`);
    }
    if (cfg.testCopy) {
      edit(cfg.testCopy.file, (text) => {
        if (!text.includes(cfg.testCopy.find)) throw new Error(`testCopy.find not found in ${cfg.testCopy.file}`);
        return text.replace(cfg.testCopy.find, () => cfg.testCopy.replace);
      });
      note(`test copy ${result.package}`);
    }

    must(run(cfg.build[0], cfg.build.slice(1), { cwd: repo }), 'the build');
    note('built');
    const apk = join(repo, cfg.apk);
    if (!existsSync(apk) && !deps.run) throw new Error(`the build did not produce ${apk}`);

    must(run(adb, adbArgs('install', '-r', apk)), 'adb install');
    note('installed');
    run(adb, adbArgs('logcat', '-b', 'crash', '-c'));
    if (options.launch !== false) {
      must(run(adb, adbArgs('shell', 'monkey', '-p', result.package, '-c', 'android.intent.category.LAUNCHER', '1')), 'launching the app');
      await sleep(5000);
      const info = parsePackageInfo(must(run(adb, adbArgs('shell', 'dumpsys', 'package', result.package)), 'dumpsys package').stdout);
      result.versionName = info.versionName;
      result.versionCode = info.versionCode;
      result.pid = run(adb, adbArgs('shell', 'pidof', result.package)).stdout.trim() || null;
      const crash = run(adb, adbArgs('logcat', '-b', 'crash', '-d')).stdout.split(/\r?\n/).filter((line) => line.trim());
      result.crashLines = crash.length;
      result.crashHead = crash.slice(0, 8);
      note(result.pid ? `running (pid ${result.pid})` : 'NOT running');
      result.ok = Boolean(result.pid) && crash.length === 0;
    } else {
      result.ok = true;
    }
    return result;
  } finally {
    // Undo in reverse: the text edits first (they sit on top of the diff), then the diff.
    for (const [path, original] of edits) {
      try { writeFileSync(path, original, 'utf8'); } catch (error) { steps.push(`could not restore ${path}: ${error.message}`); }
    }
    for (const undo of restores.reverse()) {
      try { undo(); } catch (error) { steps.push(`could not undo the task diff: ${error.message}`); }
    }
    try { run('git', ['-C', repo, 'update-index', '-q', '--refresh']); } catch {}
    if (patchFile) { try { rmSync(join(patchFile, '..'), { recursive: true, force: true }); } catch {} }
    if (!ownClaim) try { releaseClaim(repo, { agent: CLAIM_AGENT, ...(deps.claimsDir ? { claimsDir: deps.claimsDir } : {}) }); } catch {}
  }
}

// ---------- CLI ----------

function parseArgs(argv) {
  const opts = { launch: true };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) throw new Error(`${arg} needs a value`);
      i += 1;
      return argv[i];
    };
    if (arg === '--repo') opts.repo = value();
    else if (arg === '--from') opts.from = value();
    else if (arg === '--task') opts.task = value();
    else if (arg === '--bump') opts.bump = value();
    else if (arg === '--serial') opts.serial = value();
    else if (arg === '--out') opts.out = value();
    else if (arg === '--no-launch') opts.launch = false;
    else if (arg === '-h' || arg === '--help') opts.help = true;
    else throw new Error(`unknown argument ${arg}`);
  }
  return opts;
}

async function taskWorktree(id) {
  const { openTaskDb, getTask } = await import('../tasks.mjs');
  const { TASKS_DB } = await import('../common.mjs');
  const task = getTask(openTaskDb(TASKS_DB), id);
  if (!task) throw new Error(`no task ${id}`);
  if (!task.worktree) throw new Error(`task ${id} has no worktree on disk (already accepted or cleaned)`);
  return { worktree: task.worktree, repo: task.repo };
}

export async function runDevice(argv) {
  const [sub, ...rest] = argv;
  if (!sub || sub === '-h' || sub === '--help') return process.stdout.write(USAGE);
  const opts = parseArgs(rest);
  if (opts.help) return process.stdout.write(USAGE);
  const adb = adbPath();

  if (sub === 'doctor') {
    const out = defaultRun(adb, ['devices']);
    if (out.status !== 0) throw new Error(`adb not usable (${adb}): ${out.stderr.trim() || out.stdout.trim()}`);
    process.stdout.write(`adb: ${adb}\n${out.stdout}`);
    return;
  }
  if (sub === 'install') {
    if (opts.task) {
      const found = await taskWorktree(opts.task);
      opts.from = opts.from ?? found.worktree;
      opts.repo = opts.repo ?? found.repo;
    }
    if (!opts.repo) throw new Error('install needs --repo DIR (or --task ID)');
    const result = await installOnDevice(opts);
    for (const step of result.steps) process.stdout.write(`  ${step}\n`);
    process.stdout.write(
      `${result.ok ? 'OK' : 'PROBLEM'}  ${result.package}  ${result.versionName ?? '?'} (${result.versionCode ?? '?'})  pid ${result.pid ?? 'none'}  crash lines ${result.crashLines ?? '?'}\n`,
    );
    for (const line of result.crashHead ?? []) process.stdout.write(`    ${line}\n`);
    if (result.bumped) process.stdout.write(`  set ${result.bumped.version} (${result.bumped.code}) when you accept the task\n`);
    if (!result.ok) process.exitCode = 1;
    return;
  }
  const serial = pickDevice(must(defaultRun(adb, ['devices']), 'adb devices').stdout, opts.serial ?? null);
  if (sub === 'logs') {
    process.stdout.write(must(defaultRun(adb, ['-s', serial, 'logcat', '-b', 'crash', '-d']), 'logcat').stdout || '(no crashes)\n');
    return;
  }
  if (sub === 'shot') {
    const out = resolve(opts.out ?? join(tmpdir(), `hub-device-${Date.now()}.png`));
    mkdirSync(join(out, '..'), { recursive: true });
    const result = spawnSync(adb, ['-s', serial, 'exec-out', 'screencap', '-p'], { windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
    if (result.status !== 0 || !result.stdout?.length) throw new Error('screencap failed');
    writeFileSync(out, result.stdout);
    process.stdout.write(`${out}\n`);
    return;
  }
  throw new Error(`unknown device command ${sub}\n${USAGE}`);
}
