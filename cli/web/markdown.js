// Markdown para HTML, só o que os arquivos do Harness usam: títulos, parágrafos, listas
// (com caixas e níveis), tabelas, citações, blocos de código e o inline básico. Tudo é
// escapado antes; nenhum HTML do arquivo passa. Roda no navegador e no Node (testes).
import { highlight } from './highlight.js';

export function renderMarkdown(source) {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const html = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    const fence = /^\s*(`{3,})(.*)$/.exec(line);
    if (fence) {
      const body = [];
      index++;
      while (index < lines.length && !new RegExp(`^\\s*${fence[1]}\\s*$`).test(lines[index])) body.push(lines[index++]);
      index++;
      html.push(codeBlock(body.join('\n'), fence[2]));
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = Math.min(heading[1].length + 1, 6);
      html.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      index++;
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      html.push('<hr>');
      index++;
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const rows = [];
      while (index < lines.length && /^\s*\|/.test(lines[index])) rows.push(lines[index++]);
      html.push(table(rows));
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quote = [];
      while (index < lines.length && /^\s*>/.test(lines[index])) quote.push(lines[index++].replace(/^\s*>\s?/, ''));
      html.push(`<blockquote>${renderMarkdown(quote.join('\n'))}</blockquote>`);
      continue;
    }
    if (isItem(line)) {
      const block = [];
      while (index < lines.length && (isItem(lines[index]) || /^\s+\S/.test(lines[index]) || (lines[index] === '' && continuesList(lines, index)))) {
        block.push(lines[index++]);
      }
      html.push(list(block));
      continue;
    }
    if (line.trim() === '') {
      index++;
      continue;
    }
    const paragraph = [];
    while (index < lines.length && lines[index].trim() !== '' && !startsBlock(lines[index])) paragraph.push(lines[index++].trim());
    html.push(`<p>${inline(paragraph.join(' '))}</p>`);
  }
  return html.join('\n');
}

function isItem(line) {
  return /^\s*([-*]|\d+\.)\s+/.test(line);
}

function continuesList(lines, index) {
  const next = lines.slice(index + 1).find((line) => line.trim() !== '');
  return next !== undefined && (isItem(next) || /^\s{2,}\S/.test(next));
}

function startsBlock(line) {
  return /^(#{1,6}\s|\s*```|\s*\||\s*>)/.test(line) || isItem(line);
}

