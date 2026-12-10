const assert = require('assert');
const E = require('../media/engine.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; } catch (e) { console.error('FAIL', name); throw e; }
}

function lcsLen(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  return dp[a.length][b.length];
}

let seed = 42;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
const randArr = (len, alpha) => Array.from({ length: len }, () => 'abcdefg'[rnd(alpha)]);

test('myers produces a valid LCS', () => {
  for (let t = 0; t < 400; t++) {
    const a = randArr(rnd(25), 4);
    const b = randArr(rnd(25), 4);
    const m = E.matchPairs(a, b);
    let pa = -1, pb = -1;
    for (const [x, y] of m) {
      assert(x > pa && y > pb, 'monotonic');
      assert.strictEqual(a[x], b[y]);
      pa = x; pb = y;
    }
    assert.strictEqual(m.length, lcsLen(a, b), 'optimal');
  }
});

test('chunks reconstruct all three inputs', () => {
  for (let t = 0; t < 400; t++) {
    const base = randArr(rnd(20), 5);
    const mutate = (arr) => {
      const out = arr.slice();
      const ops = rnd(4);
      for (let i = 0; i < ops; i++) {
        const p = rnd(out.length + 1);
        if (rnd(2)) out.splice(p, rnd(3), ...randArr(rnd(3), 7)); else out.splice(p, rnd(2));
      }
      return out;
    };
    const left = mutate(base);
    const right = mutate(base);
    const chunks = E.buildChunks(base, left, right, 'none');
    assert.deepStrictEqual([].concat(...chunks.map((c) => c.base)), base);
    assert.deepStrictEqual([].concat(...chunks.map((c) => c.left)), left);
    assert.deepStrictEqual([].concat(...chunks.map((c) => c.right)), right);
    for (const c of chunks) {
      if (c.type === 'equal') { assert.deepStrictEqual(c.left, c.base); assert.deepStrictEqual(c.right, c.base); }
      if (c.type === 'left') assert.deepStrictEqual(c.right, c.base);
      if (c.type === 'right') assert.deepStrictEqual(c.left, c.base);
    }
    // applying everything non-conflicting + left for conflicts equals git-like merge
    const m = E.createModel({ base: base.join('\n') + '\n', left: left.join('\n') + '\n', right: right.join('\n') + '\n' });
    E.applyNonConflicting(m, 'all');
    if (!m.chunks.some((c) => c.type === 'conflict')) {
      const s = E.stats(m);
      assert.strictEqual(s.changes + s.conflicts, 0);
    }
  }
});

const routesBase = `// routes
app.get('/', home);
app.get('/about', about);
// block start
app.get('/admin', admin);
app.get('/admin/users', adminUsers);
app.get('/admin/settings', adminSettings);
// block end
app.get('/contact', contact);
`;
const routesMain = `// routes
app.get('/', home);
app.get('/about', about);
app.get('/contact', contact);
app.get('/shop', shop);
app.get('/cart', cart);
`;
const routesFeature = `// routes
app.get('/', home);
app.get('/about', about);
// block start
app.get('/admin', admin);
app.get('/admin/users', requireAuth, adminUsers);
app.get('/admin/settings', adminSettings);
// block end
app.get('/contact', contact);
app.get('/blog', blog);
app.get('/blog/:id', blogPost);
`;

test('routes.js gives 2 conflicts like Android Studio', () => {
  const m = E.createModel({ base: routesBase, left: routesMain, right: routesFeature });
  const s = E.stats(m);
  assert.strictEqual(s.conflicts, 2);
  assert.strictEqual(s.changes, 0);
  // result starts as base
  assert.strictEqual(E.resultText(m), routesBase);
});

test('apply + append + ignore flow', () => {
  const m = E.createModel({ base: routesBase, left: routesMain, right: routesFeature });
  const conflicts = m.chunks.filter((c) => c.type === 'conflict');
  // take feature's block, ignore main's deletion
  E.apply(m, conflicts[0].id, 'right');
  E.ignore(m, conflicts[0].id, 'left');
  // second conflict: take main's shop/cart then append blog lines
  E.apply(m, conflicts[1].id, 'left');
  E.apply(m, conflicts[1].id, 'right');
  assert.strictEqual(E.stats(m).conflicts, 0);
  const text = E.resultText(m);
  assert(text.includes("requireAuth"));
  assert(text.includes("/shop") && text.includes("/blog/:id"));
  assert(text.indexOf('/cart') < text.indexOf('/blog'), 'append keeps order');
});

test('magic wand resolves non-overlapping word changes', () => {
  const m = E.createModel({
    base: 'const a = foo(1, 2);\n',
    left: 'const a = bar(1, 2);\n',
    right: 'const a = foo(1, 3);\n',
  });
  assert.strictEqual(E.stats(m).conflicts, 1);
  assert.strictEqual(E.resolveSimple(m), 1);
  assert.strictEqual(E.resultText(m), 'const a = bar(1, 3);\n');
});

