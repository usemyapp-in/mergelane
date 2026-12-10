/* Conflicts dialog (Android Studio style). */
(function () {
  'use strict';
  const vscode = acquireVsCodeApi();
  const app = document.getElementById('app');
  const saved = vscode.getState() || {};
  let data = null;
  let selected = new Set();
  let anchor = null;
  let group = !!saved.group;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (f) => {
    if (f.binary) return '🖼';
    const ext = f.path.split('.').pop().toLowerCase();
    return { js: 'JS', ts: 'TS', json: '{}', md: 'M↓', yaml: 'Y', yml: 'Y', kt: 'K', java: 'J', dart: 'D', xml: '<>', gradle: 'G' }[ext] || '≡';
  };
  const opText = (op) => ({ merge: 'Merging', rebase: 'Rebasing', 'cherry-pick': 'Cherry-picking', revert: 'Reverting' }[op] || 'Merging');

  function orderedFiles() {
    const files = data.files.slice();
    if (group) files.sort((a, b) => dirOf(a.path).localeCompare(dirOf(b.path)) || a.path.localeCompare(b.path));
    return files;
  }
  const dirOf = (p) => (p.lastIndexOf('/') >= 0 ? p.slice(0, p.lastIndexOf('/')) : '');
  const nameOf = (p) => p.slice(p.lastIndexOf('/') + 1);

  function render() {
    if (!data) { app.innerHTML = '<div class="empty muted">Loading…</div>'; return; }
    const files = orderedFiles();
    selected = new Set([...selected].filter((p) => files.some((f) => f.path === p)));
    if (!selected.size && files.length) selected.add(files[0].path);

    let header;
    if (data.operation === 'rebase') header = `Rebasing <b>${esc(data.theirs)}</b> onto <b>${esc(data.ours)}</b>`;
    else if (data.operation) header = `${opText(data.operation)} <b>${esc(data.theirs)}</b> into branch <b>${esc(data.ours)}</b>`;
    else header = `Repository <b>${esc(data.repoName)}</b>`;

    let body;
    if (!files.length) {
      body = `<div class="table-wrap"><div class="empty">
        <div class="check">✓</div>
        <div class="big">All conflicts resolved</div>
        <div class="muted">${data.operation ? 'You can now commit the result.' : 'Nothing to merge.'}</div>
      </div></div>`;
    } else {
      let rows = '';
      let lastDir = null;
      for (const f of files) {
        const d = dirOf(f.path);
        if (group && d !== lastDir) {
          rows += `<tr class="group"><td colspan="3">📁 ${esc(d || '(root)')}</td></tr>`;
          lastDir = d;
        }
        const tag = f.binary ? '<span class="tag">binary</span>' : '';
        rows += `<tr data-path="${esc(f.path)}" class="${selected.has(f.path) ? 'sel' : ''}">
          <td title="${esc(f.path)}"><span class="ico">${icon(f)}</span><span class="name">${esc(nameOf(f.path))}</span>${group ? '' : `<span class="dir">${esc(d)}</span>`}${tag}</td>
          <td class="col-status"><span class="status-${f.yours}">${f.yours}</span></td>
          <td class="col-status"><span class="status-${f.theirs}">${f.theirs}</span></td>
        </tr>`;
      }
      body = `<div class="table-wrap" tabindex="0"><table>
        <thead><tr><th>Name</th><th class="col-status" title="${esc(data.ours)}">Yours (${esc(data.ours)})</th><th class="col-status" title="${esc(data.theirs)}">Theirs (${esc(data.theirs)})</th></tr></thead>
        <tbody>${rows}</tbody></table></div>`;
    }

    const one = selected.size === 1;
    const sel = files.find((f) => selected.has(f.path));
    const finishLabel = { merge: 'Commit Merge', rebase: 'Continue Rebase', 'cherry-pick': 'Continue Cherry-pick', revert: 'Continue Revert' }[data.operation] || 'Commit';
    app.innerHTML = `
      <div class="title">${header}</div>
      <div class="main">
        ${body}
        <div class="side">
          ${files.length ? `
          <button id="yours" ${selected.size ? '' : 'disabled'}>Accept Yours</button>
          <button id="theirs" ${selected.size ? '' : 'disabled'}>Accept Theirs</button>
          <button id="merge" class="primary" ${one ? '' : 'disabled'}>${sel && !sel.mergeable ? 'Resolve…' : 'Merge…'}</button>
          ` : `<button id="finish" class="primary" ${data.operation ? '' : 'disabled'}>${finishLabel}</button>`}
        </div>
      </div>
      <div class="footer">
        <label><input type="checkbox" id="group" ${group ? 'checked' : ''}> Group files by directory</label>
        <span class="muted">${files.length ? `${files.length} file${files.length === 1 ? '' : 's'} with conflicts` : ''}</span>
        <span class="spacer"></span>
        ${data.operation ? `<button id="abort">Abort ${esc(data.operation)}</button>` : ''}
        <button id="refresh" title="Refresh">↻</button>
        <button id="close">Close</button>
      </div>`;
    bind();
  }

  function bind() {
    const $ = (id) => document.getElementById(id);
    const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };
    on('yours', () => vscode.postMessage({ type: 'accept', side: 'ours', paths: [...selected] }));
    on('theirs', () => vscode.postMessage({ type: 'accept', side: 'theirs', paths: [...selected] }));
    on('merge', () => vscode.postMessage({ type: 'merge', path: [...selected][0] }));
    on('finish', () => vscode.postMessage({ type: 'finish' }));
    on('abort', () => vscode.postMessage({ type: 'abort' }));
    on('refresh', () => vscode.postMessage({ type: 'refresh' }));
    on('close', () => vscode.postMessage({ type: 'close' }));
    const g = $('group');
    if (g) g.addEventListener('change', () => { group = g.checked; vscode.setState({ group }); render(); });

    for (const tr of app.querySelectorAll('tbody tr[data-path]')) {
      tr.addEventListener('mousedown', (e) => {
        const p = tr.dataset.path;
        const files = orderedFiles().map((f) => f.path);
        if (e.shiftKey && anchor) {
          const a = files.indexOf(anchor), b = files.indexOf(p);
          selected = new Set(files.slice(Math.min(a, b), Math.max(a, b) + 1));
        } else if (e.metaKey || e.ctrlKey) {
          if (selected.has(p)) selected.delete(p); else selected.add(p);
          anchor = p;
        } else {
          selected = new Set([p]);
          anchor = p;
        }
        render();
        const wrap = app.querySelector('.table-wrap');
        if (wrap) wrap.focus();
      });
      tr.addEventListener('dblclick', () => vscode.postMessage({ type: 'merge', path: tr.dataset.path }));
    }
  }

  document.addEventListener('keydown', (e) => {
    if (!data || !data.files.length) return;
    const files = orderedFiles().map((f) => f.path);
    const cur = files.indexOf([...selected].pop());
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const next = Math.max(0, Math.min(files.length - 1, cur + (e.key === 'ArrowDown' ? 1 : -1)));
      selected = new Set([files[next]]);
      anchor = files[next];
      render();
      const row = app.querySelector('tr.sel');
      if (row) row.scrollIntoView({ block: 'nearest' });
      const wrap = app.querySelector('.table-wrap'); if (wrap) wrap.focus();
      e.preventDefault();
    } else if (e.key === 'Enter' && selected.size === 1) {
      vscode.postMessage({ type: 'merge', path: [...selected][0] });
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
      selected = new Set(files); render(); e.preventDefault();
    }
  });

  window.addEventListener('message', (ev) => {
    if (ev.data.type === 'data') { data = ev.data; render(); }
  });
  render();
  vscode.postMessage({ type: 'ready' });
})();
