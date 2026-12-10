/*
 * Merge Studio – 3-way merge engine.
 * Pure JS, no dependencies. Works in the webview (window.MergeEngine) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MergeEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- text utils

  /** Split text into lines, remembering EOL style and trailing newline. */
  function splitText(text) {
    if (text === null || text === undefined) {
      return { lines: [], eol: '\n', finalNewline: false, exists: false };
    }
    const crlf = (text.match(/\r\n/g) || []).length;
    const lf = (text.match(/\n/g) || []).length - crlf;
    const eol = crlf > lf ? '\r\n' : '\n';
    if (text.length === 0) return { lines: [], eol, finalNewline: false, exists: true };
    const finalNewline = /\n$/.test(text);
    const body = finalNewline ? text.replace(/\r?\n$/, '') : text;
    return { lines: body.split(/\r?\n/), eol, finalNewline, exists: true };
  }

  const WS_MODES = ['none', 'trim', 'all'];

  function keyFn(mode) {
    if (mode === 'trim') return (s) => s.trim();
    if (mode === 'all') return (s) => s.replace(/\s+/g, '');
    return (s) => s;
  }

  // ---------------------------------------------------------------- Myers diff

  /** Returns matched index pairs [[ai, bi], ...] (monotonic) of a longest common subsequence. */
  function matchPairs(a, b) {
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    let endA = a.length;
    let endB = b.length;
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
    const out = [];
    for (let i = 0; i < start; i++) out.push([i, i]);
    const mid = myers(a.slice(start, endA), b.slice(start, endB));
    for (const [x, y] of mid) out.push([x + start, y + start]);
    for (let i = 0; i < a.length - endA; i++) out.push([endA + i, endB + i]);
    return out;
  }

  function myers(a, b) {
    const n = a.length;
    const m = b.length;
    if (n === 0 || m === 0) return [];
    const max = n + m;
    const off = max + 1;
    const v = new Int32Array(2 * max + 3);
    const trace = [];
    for (let d = 0; d <= max; d++) {
      // store only the window that can be touched at this depth
      trace.push(v.slice(off - d - 1, off + d + 2));
      for (let k = -d; k <= d; k += 2) {
        let x;
        if (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])) x = v[off + k + 1];
        else x = v[off + k - 1] + 1;
        let y = x - k;
        while (x < n && y < m && a[x] === b[y]) { x++; y++; }
        v[off + k] = x;
        if (x >= n && y >= m) return backtrack(trace, n, m);
      }
    }
    return [];
  }

  function backtrack(trace, n, m) {
    let x = n;
    let y = m;
    const out = [];
    for (let d = trace.length - 1; d >= 0; d--) {
      const win = trace[d];
      const get = (k) => win[k + d + 1]; // window starts at off-d-1
      const k = x - y;
      let prevK;
      if (k === -d || (k !== d && get(k - 1) < get(k + 1))) prevK = k + 1;
      else prevK = k - 1;
      const prevX = get(prevK);
      const prevY = prevX - prevK;
      while (x > prevX && y > prevY) { x--; y--; out.push([x, y]); }
      if (d > 0) { x = prevX; y = prevY; }
    }
    return out.reverse();
  }

  // ---------------------------------------------------------------- diff3

  function sameKeys(a, a0, a1, b, b0, b1) {
    if (a1 - a0 !== b1 - b0) return false;
    for (let i = 0; i < a1 - a0; i++) if (a[a0 + i] !== b[b0 + i]) return false;
    return true;
  }

  /**
   * Generic 3-way merge over key arrays.
   * Returns regions: {type, base:[s,e], left:[s,e], right:[s,e]}
   * type: 'equal' | 'left' | 'right' | 'same' | 'conflict'
   */
  function diff3Regions(B, L, R) {
    const mL = new Array(B.length).fill(-1);
    const mR = new Array(B.length).fill(-1);
    for (const [bi, li] of matchPairs(B, L)) mL[bi] = li;
    for (const [bi, ri] of matchPairs(B, R)) mR[bi] = ri;

    const regions = [];
    let b = 0;
    let l = 0;
    let r = 0;
    const pushChange = (b0, b1, l0, l1, r0, r1) => {
      if (b1 === b0 && l1 === l0 && r1 === r0) return;
      const leftChanged = !sameKeys(B, b0, b1, L, l0, l1);
      const rightChanged = !sameKeys(B, b0, b1, R, r0, r1);
      let type;
      if (!leftChanged && !rightChanged) type = 'equal';
      else if (leftChanged && !rightChanged) type = 'left';
      else if (!leftChanged && rightChanged) type = 'right';
      else if (sameKeys(L, l0, l1, R, r0, r1)) type = 'same';
      else type = 'conflict';
      regions.push({ type, base: [b0, b1], left: [l0, l1], right: [r0, r1] });
    };

    while (true) {
      let i = b;
      while (i < B.length && !(mL[i] >= l && mR[i] >= r)) i++;
      const li = i < B.length ? mL[i] : L.length;
      const ri = i < B.length ? mR[i] : R.length;
      pushChange(b, i, l, li, r, ri);
      if (i >= B.length) break;
      const s = i;
      while (i < B.length && mL[i] === li + (i - s) && mR[i] === ri + (i - s)) i++;
      const len = i - s;
      regions.push({ type: 'equal', base: [s, i], left: [li, li + len], right: [ri, ri + len] });
      b = i;
      l = li + len;
      r = ri + len;
    }

    // merge neighbouring regions of the same "equal" type
    const merged = [];
    for (const reg of regions) {
      const prev = merged[merged.length - 1];
      if (prev && prev.type === 'equal' && reg.type === 'equal') {
        prev.base[1] = reg.base[1];
        prev.left[1] = reg.left[1];
        prev.right[1] = reg.right[1];
      } else merged.push(reg);
    }
    return merged;
  }

  // ---------------------------------------------------------------- chunks

  function sideKind(sideLen, baseLen) {
    if (baseLen === 0) return 'inserted';
    if (sideLen === 0) return 'deleted';
    return 'modified';
  }

  /**
   * Build merge chunks from three texts.
   * Each chunk: {id, type, base, left, right (line arrays), leftKind, rightKind}
   */
  function buildChunks(baseLines, leftLines, rightLines, wsMode) {
    const k = keyFn(wsMode || 'none');
    const BK = baseLines.map(k);
    const LK = leftLines.map(k);
    const RK = rightLines.map(k);
    const regions = [];
    for (const reg of diff3Regions(BK, LK, RK)) {
      if (reg.type !== 'conflict') { regions.push(reg); continue; }
      // Zealous refinement (like git): lines that both sides changed identically
      // at the start / end of a conflict are split off as agreed changes.
      let [l0, l1] = reg.left;
      let [r0, r1] = reg.right;
      let p = 0;
      while (l0 + p < l1 && r0 + p < r1 && LK[l0 + p] === RK[r0 + p]) p++;
      let s = 0;
      while (l1 - s > l0 + p && r1 - s > r0 + p && LK[l1 - 1 - s] === RK[r1 - 1 - s]) s++;
      if (p === 0 && s === 0) { regions.push(reg); continue; }
      const b = reg.base;
      if (p) regions.push({ type: 'same', base: [b[0], b[0]], left: [l0, l0 + p], right: [r0, r0 + p] });
      const midL = [l0 + p, l1 - s];
      const midR = [r0 + p, r1 - s];
      const midSame = sameKeys(LK, midL[0], midL[1], RK, midR[0], midR[1]);
      const midLeftEq = sameKeys(BK, b[0], b[1], LK, midL[0], midL[1]);
      const midRightEq = sameKeys(BK, b[0], b[1], RK, midR[0], midR[1]);
      let midType = 'conflict';
      if (midLeftEq && midRightEq) midType = 'equal';
      else if (midSame) midType = 'same';
      else if (midLeftEq) midType = 'right';
      else if (midRightEq) midType = 'left';
      if (b[1] > b[0] || midL[1] > midL[0] || midR[1] > midR[0]) {
        regions.push({ type: midType, base: [b[0], b[1]], left: midL, right: midR });
      }
      if (s) regions.push({ type: 'same', base: [b[1], b[1]], left: [l1 - s, l1], right: [r1 - s, r1] });
    }
    return regions.map((reg, id) => {
      const base = baseLines.slice(reg.base[0], reg.base[1]);
      const left = leftLines.slice(reg.left[0], reg.left[1]);
      const right = rightLines.slice(reg.right[0], reg.right[1]);
      const c = { id, type: reg.type, base, left, right };
      if (reg.type === 'conflict') { c.leftKind = 'conflict'; c.rightKind = 'conflict'; }
      else {
        c.leftKind = reg.type === 'left' || reg.type === 'same' ? sideKind(left.length, base.length) : null;
        c.rightKind = reg.type === 'right' || reg.type === 'same' ? sideKind(right.length, base.length) : null;
      }
      return c;
    });
  }

  // ---------------------------------------------------------------- words

  const TOKEN_RE = /\r?\n|[A-Za-z0-9_À-￿]+|[ \t]+|[^\sA-Za-z0-9_À-￿]/g;

  function tokenize(text) {
    return text.match(TOKEN_RE) || [];
  }

  /**
   * Word-level highlighting: returns, for each line of `sideLines`, a list of
   * [start, end] char ranges that differ from `otherLines`.
   */
  function wordRanges(sideLines, otherLines, wsMode) {
    const result = sideLines.map(() => []);
    if (!sideLines.length || !otherLines.length) return result;
    const sTok = tokenize(sideLines.join('\n'));
    const oTok = tokenize(otherLines.join('\n'));
    const k = keyFn(wsMode === 'all' || wsMode === 'trim' ? 'all' : 'none');
    const sKey = sTok.map((t) => (/^\s+$/.test(t) && t.indexOf('\n') < 0 ? k(t) || ' ' : t));
    const oKey = oTok.map((t) => (/^\s+$/.test(t) && t.indexOf('\n') < 0 ? k(t) || ' ' : t));
    if (sTok.length * oTok.length > 4e6) return result; // too large, skip highlighting
    const matched = new Uint8Array(sTok.length);
    for (const [si] of matchPairs(sKey, oKey)) matched[si] = 1;
    let line = 0;
    let col = 0;
    let gap = null; // pending whitespace that may glue two changed words
    for (let i = 0; i < sTok.length; i++) {
      const t = sTok[i];
      if (t === '\n' || t === '\r\n') { line++; col = 0; gap = null; continue; }
      const ranges = result[line];
      const isWs = /^\s+$/.test(t);
      if (!matched[i] && !isWs) {
        const last = ranges[ranges.length - 1];
        if (last && (last[1] === col || (gap && last[1] === gap))) last[1] = col + t.length;
        else ranges.push([col, col + t.length]);
        gap = null;
      } else if (isWs) {
        const last = ranges[ranges.length - 1];
        gap = last && last[1] === col ? col : null;
      } else {
        gap = null;
      }
      col += t.length;
    }
    // Like Android Studio: a line that changed completely gets no word highlight
    sideLines.forEach((line, i) => {
      const ranges = result[i];
      if (!ranges.length) return;
      let covered = 0;
      for (const [s, e] of ranges) covered += line.slice(s, e).replace(/\s+/g, '').length;
      if (covered >= line.replace(/\s+/g, '').length) result[i] = [];
    });
    return result;
  }

  // ---------------------------------------------------------------- magic resolve

  /** Try to resolve a conflict chunk automatically with a word-level 3-way merge. */
  function tryAutoResolve(chunk) {
    const bTok = tokenize(chunk.base.join('\n'));
    const lTok = tokenize(chunk.left.join('\n'));
    const rTok = tokenize(chunk.right.join('\n'));
    if (bTok.length === 0) return null; // pure insertions on both sides: never guess the order
    if (bTok.length * Math.max(lTok.length, rTok.length) > 4e6) return null;
    const regions = diff3Regions(bTok, lTok, rTok);
    let out = '';
    for (const reg of regions) {
      if (reg.type === 'conflict') return null;
      if (reg.type === 'right') out += rTok.slice(reg.right[0], reg.right[1]).join('');
      else out += lTok.slice(reg.left[0], reg.left[1]).join('');
    }
    return out.length ? out.split(/\r?\n/) : [];
  }

  // ---------------------------------------------------------------- merge session

  /**
   * MergeModel: mutable state of a merge. Result is the concatenation of
   * chunk.result line arrays. Change chunks start with the base text
   * (Android Studio behaviour) and are resolved by apply / ignore / edit.
   */
  function createModel(texts, opts) {
    opts = opts || {};
    const base = splitText(texts.base);
    const left = splitText(texts.left);
    const right = splitText(texts.right);
    const model = {
      wsMode: opts.wsMode || 'none',
      base, left, right,
      eol: left.exists ? left.eol : right.eol,
      chunks: [],
    };
    rebuild(model);
    return model;
  }

  function rebuild(model) {
    model.chunks = buildChunks(model.base.lines, model.left.lines, model.right.lines, model.wsMode);
    for (const c of model.chunks) {
      if (c.type === 'equal') {
        c.result = c.left.slice();
        c.leftState = c.rightState = 'na';
      } else {
        c.result = c.base.slice();
        c.leftState = c.leftKind ? 'pending' : 'na';
        c.rightState = c.rightKind ? 'pending' : 'na';
        if (c.type === 'same') {
          // both sides made the identical change: take it right away
          c.result = c.left.slice();
          c.leftState = c.rightState = 'applied';
        }
      }
      c.manual = false;
    }
  }

  function isChange(c) { return c.type !== 'equal'; }

  function isResolved(c) {
    if (!isChange(c)) return true;
    if (c.manual) return true;
    return c.leftState !== 'pending' && c.rightState !== 'pending';
  }

  function apply(model, id, side) {
    const c = model.chunks[id];
    const other = side === 'left' ? 'right' : 'left';
    const stKey = side + 'State';
    if (!c || c[stKey] !== 'pending') return false;
    const lines = c[side];
    if (c.type === 'conflict' && c[other + 'State'] === 'applied') {
      c.result = c.result.concat(lines); // append, like Android Studio
    } else {
      c.result = lines.slice();
    }
    c[stKey] = 'applied';
    return true;
  }

  function ignore(model, id, side) {
    const c = model.chunks[id];
    const stKey = side + 'State';
    if (!c || c[stKey] !== 'pending') return false;
    c[stKey] = 'ignored';
    return true;
  }

  function applyNonConflicting(model, which) {
    let n = 0;
    for (const c of model.chunks) {
      if (c.manual) continue;
      if (c.type === 'left' && (which === 'left' || which === 'all')) n += apply(model, c.id, 'left') ? 1 : 0;
      if (c.type === 'right' && (which === 'right' || which === 'all')) n += apply(model, c.id, 'right') ? 1 : 0;
    }
    return n;
  }

  function resolveSimple(model) {
    let n = 0;
    for (const c of model.chunks) {
      if (c.type !== 'conflict' || c.manual) continue;
      if (c.leftState !== 'pending' || c.rightState !== 'pending') continue;
      const merged = tryAutoResolve(c);
      if (merged) {
        c.result = merged;
        c.leftState = c.rightState = 'applied';
        n++;
      }
    }
    return n;
  }

  function resultLines(model) {
    const out = [];
    for (const c of model.chunks) for (const l of c.result) out.push(l);
    return out;
  }

  function finalNewline(model) {
    const b = model.base.exists ? model.base.finalNewline : null;
    const l = model.left.exists ? model.left.finalNewline : null;
    const r = model.right.exists ? model.right.finalNewline : null;
    if (l === null) return !!r;
    if (r === null) return !!l;
    if (b !== null && l === b) return r; // only right changed it (or nobody)
    return l;
  }

  function resultText(model) {
    const lines = resultLines(model);
    if (!lines.length) return '';
    return lines.join(model.eol) + (finalNewline(model) ? model.eol : '');
  }

  /** Line ranges of every chunk in each pane: {left:[s,e], right:[s,e], result:[s,e]} */
  function ranges(model) {
    let l = 0;
    let r = 0;
    let x = 0;
    return model.chunks.map((c) => {
      const out = {
        left: [l, l + c.left.length],
        right: [r, r + c.right.length],
        result: [x, x + c.result.length],
      };
      l += c.left.length;
      r += c.right.length;
      x += c.result.length;
      return out;
    });
  }

  /**
   * Apply a user edit of the whole result text. Works out which chunk(s) the
   * edit touched and updates them, marking change chunks as manually resolved.
   */
  function applyEdit(model, newLines) {
    const oldLines = resultLines(model);
    let p = 0;
    while (p < oldLines.length && p < newLines.length && oldLines[p] === newLines[p]) p++;
    let s = 0;
    while (
      s < oldLines.length - p && s < newLines.length - p &&
      oldLines[oldLines.length - 1 - s] === newLines[newLines.length - 1 - s]
    ) s++;
    const oldEnd = oldLines.length - s;
    const inserted = newLines.slice(p, newLines.length - s);
    if (p === oldEnd && inserted.length === 0) return false;

    const rg = ranges(model).map((r) => r.result);
    let target = -1;
    if (p === oldEnd) {
      // pure insertion at line p: pick the best owner
      const prefer = [
        (i) => rg[i][0] === p && rg[i][1] === p && isChange(model.chunks[i]),
        (i) => rg[i][1] === p && rg[i][0] < p && isChange(model.chunks[i]),
        (i) => rg[i][0] === p && isChange(model.chunks[i]),
        (i) => rg[i][0] < p && p < rg[i][1],
        (i) => rg[i][1] === p,
        (i) => rg[i][0] === p,
      ];
      for (const test of prefer) {
        for (let i = 0; i < rg.length && target < 0; i++) if (test(i)) target = i;
        if (target >= 0) break;
      }
    } else {
      for (let i = 0; i < rg.length; i++) {
        if (rg[i][0] <= p && p < rg[i][1]) { target = i; break; }
      }
    }
    if (target < 0) target = model.chunks.length - 1;
    if (target < 0) return false;

    // remove [p, oldEnd) from all chunks, insert `inserted` into target at p
    for (let i = 0; i < model.chunks.length; i++) {
      const c = model.chunks[i];
      const [cs, ce] = rg[i];
      const delS = Math.max(cs, p);
      const delE = Math.min(ce, oldEnd);
      const touched = delE > delS || i === target;
      if (delE > delS) c.result.splice(delS - cs, delE - delS);
      if (i === target) {
        const at = Math.max(0, Math.min(c.result.length, p - cs));
        c.result.splice(at, 0, ...inserted);
      }
      if (touched && isChange(c)) c.manual = true;
    }
    return true;
  }

  function stats(model) {
    let changes = 0;
    let conflicts = 0;
    for (const c of model.chunks) {
      if (isResolved(c)) continue;
      if (c.type === 'conflict') conflicts++;
      else changes++;
    }
    return { changes, conflicts };
  }

  function snapshot(model) {
    return JSON.stringify({ wsMode: model.wsMode, chunks: model.chunks });
  }

  function restore(model, snap) {
    const s = JSON.parse(snap);
    model.wsMode = s.wsMode;
    model.chunks = s.chunks;
  }

  return {
    splitText, matchPairs, diff3Regions, buildChunks, wordRanges, tokenize, tryAutoResolve,
    createModel, rebuild, apply, ignore, applyNonConflicting, resolveSimple, applyEdit,
    resultLines, resultText, ranges, stats, isResolved, isChange, snapshot, restore, WS_MODES,
  };
});