// Listas aninhadas pelo recuo. Uma linha recuada sem marcador continua o item cujo conteúdo
// começa naquela coluna ou antes: em "- [ ] M1" seguido de "  1. passo" e "  Esperado: ...",
// o "Esperado" é do M1, não do passo. Texto e sublistas ficam na ordem do arquivo.
function list(lines) {
  const root = { indent: -1, content: 0, blocks: [] };
  const stack = [root];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const fence = /^(\s*)(`{3,})(.*)$/.exec(line);
    if (fence && stack.length > 1) {
      const body = [];
      while (++index < lines.length && !new RegExp(`^\\s*${fence[2]}\\s*$`).test(lines[index])) {
        body.push(lines[index].startsWith(fence[1]) ? lines[index].slice(fence[1].length) : lines[index].trimStart());
      }
      const column = fence[1].length;
      while (stack.length > 2 && stack[stack.length - 1].content > column) stack.pop();
      stack[stack.length - 1].blocks.push({ code: body.join('\n'), lang: fence[3] });
      continue;
    }
    const item = /^(\s*)([-*]|\d+\.)(\s+)(.*)$/.exec(line);
    if (!item) {
      if (line.trim() === '') {
        addText(stack[stack.length - 1], '');
        continue;
      }
      const column = /^\s*/.exec(line)[0].length;
      while (stack.length > 2 && stack[stack.length - 1].content > column) stack.pop();
      addText(stack[stack.length - 1], line.trim());
      continue;
    }
    const indent = item[1].length;
    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop();
    const node = { indent, content: indent + item[2].length + item[3].length, ordered: /\d/.test(item[2]), head: item[4], blocks: [] };
    addItem(stack[stack.length - 1], node);
    stack.push(node);
  }
  return root.blocks.map(renderBlock).join('');
}

function addText(node, text) {
  const last = node.blocks[node.blocks.length - 1];
  if (last?.text) last.text.push(text);
  else if (text !== '') node.blocks.push({ text: [text] });
}

function addItem(parent, node) {
  const last = parent.blocks[parent.blocks.length - 1];
  if (last?.items && last.ordered === node.ordered) last.items.push(node);
  else parent.blocks.push({ items: [node], ordered: node.ordered });
}

function renderBlock(block) {
  if (block.code !== undefined) return codeBlock(block.code, block.lang);
  if (block.text) {
    return block.text
      .join('\n')
      .split(/\n{2,}/)
      .map((chunk) => chunk.trim())
      .filter(Boolean)
      .map((chunk) => `<p>${inline(chunk.replace(/\n/g, ' '))}</p>`)
      .join('');
  }
  const tag = block.ordered ? 'ol' : 'ul';
  const items = block.items
    .map((item) => {
      const box = /^\[( |x|X)\]\s+(.*)$/.exec(item.head);
      const head = box
        ? `<label class="task"><input type="checkbox" disabled${box[1] === ' ' ? '' : ' checked'}> <span>${inline(box[2])}</span></label>`
        : inline(item.head);
      return `<li${box ? ' class="has-task"' : ''}>${head}${item.blocks.map(renderBlock).join('')}</li>`;
    })
    .join('');
  return `<${tag}>${items}</${tag}>`;
}

function table(rows) {
  const cells = (row) => {
    const trimmed = row.trim().replace(/^\|/, '').replace(/\|$/, '');
    return trimmed.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
  };
  const separator = rows.length > 1 && /^\s*\|?\s*:?-{2,}/.test(rows[1]);
  const head = separator ? `<thead><tr>${cells(rows[0]).map((cell) => `<th>${inline(cell)}</th>`).join('')}</tr></thead>` : '';
  const body = (separator ? rows.slice(2) : rows).map((row) => `<tr>${cells(row).map((cell) => `<td>${inline(cell)}</td>`).join('')}</tr>`).join('');
  return `<div class="table"><table>${head}<tbody>${body}</tbody></table></div>`;
}

export function inline(text) {
  const codes = [];
  let html = escape(text).replace(/`([^`]+)`/g, (_, code) => {
    codes.push(`<code>${code}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  html = html
    // A evidência de um critério E, servida pelo quadro: a imagem aparece, e abre inteira no clique.
    .replace(/!\[([^\]]*)\]\((\/api\/evidence\?[^)\s]+)\)/g, (_, alt, src) => `<a href="${src}" target="_blank" rel="noopener"><img class="evidence" src="${src}" alt="${alt}"></a>`)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) =>
      /^https?:\/\//.test(href) || /^\/api\/evidence\?/.test(href)
        ? `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`
        : `<span class="ref" title="${href}">${label}</span>`,
    )
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/(^|[^_\w])_([^_\s][^_]*?)_(?!\w)/g, '$1<em>$2</em>');
  return html.replace(/\u0000(\d+)\u0000/g, (_, n) => codes[Number(n)]);
}

// O bloco de código com o realce e o botão de copiar. O clique é tratado uma vez só, no
// documento (app.js), porque o HTML entra pronto na página.
function codeBlock(code, lang = '') {
  return `<div class="code-block"><button type="button" class="copy-code" title="Copiar o conteúdo">Copiar</button><pre><code>${highlight(code, lang)}</code></pre></div>`;
}

export function escape(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Separa o front matter do corpo, para a página mostrar os campos à parte.
export function splitFrontMatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) return { fields: [], body: text };
  const fields = match[1]
    .split(/\r?\n/)
    .map((line) => /^(\w+):\s*(.*?)(\s+#\s.*)?$/.exec(line))
    .filter(Boolean)
    .map(([, key, value]) => [key, value]);
  return { fields, body: text.slice(match[0].length) };
}
