'use strict';
const vscode = require('vscode');
const crypto = require('crypto');

function nonce() { return crypto.randomBytes(16).toString('base64').replace(/[^A-Za-z0-9]/g, ''); }

/** Build webview HTML with a strict CSP that loads scripts/styles from /media. */
function html(webview, extUri, { title, scripts, styles }) {
  const n = nonce();
  const uri = (f) => webview.asWebviewUri(vscode.Uri.joinPath(extUri, 'media', f));
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${n}'; font-src ${webview.cspSource}; img-src ${webview.cspSource} data:;">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title>
${styles.map((s) => `<link rel="stylesheet" href="${uri(s)}">`).join('\n')}
</head>
<body>
<div id="app"></div>
${scripts.map((s) => `<script nonce="${n}" src="${uri(s)}"></script>`).join('\n')}
</body>
</html>`;
}

module.exports = { html };
