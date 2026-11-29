import { escape } from './markdown.js';

// Realce simples dos blocos de código, sem biblioteca: comandos de terminal (o padrão, porque
// é o que a preparação e a checklist mais têm), código (Rust, JS, TS, JSON) e configuração
// (TOML, YAML, INI). Cada trecho reconhecido vira um <span class="tok-…">; o resto só é escapado.

const SHELL = new RegExp(
  [
    String.raw`(?<c>(?<=^|\s)#.*$)`,
    String.raw`(?<s>"(?:[^"\\\n]|\\.)*"|'[^'\n]*')`,
    String.raw`(?<v>\$(?:env:)?[A-Za-z_]\w*)`,
    String.raw`(?<f>(?<=^|\s)--?[A-Za-z][\w-]*)`,
    String.raw`(?<k>(?<=^\s*|[|;(]\s*|&&\s*)[A-Za-z_.][\w.\-\/\\]*)`,
  ].join('|'),
  'gm',
);

const KEYWORDS = [
  'fn', 'let', 'mut', 'pub', 'struct', 'impl', 'enum', 'trait', 'use', 'mod', 'match', 'if', 'else', 'for',
  'while', 'loop', 'return', 'const', 'static', 'async', 'await', 'self', 'Self', 'crate', 'super', 'where',
  'type', 'as', 'in', 'ref', 'move', 'true', 'false', 'null', 'function', 'var', 'export', 'import', 'from',
  'default', 'class', 'new', 'this', 'undefined', 'typeof', 'of', 'try', 'catch', 'throw', 'interface',
];

function codePattern(lang) {
  // No Rust, a aspa simples é um caractere ('a', '\n') ou um tempo de vida ('a), nunca uma string.
  const single = lang === 'rust' || lang === 'rs' ? String.raw`'(?:\\.|[^'\\\n])'` : String.raw`'(?:[^'\\\n]|\\.)*'`;
  return new RegExp(
    [
      String.raw`(?<c>\/\/.*$|\/\*[\s\S]*?\*\/)`,
      String.raw`(?<m>#!?\[[^\]\n]*\])`,
      String.raw`(?<s>"(?:[^"\\\n]|\\.)*"|${single}|` + '`(?:[^`\\\\]|\\\\.)*`)',
      String.raw`(?<k>\b(?:${KEYWORDS.join('|')})\b)`,
      String.raw`(?<t>\b[A-Z][A-Za-z0-9_]*\b)`,
      String.raw`(?<n>\b\d[\d_]*(?:\.\d+)?\b)`,
    ].join('|'),
    'gm',
  );
}

const CONFIG = new RegExp(
  [
    String.raw`(?<c>#.*$)`,
    String.raw`(?<m>^\s*\[\[?[^\]\n]*\]\]?)`,
    String.raw`(?<v>^\s*[\w.\-"]+(?=\s*[=:]))`,
    String.raw`(?<s>"(?:[^"\\\n]|\\.)*"|'[^'\n]*')`,
    String.raw`(?<k>\b(?:true|false|null)\b)`,
    String.raw`(?<n>\b\d[\d_.:-]*\b)`,
  ].join('|'),
  'gm',
);

const CODE_LANGS = new Set(['rust', 'rs', 'js', 'javascript', 'jsx', 'mjs', 'ts', 'typescript', 'tsx', 'json', 'go', 'c', 'cpp', 'java', 'cs', 'kotlin', 'swift']);
const CONFIG_LANGS = new Set(['toml', 'yaml', 'yml', 'ini', 'env', 'properties']);
const PLAIN_LANGS = new Set(['text', 'txt', 'plain', 'diff', 'md', 'markdown']);

function patternFor(lang) {
  if (CODE_LANGS.has(lang)) return codePattern(lang);
  if (CONFIG_LANGS.has(lang)) return CONFIG;
  if (PLAIN_LANGS.has(lang)) return null;
  return SHELL;
}

export function highlight(code, info = '') {
  const lang = info.trim().split(/\s+/)[0].toLowerCase();
  const pattern = patternFor(lang);
  if (!pattern) return escape(code);
  let html = '';
  let last = 0;
  pattern.lastIndex = 0;
  for (const match of code.matchAll(pattern)) {
    if (match[0] === '') continue;
    const kind = Object.keys(match.groups).find((name) => match.groups[name] !== undefined);
    html += escape(code.slice(last, match.index)) + `<span class="tok-${kind}">${escape(match[0])}</span>`;
    last = match.index + match[0].length;
  }
  return html + escape(code.slice(last));
}
