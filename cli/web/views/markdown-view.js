import { renderMarkdown, splitFrontMatter } from '../markdown.js';
import { html } from '../lib.js';

// Um documento do projeto: os campos do front matter à parte, o selo do resultado ou do
// veredito, se houver, e o Markdown já escapado pelo renderMarkdown.
export function MarkdownDoc({ text, docRef, onChange }) {
  const { fields, body } = splitFrontMatter(text ?? '');
  const result = /^- \*\*(Resultado|Veredito):\*\*\s*(.+)$/m.exec(body);
  return html`
    <div class="doc" ref=${docRef} onChange=${onChange}>
      ${result && html`<div class=${`verdict v-${result[2].split(/\s/)[0].toLowerCase()}`}>${result[1]}: ${result[2]}</div>`}
      ${fields.length > 0 &&
      html`<div class="fields">${fields.map(([key, value]) => html`<span><b>${key}</b> ${value || '—'}</span>`)}</div>`}
      <div dangerouslySetInnerHTML=${{ __html: renderMarkdown(body) }}></div>
    </div>
  `;
}
