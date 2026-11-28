// Leitura dos trechos de Markdown que os modelos do Harness fixam: seções `## Título`,
// campos `- **Rótulo:** valor` e caixas `- [ ]`.

export function normalize(text) {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

// O título casa pelo começo, para "Decisões para o dono" achar "Decisões para o dono (na aprovação)".
export function section(markdown, title) {
  const wanted = normalize(title);
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => /^## /.test(line) && normalize(line.slice(3)).startsWith(wanted));
  if (start < 0) return null;
  const end = lines.findIndex((line, index) => index > start && /^## /.test(line));
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n');
}

export function field(markdown, label) {
  const wanted = normalize(label);
  for (const line of markdown.split(/\r?\n/)) {
    const match = /^\s*- \*\*(.+?):\*\*\s*(.*)$/.exec(line);
    if (match && normalize(match[1]) === wanted) return match[2].trim();
  }
  return null;
}

// Só as caixas do primeiro nível: os subitens recuados são resposta ou contexto do item.
export function topLevelBoxes(markdown) {
  const boxes = { open: 0, done: 0 };
  for (const line of (markdown ?? '').split(/\r?\n/)) {
    const match = /^- \[( |x|X)\]/.exec(line);
    if (match) match[1] === ' ' ? boxes.open++ : boxes.done++;
  }
  return boxes;
}
