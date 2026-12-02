import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { killTree, spawnAgentProcess } from '../process-utils.mjs';
import { AcpClient } from '../acp-client.mjs';

test('Windows tree termination stops a wrapper and its child', { skip: process.platform !== 'win32', timeout: 15000 }, async (t) => {
  const script = `const {spawn}=require('node:child_process');
    const child=spawn(process.execPath,['-e','setInterval(() => {}, 1000)'],{stdio:'ignore',windowsHide:true});
    process.stdout.write(String(child.pid)+'\\n');
    setInterval(() => {}, 1000);`;
  const wrapper = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  let descendant;
  t.after(() => {
    if (wrapper.exitCode === null && wrapper.signalCode === null) killTree(wrapper);
    if (descendant) { try { process.kill(descendant); } catch {} }
  });
  const [chunk] = await once(wrapper.stdout, 'data');
  descendant = Number(String(chunk).trim());
  assert.ok(Number.isInteger(descendant) && descendant > 0);
  process.kill(descendant, 0);
  killTree(wrapper);
  const deadline = Date.now() + 5000;
  let alive = true;
  while (Date.now() < deadline) {
    try { process.kill(descendant, 0); } catch (error) {
      if (error.code === 'ESRCH') { alive = false; break; }
      throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(alive, false, 'the descendant must have exited');
  descendant = null;
});

test('Linux termination stops an adapter and its ordinary descendants', { skip: process.platform !== 'linux', timeout: 15000 }, async (t) => {
  const marker = `AGENTHUB_OWNED_TREE_${process.pid}`;
  const grandchildCode = `/* ${marker} */ setInterval(() => {}, 1000)`;
  const childCode = `const {spawn}=require('node:child_process');
    const child=spawn(process.execPath,['-e',${JSON.stringify(grandchildCode)}],{stdio:'ignore'});
    console.log(JSON.stringify({grandchild:child.pid})); setInterval(() => {},1000);`;
  const wrapperCode = `const {spawn}=require('node:child_process');
    const child=spawn(process.execPath,['-e',${JSON.stringify(childCode)}],{stdio:['ignore','pipe','ignore']});
    child.stdout.pipe(process.stdout); setInterval(() => {},1000);`;
  const wrapper = spawnAgentProcess({ command: process.execPath, args: ['-e', wrapperCode], cwd: process.cwd() });
  let grandchild;
  t.after(() => {
    if (wrapper.exitCode === null && wrapper.signalCode === null) killTree(wrapper);
    if (grandchild) {
      try {
        if (readFileSync(`/proc/${grandchild}/cmdline`, 'utf8').includes(marker)) process.kill(grandchild, 'SIGTERM');
      } catch {}
    }
  });
  const [data] = await once(wrapper.stdout, 'data');
  grandchild = JSON.parse(String(data).trim()).grandchild;
  assert.ok(Number.isInteger(grandchild) && grandchild > 0);
  killTree(wrapper);
  const deadline = Date.now() + 5000;
  let alive = true;
  while (Date.now() < deadline) {
    try {
      const stat = readFileSync(`/proc/${grandchild}/stat`, 'utf8');
      if (stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) === 'Z') { alive = false; break; }
    } catch (error) {
      if (error.code === 'ENOENT') { alive = false; break; }
      throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(alive, false, 'the ordinary descendant must have exited');
  grandchild = null;
});

test('Linux ACP close stops a descendant even if its wrapper exits first', { skip: process.platform !== 'linux', timeout: 15000 }, async (t) => {
  const marker = `AGENTHUB_CLOSE_TREE_${process.pid}`;
  const childCode = `/* ${marker} */ process.on('SIGTERM',()=>{}); process.stdout.write('ready'); setInterval(() => {}, 1000)`;
  const script = `const {spawn}=require('node:child_process');
    const child=spawn(process.execPath,['-e',${JSON.stringify(childCode)}],{stdio:['ignore','pipe','ignore']});
    child.stdout.once('data',()=>console.error('child:'+child.pid));
    process.stdin.resume(); process.stdin.on('end',()=>process.exit(0));`;
  let resolvePid;
  const pidReady = new Promise((resolve) => { resolvePid = resolve; });
  const client = new AcpClient({ command: process.execPath, args: ['-e', script], onStderr: (line) => {
    const match = /^child:(\d+)$/.exec(line);
    if (match) resolvePid(Number(match[1]));
  } });
  let pid;
  t.after(() => {
    if (pid) {
      try { if (readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(marker)) process.kill(pid, 'SIGKILL'); } catch {}
    }
  });
  client.start();
  pid = await pidReady;
  await client.close({ terminateDescendants: true });
  const deadline = Date.now() + 5000;
  let alive = true;
  while (Date.now() < deadline) {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
      if (stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) === 'Z') { alive = false; break; }
    } catch (error) {
      if (error.code === 'ENOENT') { alive = false; break; }
      throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(alive, false, 'the descendant must not outlive ACP close');
  pid = null;
});

test('normal Linux ACP close leaves a requested background child running', { skip: process.platform !== 'linux', timeout: 15000 }, async (t) => {
  const marker = `AGENTHUB_NORMAL_CLOSE_${process.pid}`;
  const childCode = `/* ${marker} */ setInterval(() => {}, 1000)`;
  const script = `const {spawn}=require('node:child_process');
    const child=spawn(process.execPath,['-e',${JSON.stringify(childCode)}],{stdio:'ignore'});
    console.error('child:'+child.pid); process.stdin.resume(); process.stdin.on('end',()=>process.exit(0));`;
  let resolvePid;
  const pidReady = new Promise((resolve) => { resolvePid = resolve; });
  const client = new AcpClient({ command: process.execPath, args: ['-e', script], onStderr: (line) => {
    const match = /^child:(\d+)$/.exec(line);
    if (match) resolvePid(Number(match[1]));
  } });
  let pid;
  t.after(() => {
    if (pid) {
      try { if (readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(marker)) process.kill(pid, 'SIGKILL'); } catch {}
    }
  });
  client.start();
  pid = await pidReady;
  await client.close();
  assert.ok(readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(marker));
});
