const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

// Só o subconjunto de YAML que os modelos do Harness usam: `chave: valor`, listas `[a, b]`
// e comentários `# ...` depois do valor.
export function parseFrontMatter(text) {
  const match = FRONT_MATTER.exec(text);
  if (!match) return { data: {}, body: text };
  return { data: parseFlatYaml(match[1]), body: text.slice(match[0].length) };
}

// O mesmo subconjunto, para arquivos YAML inteiros como o harness.yml.
export function parseFlatYaml(text) {
  const data = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = stripComment(rawLine);
    const separator = line.indexOf(':');
    if (separator < 0 || /^\s/.test(line)) continue;
    const key = line.slice(0, separator).trim();
    if (key) data[key] = parseValue(line.slice(separator + 1).trim());
  }
  return data;
}

// `#` só abre comentário com espaço depois, para não cortar títulos como "Card #3".
function stripComment(line) {
  return line.replace(/\s+#\s.*$/, '').replace(/^#\s.*$/, '').trimEnd();
}

function parseValue(raw) {
  if (raw === '') return null;
  if (raw.startsWith('[') && raw.endsWith(']')) {
    const inner = raw.slice(1, -1).trim();
    return inner === '' ? [] : inner.split(',').map((item) => parseScalar(item.trim()));
  }
  return parseScalar(raw);
}

function parseScalar(raw) {
  if (/^".*"$|^'.*'$/.test(raw)) return raw.slice(1, -1);
  if (/^-?\d+$/.test(raw)) return Number(raw);
  return raw;
}
