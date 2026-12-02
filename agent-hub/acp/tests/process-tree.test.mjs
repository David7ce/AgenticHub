import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { killTree } from '../process-utils.mjs';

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
