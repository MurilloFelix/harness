import { renderMarkdown, splitFrontMatter } from '../markdown.js';
import { html } from '../lib.js';

// Um documento do projeto, com o Markdown já escapado pelo renderMarkdown. `fields` mostra os
// campos do front matter e `title` mantém o primeiro título `#`: os dois saem quando a tela já
// mostra essas informações em outro lugar (o card aberto, por exemplo).
export function MarkdownDoc({ text, docRef, onChange, fields: showFields = true, title = true }) {
  const { fields, body: raw } = splitFrontMatter(text ?? '');
  const body = title ? raw : raw.replace(/^\s*# [^\n]*\n/, '');
  const result = /^- \*\*(Resultado|Veredito):\*\*\s*(.+)$/m.exec(body);
  return html`
    <div class="doc" ref=${docRef} onChange=${onChange}>
      ${result && html`<div class=${`verdict v-${result[2].split(/\s/)[0].toLowerCase()}`}>${result[1]}: ${result[2]}</div>`}
      ${showFields &&
      fields.length > 0 &&
      html`<div class="fields">${fields.map(([key, value]) => html`<span><b>${key}</b> ${value || '—'}</span>`)}</div>`}
      <div dangerouslySetInnerHTML=${{ __html: renderMarkdown(body) }}></div>
    </div>
  `;
}
