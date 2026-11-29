import { html } from '../lib.js';

// O título de cada tela, com uma linha que diz o que ela mostra e, à direita, o que for da
// tela (contagens, botões).
export function PageHead({ title, subtitle, children }) {
  return html`
    <header class="page-head">
      <div>
        <h1>${title}</h1>
        ${subtitle && html`<p>${subtitle}</p>`}
      </div>
      ${children && html`<div class="page-side">${children}</div>`}
    </header>
  `;
}
