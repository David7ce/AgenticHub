#!/usr/bin/env node
// Reference copies of third-party repos in Code-library/: the files of the latest commit, without .git.
//   node clones.mjs               download what changed upstream
//   node clones.mjs add <url>...  add repositories and download them
//   node clones.mjs add --zip <url>...  keep them as <name>.zip instead of a folder
//   node clones.mjs --dry-run     only report what would change
// The list lives in Code-library/clones.json. A copy is replaced only after the new one has
// been downloaded and extracted; on any doubt the old one stays.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '../../..', 'Code-library');
const LIST = join(ROOT, 'clones.json');
/** `{ name, url }` of a repository URL; the name is its folder in Code-library/. */
export function parseRepo(url) {
  const match = /^https:\/\/[\w.-]+(?:\/[\w.-]+){2,}$/.exec(url.replace(/(\.git)?\/?$/, ''));
  const parts = match?.[0].slice('https://'.length).split('/');
  if (!match || parts.some((p) => p === '.' || p === '..')) throw new Error(`not a repository URL: ${url}`);
  return { name: parts.at(-1), url: match[0] };
}

/** A new version with less than half the files looks like a wiped repository. */
export const shrankTooMuch = (before, after) => after === 0 || after < before / 2;

const countFiles = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => !e.isDirectory()).length;

const git = (args) =>
  execFileSync('git', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, // a private or deleted repo must fail, not ask
  });

function latestCommit(url) {
  const out = git(['ls-remote', `${url}.git`, 'HEAD']);
  const sha = out.split(/\s/)[0];
  if (!/^[0-9a-f]{40,}$/.test(sha)) throw new Error('no HEAD commit upstream');
  return sha;
}

/** Rename, waiting while an antivirus or indexer still holds freshly written files. */
async function move(from, to) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return renameSync(from, to);
    } catch (error) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt === 20) throw error;
      await sleep(1000);
    }
  }
}

/** Fetch one commit into a throwaway repository (GitHub and GitLab zips lose nothing this way). */
function fetchCommit(url, sha, dir) {
  git(['init', '--quiet', dir]);
  git(['-C', dir, 'fetch', '--quiet', '--depth', '1', `${url}.git`, sha]);
}

/** Leave only the files of the commit in `dir`; returns how many. */
function checkout(dir) {
  git(['-C', dir, '-c', 'core.autocrlf=false', '-c', 'core.longpaths=true', 'checkout', '--quiet', 'FETCH_HEAD']);
  rmSync(join(dir, '.git'), { recursive: true, force: true, maxRetries: 5 });
  return countFiles(dir);
}

/** Zip the commit, with every file in it; returns how many. */
function zip(dir, name, file) {
  // An author's export-ignore would silently leave files out.
  mkdirSync(join(dir, '.git', 'info'), { recursive: true });
  writeFileSync(join(dir, '.git', 'info', 'attributes'), '* -export-ignore -export-subst\n');
  git(['-C', dir, '-c', 'core.autocrlf=false', 'archive', '--format=zip', `--prefix=${name}/`, '-o', file, 'FETCH_HEAD']);
  // Submodules are listed as commits, not files.
  return git(['-C', dir, 'ls-tree', '-r', '-z', 'FETCH_HEAD']).split('\0').filter((line) => line.split(' ')[1] === 'blob').length;
}

async function update(entry, dryRun) {
  const repo = parseRepo(entry.url);
  const folder = join(ROOT, repo.name);
  const archive = `${folder}.zip`;
  const [target, other] = entry.zip ? [archive, folder] : [folder, archive];
  const sha = latestCommit(repo.url);
  if (sha === entry.sha && existsSync(target)) return 'up to date';
  if (dryRun) return `would download ${sha.slice(0, 7)}`;
  if (existsSync(join(folder, '.git'))) return 'skipped: the folder is a git repository, move it away first';

  // A new name each time: Windows may still hold a folder that was just deleted.
  mkdirSync(ROOT, { recursive: true });
  const tmp = mkdtempSync(join(ROOT, '.tmp-'));
  try {
    const work = join(tmp, repo.name);
    fetchCommit(repo.url, sha, work);
    const fresh = entry.zip ? `${work}.zip` : work;
    const files = entry.zip ? zip(work, repo.name, fresh) : checkout(work);
    if (shrankTooMuch(entry.files ?? 0, files)) return `KEPT the old copy: ${files} files now, ${entry.files} before`;
    const old = join(tmp, 'old');
    if (existsSync(target)) await move(target, old);
    try {
      await move(fresh, target);
    } catch (error) {
      if (existsSync(old)) await move(old, target);
      throw error;
    }
    // The same copy in its previous form, only if this script made it.
    if (entry.sha && existsSync(other)) rmSync(other, { recursive: true, force: true, maxRetries: 5 });
    Object.assign(entry, { sha, date: new Date().toISOString().slice(0, 10), files });
    return `downloaded ${sha.slice(0, 7)}, ${files} files`;
  } finally {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function main(args) {
  const dryRun = args.includes('--dry-run');
  const entries = existsSync(LIST) ? JSON.parse(readFileSync(LIST, 'utf8')) : [];
  if (args[0] === 'add') {
    for (const url of args.slice(1).filter((a) => !a.startsWith('--'))) {
      const repo = parseRepo(url);
      const same = entries.find((e) => parseRepo(e.url).name.toLowerCase() === repo.name.toLowerCase());
      if (same && same.url !== repo.url) throw new Error(`${repo.name} is already taken by ${same.url}`);
      const entry = same ?? { url: repo.url };
      if (!same) entries.push(entry);
      if (args.includes('--zip')) entry.zip = true;
    }
  }
  let failed = 0;
  for (const entry of entries) {
    const { name } = parseRepo(entry.url);
    try {
      console.log(`  ${name}: ${await update(entry, dryRun)}`);
    } catch (error) {
      failed += 1;
      console.log(`  ${name}: FAILED, old copy kept: ${String(error.stderr || error.message).trim().split('\n')[0]}`);
    }
    if (!dryRun) writeFileSync(LIST, `${JSON.stringify(entries, null, 2)}\n`);
  }
  console.log(`Code-library: ${entries.length} repositories, ${failed} failed.`);
  if (failed) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