test('magic wand refuses real conflicts', () => {
  const m = E.createModel({ base: 'x = 1\n', left: 'x = 2\n', right: 'x = 3\n' });
  assert.strictEqual(E.resolveSimple(m), 0);
});

test('add/add with no base', () => {
  const m = E.createModel({ base: null, left: 'a\nb\n', right: 'a\nc\n' });
  assert.strictEqual(E.resultText(m), 'a\n');
  assert.strictEqual(E.stats(m).conflicts, 1);
});

test('identical change is auto-taken', () => {
  const m = E.createModel({ base: 'a\nb\n', left: 'a\nB\n', right: 'a\nB\n' });
  assert.strictEqual(E.stats(m).conflicts + E.stats(m).changes, 0);
  assert.strictEqual(E.resultText(m), 'a\nB\n');
});

test('CRLF eol preserved from ours, whitespace modes', () => {
  const m = E.createModel({ base: 'first\nsecond\nthird\n', left: 'first\r\nsecond\r\nthird\r\n', right: 'first\n    second\nthird\n' });
  assert.strictEqual(m.eol, '\r\n');
  assert.strictEqual(E.stats(m).changes, 1); // only right changed (line endings are not content)
  E.applyNonConflicting(m, 'all');
  assert.strictEqual(E.resultText(m), 'first\r\n    second\r\nthird\r\n');
  const m2 = E.createModel({ base: 'a\n  b\n', left: 'a\n  b \n', right: 'a\nb\n' }, { wsMode: 'all' });
  assert.strictEqual(E.stats(m2).changes + E.stats(m2).conflicts, 0);
});

test('missing final newline', () => {
  const m = E.createModel({ base: 'h\nk\nf', left: 'h\nk2\nf', right: 'h\nk3\nf\n' });
  E.apply(m, m.chunks.find((c) => c.type === 'conflict').id, 'left');
  E.ignore(m, m.chunks.find((c) => c.type === 'conflict').id, 'right');
  assert.strictEqual(E.resultText(m), 'h\nk2\nf\n'); // theirs added the newline, ours did not touch it
});

test('editing the result routes to the right chunk', () => {
  const m = E.createModel({ base: routesBase, left: routesMain, right: routesFeature });
  const lines = E.resultLines(m);
  lines[5] = lines[5] + ' // edited';
  E.applyEdit(m, lines);
  assert.deepStrictEqual(E.resultLines(m), lines);
  const c = m.chunks.find((x) => x.manual);
  assert(c && c.type === 'conflict');
  // insert a new line at the very top
  const l2 = ['// header'].concat(lines);
  E.applyEdit(m, l2);
  assert.deepStrictEqual(E.resultLines(m), l2);
  // delete across chunks
  const l3 = l2.slice(0, 2).concat(l2.slice(9));
  E.applyEdit(m, l3);
  assert.deepStrictEqual(E.resultLines(m), l3);
});

test('edit fuzz keeps result consistent', () => {
  for (let t = 0; t < 300; t++) {
    const base = randArr(rnd(12) + 1, 4).join('\n') + '\n';
    const m = E.createModel({ base, left: randArr(rnd(12), 4).join('\n') + '\n', right: base });
    let lines = E.resultLines(m);
    for (let k = 0; k < 4; k++) {
      lines = lines.slice();
      const p = rnd(lines.length + 1);
      lines.splice(p, rnd(3), ...randArr(rnd(3), 6).map((x) => x + 'Z'));
      E.applyEdit(m, lines);
      assert.deepStrictEqual(E.resultLines(m), lines);
    }
  }
});

test('word ranges', () => {
  const r = E.wordRanges(["app.get('/admin/users', requireAuth, adminUsers);"], ["app.get('/admin/users', adminUsers);"]);
  const line = "app.get('/admin/users', requireAuth, adminUsers);";
  assert.strictEqual(r[0].length, 1);
  assert(line.slice(r[0][0][0], r[0][0][1]).includes('requireAuth'));
});

test('large file performance', () => {
  const base = Array.from({ length: 20000 }, (_, i) => 'line ' + i);
  const left = base.slice(); const right = base.slice();
  for (let i = 0; i < 300; i++) { left[i * 60] = 'L' + i; right[i * 60 + 30] = 'R' + i; }
  const t0 = Date.now();
  const m = E.createModel({ base: base.join('\n'), left: left.join('\n'), right: right.join('\n') });
  E.applyNonConflicting(m, 'all');
  assert.strictEqual(E.stats(m).changes, 0);
  assert(Date.now() - t0 < 3000, 'fast enough: ' + (Date.now() - t0));
});

console.log(`engine: ${passed} tests passed`);
