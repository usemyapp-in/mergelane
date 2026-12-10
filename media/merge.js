/* Merge Studio – 3-pane merge window (Yours | Result | Theirs). */
(function () {
  'use strict';
  const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : { postMessage() {}, setState() {}, getState() {} };
  const E = window.MergeEngine;
  const app = document.getElementById('app');

  let LH = 20;          // line height (px)
  let CW = 8;           // char width (px)
  let TAB = 4;
  const NUMW = 34;      // line-number column width
  const BTNW = 42;      // apply / ignore buttons column
  const RIBW = 40;      // connector ribbon width
  let syncOn = true;

  let model = null;
  let info = null;
  let settings = null;
  let rg = [];
  const meta = { left: null, right: null, result: null };
  const wordCache = new Map();
  let undo = [];
  let redo = [];
  let typing = false;
  let typingTimer = null;
  let dirty = false;
  let flashChunk = -1;
  let flashTimer = null;
  let hadChanges = false;
  let lastResolvedSig = '';
  let lang = 'text';
  const syn = { left: [], right: [], result: [] };

  const dom = {};
  const panes = {};
  const expect = { left: null, right: null, result: null };

  const S = window.MergeSyntax;
  const ICON = {
    up: '<svg viewBox="0 0 16 16"><path d="M8 3.5 3.5 8l.7.7L7.5 5.4V13h1V5.4l3.3 3.3.7-.7z"/></svg>',
    down: '<svg viewBox="0 0 16 16"><path d="M8 12.5 12.5 8l-.7-.7-3.3 3.3V3h-1v7.6L4.2 7.3l-.7.7z"/></svg>',
    fromLeft: '<svg viewBox="0 0 16 16"><path d="M3 4l4 4-4 4-.7-.7L5.6 8 2.3 4.7zm5 0 4 4-4 4-.7-.7L10.6 8 7.3 4.7z"/></svg>',
    fromRight: '<svg viewBox="0 0 16 16"><path d="M13 4 9 8l4 4 .7-.7L10.4 8l3.3-3.3zM8 4 4 8l4 4 .7-.7L5.4 8l3.3-3.3z"/></svg>',
    all: '<svg viewBox="0 0 16 16"><path d="M1 4.5l3.5 3.5L1 11.5l.7.7L5.9 8 1.7 3.8zm14 0L11.5 8l3.5 3.5-.7.7L10.1 8l4.2-4.2zM6.5 4h3v8h-3z" opacity=".9"/></svg>',
    undo: '<svg viewBox="0 0 16 16"><path d="M5.3 4H10a4 4 0 0 1 0 8H6v-1h4a3 3 0 0 0 0-6H5.3l2.4 2.4-.7.7L3.4 4.5 7 .9l.7.7z"/></svg>',
    apply: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M3.5 4.5 7 8l-3.5 3.5M8.5 4.5 12 8l-3.5 3.5"/></svg>',
    applyR: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M12.5 4.5 9 8l3.5 3.5M7.5 4.5 4 8l3.5 3.5"/></svg>',
    append: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M8 2.5v8M4.8 7.3 8 10.5l3.2-3.2M3.5 13.5h9"/></svg>',
    ignore: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="m4 4 8 8M12 4l-8 8"/></svg>',
    sync: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.1"><path d="M4.5 2v12M2.5 4l2-2 2 2M2.5 12l2 2 2-2M11.5 2v12M9.5 4l2-2 2 2M9.5 12l2 2 2-2"/></svg>',
  };
  const esc = (s) => s.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'));
  const escAttr = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ------------------------------------------------------------------ layout

  function buildDom() {
    app.innerHTML = `
      <div class="toolbar">
        <button class="tb" id="prev" title="Previous difference (Alt+↑)">${ICON.up}</button>
        <button class="tb" id="next" title="Next difference (Alt+↓)">${ICON.down}</button>
        <span class="sep"></span>
        <span class="tb-label">Apply non-conflicting changes:</span>
        <button class="tb" id="applyLeft" title="Apply non-conflicting changes from the left side">${ICON.fromLeft}</button>
        <button class="tb" id="applyAll" title="Apply all non-conflicting changes">${ICON.all}</button>
        <button class="tb" id="applyRight" title="Apply non-conflicting changes from the right side">${ICON.fromRight}</button>
        <span class="sep"></span>
        <select id="ws" title="Whitespace">
          <option value="none">Do not ignore</option>
          <option value="trim">Trim whitespaces</option>
          <option value="all">Ignore whitespaces</option>
        </select>
        <select id="hl" title="Highlighting">
          <option value="words">Highlight words</option>
          <option value="lines">Highlight lines</option>
        </select>
        <button class="tb toggle on" id="sync" title="Synchronize Scrolling">${ICON.sync}</button>
        <button class="tb" id="undo" title="Undo (Ctrl/Cmd+Z) · Redo (Ctrl/Cmd+Shift+Z)">${ICON.undo}</button>
        <span class="grow"></span>
        <span id="status" class="status"></span>
      </div>
      <div class="heads">
        <div class="head" id="headL"></div>
        <div class="head head-result" id="headX"></div>
        <div></div>
        <div class="head" id="headT"></div>
      </div>
      <div class="main" id="main">
        <div class="pane side" id="pane-left"><div class="inner"><div class="lines"></div></div></div>
        <div class="gutter" id="gut-left"></div>
        <div class="pane result" id="pane-result"><div class="inner"><div class="lines"></div><textarea id="ta" class="code-font" spellcheck="false" wrap="off" autocomplete="off" autocorrect="off" autocapitalize="off"></textarea></div></div>
        <div class="gutter" id="gut-right"></div>
        <div class="pane side" id="pane-right"><div class="inner"><div class="lines"></div></div></div>
        <div class="banner" id="banner" hidden>
          <span class="ok">✔</span>
          <div><div><b>All changes have been processed</b></div><a href="#" id="bannerSave">Save changes and finish merging</a></div>
          <button class="x" id="bannerClose" title="Close">✕</button>
        </div>
      </div>
      <div class="footer">
        <button id="acceptLeft" title="Use the whole left file (yours)">Accept Left</button>
        <button id="acceptRight" title="Use the whole right file (theirs)">Accept Right</button>
        <span class="grow"></span>
        <span class="muted hint">Alt+↑/↓ navigate · Ctrl/Cmd+Enter apply</span>
        <button id="cancel">Cancel</button>
        <button id="apply" class="primary">Apply</button>
      </div>`;
    for (const id of ['ta', 'status', 'ws', 'hl', 'banner', 'main', 'headL', 'headX', 'headT']) dom[id] = document.getElementById(id);
    panes.left = mkPane('pane-left');
    panes.result = mkPane('pane-result');
    panes.right = mkPane('pane-right');
    dom.gutL = document.getElementById('gut-left');
    dom.gutR = document.getElementById('gut-right');
  }

  function mkPane(id) {
    const el = document.getElementById(id);
    return { el, inner: el.querySelector('.inner'), lines: el.querySelector('.lines') };
  }

  function measure() {
    const probe = document.createElement('span');
    probe.className = 'code-font';
    probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre';
    probe.textContent = '0'.repeat(100);
    document.body.appendChild(probe);
    CW = probe.getBoundingClientRect().width / 100 || 8;
    const fs = parseFloat(getComputedStyle(probe).fontSize) || 14;
    document.body.removeChild(probe);
    LH = Math.max(18, Math.round(fs * 1.7));
    document.documentElement.style.setProperty('--lh', LH + 'px');
    document.documentElement.style.setProperty('--tab', TAB);
  }

  // ------------------------------------------------------------------ model -> view data

  function words(c, side) {
    const key = c.id + ':' + side;
    if (wordCache.has(key)) return wordCache.get(key);
    const other = c.base.length ? c.base : c[side === 'left' ? 'right' : 'left'];
    const r = E.wordRanges(c[side], other, model.wsMode);
    wordCache.set(key, r);
    return r;
  }

  function resultKind(c) {
    if (c.type === 'conflict') return 'conflict';
    return c.leftKind || c.rightKind || 'modified';
  }

  let synTimer = null;
  function computeMeta(opts) {
    opts = opts || {};
    const doSides = opts.sides !== false || !meta.left;
    resultCache = null;
    rg = E.ranges(model);
    const mk = () => ({ lines: [], marks: [], maxLen: 0 });
    if (doSides) { meta.left = mk(); meta.right = mk(); }
    meta.result = mk();
    const hlWords = settings.highlight === 'words';
    model.chunks.forEach((c, i) => {
      const r = rg[i];
      const resolved = E.isResolved(c);
      for (const side of (doSides ? ['left', 'right'] : [])) {
        const kind = c[side + 'Kind'];
        const state = c[side + 'State'];
        const [s, e] = r[side];
        let cls = '';
        if (kind) {
          cls = resolved ? 'done' : 'k-' + kind + (state !== 'pending' ? ' st-' + state : '');
          if (flashChunk === i) cls += ' flash';
        }
        const wr = kind && !resolved && hlWords && kind !== 'inserted' ? words(c, side) : null;
        for (let j = s; j < e; j++) {
          const text = c[side][j - s];
          meta[side].lines[j] = { text, cls, bt: resolved && kind && j === s, bb: resolved && kind && j === e - 1, w: wr ? wr[j - s] : null };
        }
        if (kind && s === e) meta[side].marks.push({ at: s, cls: resolved ? 'done' : 'k-' + kind });
      }
      const [xs, xe] = r.result;
      let xcls = '';
      if (c.type !== 'equal') {
        if (!resolved) xcls = 'k-' + resultKind(c);
        else if (c.manual) xcls = 'done r-manual';
        else if (c.leftState === 'applied' || c.rightState === 'applied') xcls = 'done r-applied';
        else xcls = 'done';
        if (flashChunk === i) xcls += ' flash';
      }
      for (let j = xs; j < xe; j++) {
        meta.result.lines[j] = { cls: xcls, bt: xcls.startsWith('done') && j === xs, bb: xcls.startsWith('done') && j === xe - 1 };
      }
      if (c.type !== 'equal' && xs === xe) meta.result.marks.push({ at: xs, cls: resolved ? 'done' : 'k-' + resultKind(c) });
    });
    if (opts.syntax !== false) syn.result = S ? S.highlight(E.resultLines(model), lang) : [];
    else {
      // re-highlight shortly after typing stops (cheap enough per pause, too slow per key on huge files)
      clearTimeout(synTimer);
      synTimer = setTimeout(() => { syn.result = S ? S.highlight(E.resultLines(model), lang) : []; scheduleDraw(); }, 150);
    }
    for (const side of (doSides ? ['left', 'right'] : [])) {
      let m = 0;
      for (const l of meta[side].lines) m = Math.max(m, visLen(l.text));
      meta[side].maxLen = m;
    }
  }

  function visLen(s) {
    if (s.indexOf('\t') < 0) return s.length;
    let n = 0;
    for (const ch of s) n += ch === '\t' ? TAB - (n % TAB) : 1;
    return n;
  }

  // ------------------------------------------------------------------ rendering

  function sizePanes() {
    const resultLines = dom.ta.value === '' ? 0 : dom.ta.value.split('\n');
    const rl = resultLines ? resultLines.length : 0;
    let maxR = 0;
    if (resultLines) for (const l of resultLines) maxR = Math.max(maxR, visLen(l));
    const extra = () => 3 * LH;
    for (const side of ['left', 'right']) {
      const p = panes[side];
      p.inner.style.height = meta[side].lines.length * LH + extra() + 'px';
      p.inner.style.width = Math.ceil((meta[side].maxLen + 4) * CW + 16) + 'px';
    }
    const p = panes.result;
    const w = Math.ceil((maxR + 4) * CW + 16);
    p.inner.style.width = w + 'px';
    dom.ta.style.height = (Math.max(1, rl) + 1) * LH + 'px';
    p.inner.style.height = Math.max(1, rl) * LH + extra() + 'px';
  }

  function renderPane(which) {
    const p = panes[which];
    const m = meta[which];
    const top = p.el.scrollTop;
    const h = p.el.clientHeight || 600;
    const a = Math.max(0, Math.floor(top / LH) - 15);
    const b = Math.min(m.lines.length, Math.ceil((top + h) / LH) + 15);
    let html = '';
    for (let i = a; i < b; i++) {
      const l = m.lines[i];
      if (!l) continue;
      const cls = 'ln ' + l.cls + (l.bt ? ' bt' : '') + (l.bb ? ' bb' : '');
      const body = which === 'result' ? lineHtml({ text: resultText(i), w: null }, syn.result[i]) : lineHtml(l, syn[which][i]);
      html += `<div class="${cls}" style="top:${i * LH}px">${body}</div>`;
    }
    for (const mk of m.marks) {
      if (mk.at < a - 1 || mk.at > b + 1) continue;
      html += `<div class="mark ${mk.cls}" style="top:${mk.at * LH}px"></div>`;
    }
    p.lines.innerHTML = html;
  }

  let resultCache = null;
  function resultText(i) {
    if (!resultCache) resultCache = E.resultLines(model);
    return resultCache[i] || '';
  }

  /** Merge syntax tokens and changed-word ranges into HTML. */
  function lineHtml(l, toks) {
    const t = l.text;
    if (!t) return ' ';
    const w = l.w || [];
    toks = toks || [];
    if (!w.length && !toks.length) return esc(t);
    const cuts = new Set([0, t.length]);
    for (const [a, b] of w) { cuts.add(a); cuts.add(b); }
    for (const [a, b] of toks) { cuts.add(a); cuts.add(b); }
    const pts = [...cuts].filter((x) => x >= 0 && x <= t.length).sort((a, b) => a - b);
    let out = '';
    let ti = 0;
    let wi = 0;
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k];
      const b = pts[k + 1];
      while (ti < toks.length && toks[ti][1] <= a) ti++;
      while (wi < w.length && w[wi][1] <= a) wi++;
      const cls = [];
      if (ti < toks.length && toks[ti][0] <= a) cls.push(toks[ti][2]);
      if (wi < w.length && w[wi][0] <= a) cls.push('w');
      const txt = esc(t.slice(a, b));
      out += cls.length ? `<span class="${cls.join(' ')}">${txt}</span>` : txt;
    }
    return out;
  }

  function drawGutter(gut, side) {
    const W = gut.clientWidth;
    const H = gut.clientHeight;
    const sideEl = panes[side].el;
    const resEl = panes.result.el;
    const sTop = sideEl.scrollTop;
    const rTop = resEl.scrollTop;
    const isLeft = side === 'left';
    // x positions: side numbers sit next to the side pane, result numbers next to the result pane
    // left gutter:  [buttons][left nums] ribbon [result nums]
    // right gutter: ribbon [right nums][buttons]
    const xSide = isLeft ? BTNW + NUMW : RIBW;
    const xRes = isLeft ? BTNW + NUMW + RIBW : 0;
    const resNums = isLeft; // result line numbers live in the left gutter

    let svg = '';
    let btns = '';
    model.chunks.forEach((c, i) => {
      const kind = c[side + 'Kind'];
      if (!kind) return;
      const r = rg[i];
      const y1 = r[side][0] * LH - sTop;
      const y2 = r[side][1] * LH - sTop;
      const z1 = r.result[0] * LH - rTop;
      const z2 = r.result[1] * LH - rTop;
      if (Math.max(y2, z2) < -LH || Math.min(y1, z1) > H + LH) return;
      const resolved = E.isResolved(c);
      const state = c[side + 'State'];
      const cls = resolved ? 'rb done' : 'rb k-' + kind + (state !== 'pending' ? ' st-' + state : '');
      const xm = (xSide + xRes) / 2;
      const edgeS = isLeft ? 0 : W;
      const edgeR = isLeft ? W : 0;
      const d = `M${edgeS} ${y1} L${xSide} ${y1} C${xm} ${y1} ${xm} ${z1} ${xRes} ${z1} L${edgeR} ${z1} L${edgeR} ${z2} L${xRes} ${z2} C${xm} ${z2} ${xm} ${y2} ${xSide} ${y2} L${edgeS} ${y2} Z`;
      const top = `M${edgeS} ${y1 + 0.5} L${xSide} ${y1 + 0.5} C${xm} ${y1 + 0.5} ${xm} ${z1 + 0.5} ${xRes} ${z1 + 0.5} L${edgeR} ${z1 + 0.5}`;
      const bot = `M${edgeS} ${y2 - 0.5} L${xSide} ${y2 - 0.5} C${xm} ${y2 - 0.5} ${xm} ${z2 - 0.5} ${xRes} ${z2 - 0.5} L${edgeR} ${z2 - 0.5}`;
      svg += `<path class="${cls} fill" d="${d}"/><path class="${cls} edge" d="${top}"/>` + (y2 !== y1 || z2 !== z1 ? `<path class="${cls} edge" d="${bot}"/>` : '');
      if (state === 'pending' && y1 > -LH && y1 < H) {
        const other = side === 'left' ? 'right' : 'left';
        const append = c.type === 'conflict' && c[other + 'State'] === 'applied';
        const applyTxt = append ? ICON.append : isLeft ? ICON.apply : ICON.applyR;
        const applyTitle = append ? 'Append this change after the applied one' : `Accept ${isLeft ? 'left' : 'right'} change`;
        const top = y1 + (LH - 18) / 2;
        const bx = isLeft ? 3 : RIBW + NUMW + 3;
        const applyBtn = `<button class="gb apply ${append ? 'append' : ''}" data-act="apply" data-id="${i}" data-side="${side}" title="${applyTitle}">${applyTxt}</button>`;
        const ignoreBtn = `<button class="gb ignore" data-act="ignore" data-id="${i}" data-side="${side}" title="Ignore this change">${ICON.ignore}</button>`;
        btns += `<div class="gbtns" style="top:${top}px;left:${bx}px">${isLeft ? ignoreBtn + applyBtn : applyBtn + ignoreBtn}</div>`;
      }
    });

    // line numbers
    let nums = '';
    const numCol = (top, count, x) => {
      const a = Math.max(0, Math.floor(top / LH));
      const b = Math.min(count, Math.ceil((top + H) / LH) + 1);
      for (let i = a; i < b; i++) {
        nums += `<div class="num" style="top:${i * LH - top}px;left:${x}px;width:${NUMW}px">${i + 1}</div>`;
      }
    };
    numCol(sTop, meta[side].lines.length, isLeft ? BTNW : RIBW);
    if (resNums) numCol(rTop, resultLineCount(), BTNW + NUMW + RIBW);

    gut.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${svg}</svg>${nums}${btns}`;
  }

  function resultLineCount() {
    return meta.result.lines.length;
  }

  let drawPending = false;
  function scheduleDraw() {
    if (drawPending) return;
    drawPending = true;
    requestAnimationFrame(() => {
      drawPending = false;
      renderPane('left');
      renderPane('right');
      renderPane('result');
      drawGutter(dom.gutL, 'left');
      drawGutter(dom.gutR, 'right');
    });
  }

  function fullRender(opts) {
    opts = opts || {};
    computeMeta();
    if (!opts.keepText) {
      const v = E.resultLines(model).join('\n');
      if (dom.ta.value !== v) dom.ta.value = v;
    }
    sizePanes();
    updateStatus();
    scheduleDraw();
  }

  function resolvedSig() {
    return model.chunks.map((c) => (E.isResolved(c) ? 1 : 0) + (c.manual ? 2 : 0)).join('');
  }

  function updateStatus() {
    const s = E.stats(model);
    const changeCount = model.chunks.filter((c) => c.type !== 'equal').length;
    let txt;
    if (s.changes === 0 && s.conflicts === 0) {
      txt = changeCount ? '<span class="ok">✔</span> All conflicts resolved' : 'No differences';
    } else {
      const ch = s.changes ? `${s.changes} change${s.changes === 1 ? '' : 's'}` : 'No changes';
      const cf = s.conflicts ? `${s.conflicts} conflict${s.conflicts === 1 ? '' : 's'}` : 'no conflicts';
      txt = `${ch}. ${cf[0].toUpperCase() + cf.slice(1)}.`;
    }
    dom.status.innerHTML = txt;
    const done = s.changes === 0 && s.conflicts === 0 && changeCount > 0;
    if (done && hadChanges && !dom.banner.dataset.closed) dom.banner.hidden = false;
    if (!done) { dom.banner.hidden = true; delete dom.banner.dataset.closed; }
    if (s.changes + s.conflicts > 0) hadChanges = true;
    const pendingLeft = model.chunks.some((c) => c.type === 'left' && c.leftState === 'pending' && !c.manual);
    const pendingRight = model.chunks.some((c) => c.type === 'right' && c.rightState === 'pending' && !c.manual);
    document.getElementById('applyLeft').disabled = !pendingLeft;
    document.getElementById('applyRight').disabled = !pendingRight;
    document.getElementById('applyAll').disabled = !(pendingLeft || pendingRight);
    document.getElementById('undo').disabled = undo.length === 0;
    const nav = navTargets().length === 0;
    document.getElementById('prev').disabled = nav;
    document.getElementById('next').disabled = nav;
  }

  // ------------------------------------------------------------------ scrolling

  function mapLine(from, to, line) {
    for (let i = 0; i < rg.length; i++) {
      const [s, e] = rg[i][from];
      if (line < e || i === rg.length - 1) {
        const t = e > s ? Math.min(1, Math.max(0, (line - s) / (e - s))) : 0;
        const [s2, e2] = rg[i][to];
        if (line >= e && i === rg.length - 1) return e2 + (line - e);
        return s2 + t * (e2 - s2);
      }
    }
    return line;
  }

  function syncFrom(src) {
    if (!syncOn) return;
    const el = panes[src].el;
    const h = el.clientHeight;
    const max = el.scrollHeight - h;
    const f = max > 0 ? Math.min(1, Math.max(0, el.scrollTop / max)) : 0;
    const anchor = (el.scrollTop + f * h) / LH;
    for (const other of ['left', 'result', 'right']) {
      if (other === src) continue;
      const o = panes[other].el;
      const omax = Math.max(0, o.scrollHeight - o.clientHeight);
      const target = Math.min(omax, Math.max(0, mapLine(src, other, anchor) * LH - f * o.clientHeight));
      if (Math.abs(o.scrollTop - target) > 0.5) {
        expect[other] = Math.round(target);
        o.scrollTop = target;
      }
    }
  }

  function onScroll(which) {
    const el = panes[which].el;
    if (expect[which] !== null && Math.abs(el.scrollTop - expect[which]) <= 2) {
      expect[which] = null;
      scheduleDraw();
      return;
    }
    expect[which] = null;
    syncFrom(which);
    scheduleDraw();
  }

  function navTargets() {
    const list = [];
    model.chunks.forEach((c, i) => { if (c.type !== 'equal' && !E.isResolved(c)) list.push(i); });
    if (list.length) return list;
    model.chunks.forEach((c, i) => { if (c.type !== 'equal') list.push(i); });
    return list;
  }

  function goto(dir) {
    const list = navTargets();
    if (!list.length) return;
    const el = panes.result.el;
    const cur = (el.scrollTop + el.clientHeight / 3) / LH;
    let pick;
    if (dir > 0) pick = list.find((i) => rg[i].result[0] > cur + 0.5);
    else pick = list.slice().reverse().find((i) => rg[i].result[0] < cur - 0.5);
    if (pick === undefined) pick = dir > 0 ? list[0] : list[list.length - 1];
    scrollToChunk(pick);
  }

  function scrollToChunk(i) {
    const el = panes.result.el;
    el.scrollTop = Math.max(0, rg[i].result[0] * LH - el.clientHeight / 3);
    syncFrom('result');
    flashChunk = i;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { flashChunk = -1; computeMeta(); scheduleDraw(); }, 700);
    computeMeta();
    scheduleDraw();
  }

  // ------------------------------------------------------------------ actions

  function pushUndo() {
    undo.push(E.snapshot(model));
    if (undo.length > 300) undo.shift();
    redo = [];
  }

  function setDirty() {
    if (!dirty) { dirty = true; vscode.postMessage({ type: 'dirty', dirty: true }); }
  }

  function act(fn) {
    endTyping();
    pushUndo();
    const changed = fn();
    if (changed === false || changed === 0) { undo.pop(); return; }
    setDirty();
    fullRender();
  }

  function endTyping() {
    typing = false;
    clearTimeout(typingTimer);
  }

  function doUndo() { stepHistory(undo, redo); }
  function doRedo() { stepHistory(redo, undo); }
  function stepHistory(from, to) {
    endTyping();
    const snap = from.pop();
    if (!snap) return;
    to.push(E.snapshot(model));
    const wsBefore = model.wsMode;
    E.restore(model, snap);
    if (model.wsMode !== wsBefore) { wordCache.clear(); dom.ws.value = model.wsMode; }
    wordCache.clear();
    fullRender();
  }

  function onInput() {
    const v = dom.ta.value;
    const lines = v === '' ? [] : v.split('\n');
    if (!typing) { pushUndo(); typing = true; }
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => { typing = false; }, 1200);
    E.applyEdit(model, lines);
    setDirty();
    const sig = resolvedSig();
    const sidesChanged = sig !== lastResolvedSig;
    lastResolvedSig = sig;
    computeMeta({ sides: sidesChanged, syntax: model.chunks.length < 2000 && E.resultLines(model).length < 3000 });
    sizePanes();
    updateStatus();
    scheduleDraw();
  }

  function save() {
    const s = E.stats(model);
    vscode.postMessage({ type: 'save', text: E.resultText(model), unresolved: s.changes + s.conflicts });
  }

  function bind() {
    const on = (id, ev, fn) => document.getElementById(id).addEventListener(ev, fn);
    on('prev', 'click', () => goto(-1));
    on('next', 'click', () => goto(1));
    on('applyLeft', 'click', () => act(() => E.applyNonConflicting(model, 'left')));
    on('applyRight', 'click', () => act(() => E.applyNonConflicting(model, 'right')));
    on('applyAll', 'click', () => act(() => E.applyNonConflicting(model, 'all')));
    on('undo', 'click', doUndo);
    on('sync', 'click', () => {
      syncOn = !syncOn;
      document.getElementById('sync').classList.toggle('on', syncOn);
      vscode.setState(Object.assign({}, vscode.getState() || {}, { syncOn }));
      if (syncOn) syncFrom('result');
    });
    on('ws', 'change', () => act(() => { model.wsMode = dom.ws.value; wordCache.clear(); E.rebuild(model); }));
    on('hl', 'change', () => { settings.highlight = dom.hl.value; fullRender(); });
    on('acceptLeft', 'click', () => vscode.postMessage({ type: 'acceptSide', side: 'ours' }));
    on('acceptRight', 'click', () => vscode.postMessage({ type: 'acceptSide', side: 'theirs' }));
    on('cancel', 'click', () => vscode.postMessage({ type: 'cancel' }));
    on('apply', 'click', save);
    on('bannerSave', 'click', (e) => { e.preventDefault(); save(); });
    on('bannerClose', 'click', () => { dom.banner.hidden = true; dom.banner.dataset.closed = '1'; });

    for (const g of [dom.gutL, dom.gutR]) {
      g.addEventListener('mousedown', (e) => e.preventDefault()); // keep textarea focus/caret
      g.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-act]');
        if (!b) return;
        const id = +b.dataset.id;
        const side = b.dataset.side;
        act(() => (b.dataset.act === 'apply' ? E.apply(model, id, side) : E.ignore(model, id, side)));
      });
      g.addEventListener('wheel', (e) => {
        panes.result.el.scrollTop += e.deltaY;
        e.preventDefault();
      }, { passive: false });
    }

    for (const w of ['left', 'result', 'right']) panes[w].el.addEventListener('scroll', () => onScroll(w), { passive: true });
    dom.ta.addEventListener('input', onInput);
    // VS Code forwards Cmd+Z into webviews as a native undo; use our own history instead
    dom.ta.addEventListener('beforeinput', (e) => {
      if (e.inputType === 'historyUndo') { e.preventDefault(); doUndo(); }
      else if (e.inputType === 'historyRedo') { e.preventDefault(); doRedo(); }
    });
    dom.ta.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        document.execCommand('insertText', false, '\t');
      }
    });
    window.addEventListener('resize', () => { sizePanes(); scheduleDraw(); });
    document.addEventListener('keydown', (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (e.altKey && e.key === 'ArrowDown') { goto(1); e.preventDefault(); }
      else if (e.altKey && e.key === 'ArrowUp') { goto(-1); e.preventDefault(); }
      else if (mod && e.key === 'Enter') { save(); e.preventDefault(); }
      else if (mod && !e.shiftKey && e.key.toLowerCase() === 'z') { doUndo(); e.preventDefault(); }
      else if (mod && ((e.shiftKey && e.key.toLowerCase() === 'z') || e.key.toLowerCase() === 'y')) { doRedo(); e.preventDefault(); }
    });
  }

  let statusTimer = null;
  function flashStatus(msg) {
    clearTimeout(statusTimer);
    const prev = dom.status.innerHTML;
    dom.status.innerHTML = `<span class="note">${escAttr(msg)}</span>`;
    statusTimer = setTimeout(() => { updateStatus(); void prev; }, 1800);
  }

  function header(side) {
    const name = side === 'left' ? info.labels.left : info.labels.right;
    const ci = side === 'left' ? info.labels.leftInfo : info.labels.rightInfo;
    const det = ci ? `${ci.hash} · ${ci.author} · ${ci.when}\n${ci.subject}` : '';
    const eol = model[side].exists ? (model[side].eol === '\r\n' ? 'CRLF' : 'LF') : '';
    return `<span class="lock" title="Read-only">🔒</span> Changes from <b>${escAttr(name)}</b>
      ${eol ? `<span class="pill">${eol}</span>` : ''}
      <span class="grow"></span>${ci ? `<a href="#" class="details" title="${escAttr(det)}" data-side="${side}">Show Details</a>` : ''}
      <div class="det" hidden>${escAttr(det).replace(/\n/g, '<br>')}</div>`;
  }

  function init(msg) {
    info = msg;
    settings = { highlight: msg.settings.highlightWords ? 'words' : 'lines' };
    TAB = msg.settings.tabSize || 4;
    buildDom();
    const fsz = msg.settings.fontSize || Math.max(13, (msg.settings.editorFontSize || 13) + 1);
    document.documentElement.style.setProperty('--ms-fs', fsz + 'px');
    measure();
    model = E.createModel({ base: msg.base, left: msg.left, right: msg.right }, { wsMode: msg.settings.wsMode });
    lang = S ? S.langFor(msg.path) : 'text';
    syn.left = S ? S.highlight(model.left.lines, lang) : [];
    syn.right = S ? S.highlight(model.right.lines, lang) : [];
    dom.ws.value = model.wsMode;
    dom.hl.value = settings.highlight;
    dom.headL.innerHTML = header('left');
    dom.headT.innerHTML = header('right');
    dom.headX.innerHTML = `Result <span class="muted path" title="${escAttr(msg.path)}">${escAttr(msg.path)}</span>
      ${msg.base === null ? '<span class="pill" title="File was added on both branches, there is no common base">no base</span>' : ''}
      <span class="grow"></span><a href="#" id="openFile" title="Open the working copy">Open file</a>`;
    for (const a of document.querySelectorAll('a.details')) {
      a.addEventListener('click', (e) => {
        e.preventDefault();
        const det = a.parentElement.querySelector('.det');
        det.hidden = !det.hidden;
        a.textContent = det.hidden ? 'Show Details' : 'Hide Details';
      });
    }
    document.getElementById('openFile').addEventListener('click', (e) => { e.preventDefault(); vscode.postMessage({ type: 'openFile' }); });
    bind();
    const st = vscode.getState() || {};
    if (st.syncOn === false) { syncOn = false; document.getElementById('sync').classList.remove('on'); }
    if (msg.settings.autoApply) { E.applyNonConflicting(model, 'all'); }
    lastResolvedSig = resolvedSig();
    fullRender();
    // jump to the first difference like Android Studio
    requestAnimationFrame(() => {
      sizePanes();
      const list = navTargets();
      if (list.length) scrollToChunk(list[0]);
      else scheduleDraw();
    });
  }

  window.addEventListener('message', (ev) => {
    const m = ev.data;
    if (m.type === 'init') init(m);
  });
  window.__mergeStudio = { get model() { return model; } }; // for tests
  vscode.postMessage({ type: 'ready' });
})();
