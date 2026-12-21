import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { execFileSync } from 'node:child_process';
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

test('stray *.tmp (e.g. state/tcbs-token.enc.tmp) is not pushed to the data branch', async () => {
  const g = await makeFakeGit();
  try {
    const src = g.tmp('src');
    put(src, 'state/tcbs-token.enc', 'tok-A');
    put(src, 'state/tcbs-token.enc.tmp', 'partial');
    await pushData({ repoDir: g.repoDir, srcDir: src, message: 'm', sleep: noSleep() });
    assert.equal(g.show('state/tcbs-token.enc'), 'tok-A');
    const dest = g.tmp('dest');
    assert.equal(await readDataBranch({ repoDir: g.repoDir, dest }), true);
    assert.ok(existsSync(join(dest, 'state/tcbs-token.enc')));
    assert.ok(!existsSync(join(dest, 'state/tcbs-token.enc.tmp')));
  } finally { g.cleanup(); }
});

test('push failing twice then succeeding retries with 2s/4s waits', async () => {
  const g = await makeFakeGit();
  try {
    const src = g.tmp('src');
    put(src, 'state/tcbs-token.enc', 'x');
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
    put(src, 'state/tcbs-token.enc', 'x');
    g.failNextPushes(99);
    const sleep = noSleep();
    await assert.rejects(pushData({ repoDir: g.repoDir, srcDir: src, message: 'm', sleep }));
    assert.deepEqual(sleep.waits, [2000, 4000, 8000, 16000]);
    assert.equal(g.commitCount(), 0);
  } finally { g.cleanup(); }
});

test('pushData refuses a srcDir without the token and leaves data branch untouched', async () => {
  const g = await makeFakeGit();
  try {
    const good = g.tmp('src');
    put(good, 'state/tcbs-token.enc', 'tok-keep');
    await pushData({ repoDir: g.repoDir, srcDir: good, message: 'm', sleep: noSleep() });
    const bad = g.tmp('bad');
    put(bad, 'manifest.json', '{}');
    await assert.rejects(pushData({ repoDir: g.repoDir, srcDir: bad, message: 'm', sleep: noSleep() }), /tcbs-token\.enc/);
    const empty = g.tmp('empty');
    put(empty, 'state/tcbs-token.enc', '');
    await assert.rejects(pushData({ repoDir: g.repoDir, srcDir: empty, message: 'm', sleep: noSleep() }), /tcbs-token\.enc/);
    assert.equal(g.show('state/tcbs-token.enc'), 'tok-keep');
    assert.equal(g.commitCount(), 1);
  } finally { g.cleanup(); }
});

test('failing push error message contains no URL or path', async () => {
  const g = await makeFakeGit();
  try {
    const src = g.tmp('src');
    put(src, 'state/tcbs-token.enc', 'x');
    g.failNextPushes(99);
    await assert.rejects(pushData({ repoDir: g.repoDir, srcDir: src, message: 'm', retries: 0, sleep: noSleep() }), (e) => {
      assert.match(e.message, /^git push failed \(exit \d+\)/);
      assert.doesNotMatch(e.message, /:\/\/|origin\.git|fake-git-/);
      assert.equal(e.cause, undefined);
      assert.ok(!Object.keys(e).some((k) => /stderr|stdout|cmd/i.test(k)), Object.keys(e).join());
      assert.doesNotMatch(inspect(e).replace(/file:\/\/\S+/g, ''), /:\/\/|origin\.git|fake-git-/);
      return true;
    });
  } finally { g.cleanup(); }
});

test('readDataBranch rethrows fetch errors other than a missing ref', async () => {
  const g = await makeFakeGit();
  try {
    execFileSync('git', ['remote', 'set-url', 'origin', join(g.tmp('nope'), 'missing.git')], { cwd: g.repoDir });
    await assert.rejects(readDataBranch({ repoDir: g.repoDir, dest: g.tmp('dest') }), /^Error: git fetch failed/);
  } finally { g.cleanup(); }
});

test('credentials embedded in the remote URL never appear in error message or inspect output', async () => {
  const g = await makeFakeGit();
  try {
    execFileSync('git', ['remote', 'set-url', 'origin', 'https://user:FAKE_SECRET@127.0.0.1:1/x.git'], { cwd: g.repoDir });
    const src = g.tmp('src');
    put(src, 'state/tcbs-token.enc', 'x');
    // Start each call only when its turn comes: creating both promises up front let the second reject
    // before a handler was attached (unhandledRejection under load) and ran two git processes on one repo.
    const calls = [
      () => readDataBranch({ repoDir: g.repoDir, dest: g.tmp('dest') }),
      () => pushData({ repoDir: g.repoDir, srcDir: src, message: 'm', retries: 0, sleep: noSleep() }),
    ];
    for (const call of calls) {
      await assert.rejects(call(), (e) => {
        assert.doesNotMatch(e.message, /FAKE_SECRET/);
        assert.doesNotMatch(inspect(e), /FAKE_SECRET|user:/);
        assert.ok(!Object.keys(e).some((k) => /stderr|stdout|cmd/i.test(k)));
        return true;
      });
    }
  } finally { g.cleanup(); }
});

test('token path being a directory is refused', async () => {
  const g = await makeFakeGit();
  try {
    const src = g.tmp('src');
    mkdirSync(join(src, 'state/tcbs-token.enc'), { recursive: true });
    await assert.rejects(pushData({ repoDir: g.repoDir, srcDir: src, message: 'm', sleep: noSleep() }), /tcbs-token\.enc/);
  } finally { g.cleanup(); }
});
