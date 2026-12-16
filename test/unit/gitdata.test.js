import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { readDataBranch, pushData } from '../../scanner/gitdata.mjs';
import { makeFakeGit } from '../helpers/fake-git.mjs';

const put = (dir, rel, text) => { mkdirSync(join(dir, rel, '..'), { recursive: true }); writeFileSync(join(dir, rel), text); };
const noSleep = () => { const waits = []; const fn = async (ms) => { waits.push(ms); }; fn.waits = waits; return fn; };

test('readDataBranch returns false when origin has no data branch', async () => {
  const g = await makeFakeGit();
  try {
    assert.equal(await readDataBranch({ repoDir: g.repoDir, dest: g.tmp('dest') }), false);
  } finally { g.cleanup(); }
});

test('first push creates data branch with one commit by the bot; second push stays one orphan commit', async () => {
  const g = await makeFakeGit();
  try {
    const src = g.tmp('src');
    put(src, 'manifest.json', '{"v":1}');
    put(src, 'state/tcbs-token.enc', 'tok1');
    await pushData({ repoDir: g.repoDir, srcDir: src, message: 'scan 1', sleep: noSleep() });
    assert.equal(g.commitCount(), 1);
    assert.match(g.author(), /^github-actions\[bot\] </);
    put(src, 'manifest.json', '{"v":2}');
    await pushData({ repoDir: g.repoDir, srcDir: src, message: 'scan 2', sleep: noSleep() });
    assert.equal(g.commitCount(), 1);
    assert.equal(g.show('manifest.json'), '{"v":2}');
  } finally { g.cleanup(); }
});

test('token-only push then full push keeps the latest state/tcbs-token.enc; read round-trips', async () => {
  const g = await makeFakeGit();
  try {
    const src = g.tmp('src');
    put(src, 'state/tcbs-token.enc', 'tok-A');
    await pushData({ repoDir: g.repoDir, srcDir: src, message: 'token', sleep: noSleep() });
    put(src, 'state/tcbs-token.enc', 'tok-B');
    put(src, 'a.bin', 'AAA');
    put(src, 'manifest.json', '{}');
    await pushData({ repoDir: g.repoDir, srcDir: src, message: 'full', sleep: noSleep() });
    assert.equal(g.show('state/tcbs-token.enc'), 'tok-B');
    const dest = g.tmp('dest');
    assert.equal(await readDataBranch({ repoDir: g.repoDir, dest }), true);
    assert.equal(readFileSync(join(dest, 'state/tcbs-token.enc'), 'utf8'), 'tok-B');
    assert.equal(readFileSync(join(dest, 'a.bin'), 'utf8'), 'AAA');
    assert.ok(existsSync(join(dest, 'manifest.json')));
  } finally { g.cleanup(); }
});

test('push failing twice then succeeding retries with 2s/4s waits', async () => {
  const g = await makeFakeGit();
  try {
    const src = g.tmp('src');
    put(src, 'manifest.json', '{}');
    g.failNextPushes(2);
    const sleep = noSleep();
    await pushData({ repoDir: g.repoDir, srcDir: src, message: 'm', sleep });
    assert.deepEqual(sleep.waits, [2000, 4000]);
    assert.equal(g.commitCount(), 1);
  } finally { g.cleanup(); }
});

test('push failing every time throws after 4 retries (2/4/8/16 s)', async () => {
  const g = await makeFakeGit();
  try {
    const src = g.tmp('src');
    put(src, 'manifest.json', '{}');
    g.failNextPushes(99);
    const sleep = noSleep();
    await assert.rejects(pushData({ repoDir: g.repoDir, srcDir: src, message: 'm', sleep }));
    assert.deepEqual(sleep.waits, [2000, 4000, 8000, 16000]);
    assert.equal(g.commitCount(), 0);
  } finally { g.cleanup(); }
});
