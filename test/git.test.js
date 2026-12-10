const assert = require('assert');
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { GitRepo } = require('../src/git');
const E = require('../media/engine');

// bash needs forward slashes, git reports them too
const posix = (p) => p.split(path.sep).join('/');
const script = posix(path.join(__dirname, 'make-conflicts.sh'));

(async () => {
  const dir = posix(path.join(fs.realpathSync.native(os.tmpdir()), 'ms-test-' + Date.now()));
  cp.execSync(`bash "${script}" "${dir}"`, { stdio: 'pipe' });
  const repo = await GitRepo.open(path.join(dir, 'src'));
  assert.strictEqual(repo.root, dir);
  assert.strictEqual(repo.operation(), 'merge');
  const labels = await repo.labels();
  assert.strictEqual(labels.ours, 'main');
  assert.strictEqual(labels.theirs, 'feature');
  const list = await repo.conflicts();
  const by = Object.fromEntries(list.map((c) => [c.path, c]));
  console.log(list.map((c) => `${c.path.padEnd(22)} ${c.yours.padEnd(9)} ${c.theirs.padEnd(9)} ${c.kind}`).join('\n'));
  assert.strictEqual(by['assets/logo.png'].binary, true);
  assert.strictEqual(by['src/constants.js'].kind, 'both-added');
  assert.strictEqual(by['src/legacy-helper.js'].kind, 'deleted-by-them');
  assert.strictEqual(by['src/old-api.js'].kind, 'deleted-by-us');
  assert.strictEqual(by['src/routes.js'].mergeable, true);

  // merge every mergeable text file through the engine
  for (const c of list.filter((x) => x.mergeable)) {
    const t = await repo.loadTexts(c.path);
    const m = E.createModel({ base: t.base, left: t.ours, right: t.theirs });
    E.applyNonConflicting(m, 'all');
    E.resolveSimple(m);
    for (const ch of m.chunks) if (ch.type === 'conflict' && !E.isResolved(ch)) { E.apply(m, ch.id, 'left'); E.apply(m, ch.id, 'right'); }
    assert.deepStrictEqual(E.stats(m), { changes: 0, conflicts: 0 }, c.path);
    await repo.saveResult(c.path, E.resultText(m), t.bom);
  }
  // whitespace file keeps CRLF from ours
  assert(fs.readFileSync(path.join(dir, 'data/whitespace.txt'), 'utf8').includes('\r\n'));
  // markers.md must not be confused by marker-looking text
  assert(fs.readFileSync(path.join(dir, 'docs/markers.md'), 'utf8').includes('<<<<<<< HEAD'));

  // special cases
  assert.strictEqual(await repo.acceptSide('assets/logo.png', 'theirs'), 'kept');
  assert(fs.readFileSync(path.join(dir, 'assets/logo.png')).toString('latin1').includes('FEATUREIMAGE'));
  assert.strictEqual(await repo.acceptSide('src/legacy-helper.js', 'theirs'), 'deleted');
  assert(!fs.existsSync(path.join(dir, 'src/legacy-helper.js')));
  assert.strictEqual(await repo.acceptSide('src/old-api.js', 'theirs'), 'kept');
  for (const c of await repo.conflicts()) await repo.acceptSide(c.path, 'ours');
  assert.strictEqual((await repo.conflicts()).length, 0);
  // calculator.js executable bit came from theirs only; ours kept non-exec -> fine either way
  await repo.finish();
  assert.strictEqual(repo.operation(), null);
  const log = cp.execSync('git log --oneline -1', { cwd: dir }).toString();
  assert(/merge feature/.test(log), log);

  // abort path
  cp.execSync(`bash "${script}" "${dir}2"`, { stdio: 'pipe' });
  const r2 = await GitRepo.open(dir + '2');
  await r2.abort();
  assert.strictEqual(r2.operation(), null);
  console.log('git: all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });

// regression: exec bit from the other side, and stash-pop labels
(async () => {
  const sh = (c, cwd) => cp.execSync(c, { cwd, stdio: 'pipe', shell: 'bash' }).toString();
  const d = path.join(os.tmpdir(), 'ms-mode-' + Date.now());
  fs.mkdirSync(d);
  sh(`git init -q -b main && git config user.email a@b && git config user.name a && printf 'a\\nb\\nc\\n' > f.sh && git add . && git commit -qm base && git checkout -qb feat && printf 'a\\nB\\nc\\n' > f.sh && chmod +x f.sh && git add f.sh && git update-index --chmod=+x f.sh && git commit -qm feat && git checkout -q main && printf 'A\\nb\\nc\\n' > f.sh && git commit -qam main; git merge feat >/dev/null 2>&1 || true`, d);
  const r = await GitRepo.open(d);
  await r.saveResult('f.sh', 'A\nB\nc\n', false);
  assert(/^100755/.test(sh('git ls-files -s f.sh', d)), 'exec bit from theirs kept');

  const s = path.join(os.tmpdir(), 'ms-stash-' + Date.now());
  fs.mkdirSync(s);
  sh(`git init -q -b main && git config user.email a@b && git config user.name a && echo 1 > x && git add . && git commit -qm b && echo 2 > x && git stash -q && echo 3 > x && git commit -qam c && (git stash pop >/dev/null 2>&1 || true)`, s);
  const rs = await GitRepo.open(s);
  assert.strictEqual(rs.operation(), null);
  assert.strictEqual((await rs.labels()).theirs, 'Stashed changes');
  assert.strictEqual(await rs.finish(), '');
  assert.strictEqual(sh('git log --oneline', s).trim().split('\n').length, 2, 'no commit created');
  console.log('git: regression tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
