#!/usr/bin/env node
// Offline file-link and heading-anchor validation for every Markdown file of the
// repository that git does not ignore. Links to ignored files (private notes,
// generated pages) are skipped: a clean clone does not have them.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve, relative, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const FENCE = /^ *(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ *\1[^\n]*$/gm;

export function documentationFiles(root = ROOT) {
  const listed = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*.md'],
    { cwd: root, encoding: 'utf8', windowsHide: true });
  if (listed.status !== 0) throw new Error(`git ls-files failed in ${root}`);
  const files = new Set(['README.md', 'AGENTS.md'].map((name) => join(root, name)));
  // A file deleted but not yet committed is still listed by git.
  for (const name of listed.stdout.split('\0').filter(Boolean)) {
    if (existsSync(join(root, name))) files.add(join(root, name));
  }
  return [...files].sort();
}

/** GitHub's heading slug: lowercase, drop punctuation, spaces to hyphens, -1/-2 for repeats. */
export function anchorsOf(markdown) {
  const seen = new Map();
  const out = new Set();
  const body = markdown.replace(FENCE, '');
  for (const m of body.matchAll(/^ {0,3}#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/gm)) {
    const base = m[1].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*_]/g, '').toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s/g, '-');
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.add(n ? `${base}-${n}` : base);
  }
  return out;
}

// `path` keeps its trailing slash, so a `folder/` rule matches a folder that is absent.
const isIgnored = (root, path) => spawnSync('git', ['check-ignore', '-q', '--', path],
  { cwd: root, windowsHide: true }).status === 0;

export function checkDocumentation(root = ROOT, files = documentationFiles(root)) {
  const errors = [];
  const anchors = new Map();
  const anchorsIn = (path) => {
    if (!anchors.has(path)) anchors.set(path, anchorsOf(readFileSync(path, 'utf8')));
    return anchors.get(path);
  };
  for (const file of files) {
    const name = relative(root, file).replaceAll('\\', '/');
    if (!existsSync(file)) {
      errors.push(`${name}: file is missing`);
      continue;
    }
    // Do not mistake example links in code blocks for navigation links.
    const text = readFileSync(file, 'utf8').replace(FENCE, '').replace(/`+[^`\n]*`+/g, '');
    for (const match of text.matchAll(/\[[^\]]*\]\((<[^>]+>|[^\s)]+)(?:\s+"[^"]*")?\)/g)) {
      const target = match[1].replace(/^<|>$/g, '');
      if (/^[a-z][\w+.-]*:/i.test(target)) continue;
      let path;
      let anchor;
      try { [path, anchor] = target.split('#').map(decodeURIComponent); }
      catch { errors.push(`${name}: invalid URL ${target}`); continue; }
      const linked = path ? resolve(dirname(file), path) : file;
      if (path && isIgnored(root, path.endsWith('/') ? `${linked}/` : linked)) continue;
      if (!existsSync(linked)) errors.push(`${name}: missing target ${target}`);
      else if (anchor && linked.endsWith('.md') && !anchorsIn(linked).has(anchor)) {
        errors.push(`${name}: missing anchor ${target}`);
      }
    }
  }
  return { files: files.length, errors };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = checkDocumentation();
  if (result.errors.length) {
    process.stderr.write(result.errors.join('\n') + '\n');
    process.exitCode = 1;
  } else {
    process.stdout.write(`ok  documentation links and anchors (${result.files} files)\n`);
  }
}
