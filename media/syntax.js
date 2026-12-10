/*
 * Merge Studio – tiny line-based syntax highlighter (IntelliJ-like colours).
 * highlight(lines, lang) -> array (per line) of [start, end, cls] tokens.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MergeSyntax = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const KW = {
    js: 'await async break case catch class const continue debugger default delete do else export extends finally for from function get if import in instanceof let new of return set static super switch this throw try typeof var void while with yield',
    ts: 'abstract any as boolean declare enum implements interface keyof namespace never number private protected public readonly string type unknown',
    java: 'abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for if implements import instanceof int interface long native new package private protected public return short static super switch synchronized this throw throws transient try void volatile while var record',
    kotlin: 'as break class continue do else false for fun if in interface is null object package return super this throw true try typealias val var when while by companion data enum inner internal lateinit open override private protected public sealed suspend import',
    dart: 'abstract as assert async await break case catch class const continue covariant default deferred do dynamic else enum export extends extension external factory final finally for get if implements import in is late library mixin new null on operator part required rethrow return set show static super switch sync this throw try typedef var void while with yield',
    py: 'and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield None True False self',
    go: 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var',
    c: 'auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while bool class namespace public private protected template typename virtual override nullptr new delete this using',
    swift: 'associatedtype class deinit enum extension fileprivate func import init inout internal let open operator private protocol public static struct subscript typealias var break case continue default defer do else fallthrough for guard if in repeat return switch where while as catch is rethrows super self throw throws try async await',
    rust: 'as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while',
    php: 'abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile extends final finally fn for foreach function global goto if implements include instanceof insteadof interface isset list match namespace new or print private protected public require return static switch throw trait try unset use var while yield',
    sh: 'if then else elif fi case esac for while until do done in function return local export set unset',
    sql: 'select from where and or not insert into values update set delete create table drop alter add join left right inner outer on group by order having limit as null is primary key',
  };
  const LITERALS = new Set(['true', 'false', 'null', 'undefined', 'NaN', 'nil', 'None', 'True', 'False']);

  const EXT = {
    js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', ts: 'ts', tsx: 'ts', java: 'java', kt: 'kotlin', kts: 'kotlin', gradle: 'kotlin',
    dart: 'dart', py: 'py', go: 'go', c: 'c', h: 'c', cpp: 'c', cc: 'c', hpp: 'c', cs: 'c', m: 'c', swift: 'swift', rs: 'rust',
    php: 'php', sh: 'sh', bash: 'sh', zsh: 'sh', sql: 'sql', json: 'json', yaml: 'yaml', yml: 'yaml', md: 'md', markdown: 'md',
    xml: 'xml', html: 'xml', htm: 'xml', svg: 'xml', vue: 'xml', css: 'css', scss: 'css', less: 'css', properties: 'props', toml: 'props', ini: 'props', env: 'props',
  };

  function langFor(path) {
    const name = path.split('/').pop().toLowerCase();
    if (name === 'dockerfile' || name === 'makefile') return 'sh';
    const ext = name.indexOf('.') >= 0 ? name.split('.').pop() : '';
    return EXT[ext] || 'text';
  }

  function kwSet(lang) {
    if (lang === 'ts') return new Set((KW.js + ' ' + KW.ts).split(' '));
    if (lang === 'sql') return new Set(KW.sql.split(' ').concat(KW.sql.toUpperCase().split(' ')));
    return new Set((KW[lang] || '').split(' ').filter(Boolean));
  }

  const lineComment = { js: '//', ts: '//', java: '//', kotlin: '//', dart: '//', go: '//', c: '//', swift: '//', rust: '//', php: '//', py: '#', sh: '#', yaml: '#', props: '#', sql: '--', css: null };
  const blockComment = { js: 1, ts: 1, java: 1, kotlin: 1, dart: 1, go: 1, c: 1, swift: 1, rust: 1, php: 1, css: 1 };

  function highlight(lines, lang) {
    const out = new Array(lines.length);
    if (lang === 'text' || lines.length > 50000) { for (let i = 0; i < lines.length; i++) out[i] = []; return out; }
    const kws = kwSet(lang);
    const lc = lineComment[lang];
    const bc = !!blockComment[lang];
    let inBlock = false;   // inside /* */
    let inTpl = false;     // inside a multi-line JS template string or """ string
    let inXmlComment = false;
    for (let li = 0; li < lines.length; li++) {
      const s = lines[li];
      const toks = [];
      let i = 0;
      const n = s.length;
      const push = (a, b, c) => { if (b > a) toks.push([a, b, c]); };

      if (lang === 'md') {
        if (/^\s*#{1,6}\s/.test(s)) push(0, n, 'tk-head');
        else if (/^\s*([-*+]|\d+\.)\s/.test(s)) { const m = s.match(/^\s*([-*+]|\d+\.)/); push(0, m[0].length, 'tk-kw'); }
        const re = /`[^`]*`/g; let m;
        while ((m = re.exec(s))) push(m.index, m.index + m[0].length, 'tk-str');
        out[li] = toks; continue;
      }
      if (lang === 'xml') {
        while (i < n) {
          if (inXmlComment) {
            const e = s.indexOf('-->', i);
            const end = e < 0 ? n : e + 3;
            push(i, end, 'tk-com'); i = end; if (e >= 0) inXmlComment = false; continue;
          }
          if (s.startsWith('<!--', i)) { inXmlComment = true; continue; }
          if (s[i] === '<') {
            const m = /^<\/?[\w:.-]+/.exec(s.slice(i));
            if (m) { push(i, i + m[0].length, 'tk-tag'); i += m[0].length; continue; }
          }
          if (s[i] === '"' || s[i] === "'") {
            const q = s[i]; const e = s.indexOf(q, i + 1); const end = e < 0 ? n : e + 1;
            push(i, end, 'tk-str'); i = end; continue;
          }
          const m = /^[\w:-]+(?==)/.exec(s.slice(i));
          if (m && /[\s<]/.test(s[i - 1] || ' ')) { push(i, i + m[0].length, 'tk-attr'); i += m[0].length; continue; }
          i++;
        }
        out[li] = toks; continue;
      }

      // YAML / properties keys
      if (lang === 'yaml' || lang === 'props') {
        const m = /^(\s*-?\s*)([\w.\-"' ]+?)(\s*[:=])/.exec(s);
        if (m && !/^\s*#/.test(s)) { push(m[1].length, m[1].length + m[2].length, 'tk-key'); i = m[0].length; }
      }

      while (i < n) {
        const ch = s[i];
        if (inBlock) {
          const e = s.indexOf('*/', i);
          const end = e < 0 ? n : e + 2;
          push(i, end, 'tk-com'); i = end; if (e >= 0) inBlock = false; continue;
        }
        if (inTpl) {
          let j = i;
          while (j < n && s[j] !== '`') { if (s[j] === '\\') j++; j++; }
          push(i, Math.min(j + 1, n), 'tk-str'); i = j + 1; if (j < n) inTpl = false; continue;
        }
        if (bc && ch === '/' && s[i + 1] === '*') { inBlock = true; continue; }
        if (lc && s.startsWith(lc, i) && (lc !== '#' || i === 0 || /\s/.test(s[i - 1]))) { push(i, n, 'tk-com'); break; }
        if (ch === '"' || ch === "'" || ch === '`') {
          if (ch === '`' && (lang === 'js' || lang === 'ts')) { inTpl = true; i++; push(i - 1, i, 'tk-str'); continue; }
          let j = i + 1;
          while (j < n && s[j] !== ch) { if (s[j] === '\\') j++; j++; }
          const end = Math.min(j + 1, n);
          // JSON keys
          if (lang === 'json' && /^\s*:/.test(s.slice(end))) push(i, end, 'tk-key');
          else push(i, end, 'tk-str');
          i = end; continue;
        }
        if (/[0-9]/.test(ch) && !/[\w$]/.test(s[i - 1] || '')) {
          const m = /^(0x[0-9a-f]+|\d[\d_]*(\.\d+)?(e[+-]?\d+)?)[a-z]*/i.exec(s.slice(i));
          push(i, i + m[0].length, 'tk-num'); i += m[0].length; continue;
        }
        if (/[A-Za-z_$@]/.test(ch)) {
          const m = /^[@$]?[A-Za-z_$][\w$]*/.exec(s.slice(i));
          const w = m[0];
          const after = s.slice(i + w.length);
          if (kws.has(w)) push(i, i + w.length, 'tk-kw');
          else if (LITERALS.has(w)) push(i, i + w.length, 'tk-kw');
          else if (w[0] === '@') push(i, i + w.length, 'tk-ann');
          else if (/^\s*\(/.test(after)) push(i, i + w.length, 'tk-fn');
          else if (s[i - 1] === '.' ) push(i, i + w.length, 'tk-prop');
          else if (/^[A-Z][a-z]/.test(w) && lang !== 'json') push(i, i + w.length, 'tk-type');
          i += w.length; continue;
        }
        i++;
      }
      out[li] = toks;
    }
    return out;
  }

  return { highlight, langFor };
});
