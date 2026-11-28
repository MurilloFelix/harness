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

// Linhas fora de blocos de código (``` ou ````), com o número da linha no arquivo.
export function linesOutsideFences(markdown) {
  const result = [];
  let fence = null;
  markdown.split(/\r?\n/).forEach((text, index) => {
    const marker = /^\s*(`{3,})/.exec(text)?.[1];
    if (marker && (fence === null || marker.length >= fence.length)) {
      fence = fence === null ? marker : null;
      return;
    }
    if (fence === null) result.push({ text, number: index + 1 });
  });
  return result;
}

// Itens de primeiro nível (`- ...`) com as linhas recuadas que vêm abaixo deles.
export function topLevelItems(lines) {
  const items = [];
  let current = null;
  for (const line of lines) {
    if (/^- /.test(line.text)) {
      current = { first: line, text: line.text };
      items.push(current);
    } else if (/^#{1,6} /.test(line.text)) {
      current = null;
    } else if (current && (/^\s/.test(line.text) || line.text === '')) {
      current.text += `\n${line.text}`;
    } else {
      current = null;
    }
  }
  return items;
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

// As linhas de uma seção `##` (nível 2) ou subseção `###` (nível 3), até o próximo título do
// mesmo nível ou acima. O título casa pelo começo, sem acento nem caixa.
export function headingLines(lines, level, title) {
  const wanted = normalize(title);
  const marker = '#'.repeat(level);
  const start = lines.findIndex(({ text }) => text.startsWith(`${marker} `) && normalize(text.slice(level + 1)).startsWith(wanted));
  if (start < 0) return null;
  const stop = new RegExp(`^#{1,${level}} `);
  const end = lines.findIndex(({ text }, index) => index > start && stop.test(text));
  return lines.slice(start + 1, end < 0 ? undefined : end);
}
