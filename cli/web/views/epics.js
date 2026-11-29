import { useEffect, useState } from '../vendor/preact-htm.mjs';
import { api, html } from '../lib.js';
import { MarkdownDoc } from './markdown-view.js';
import { PageHead } from './page-head.js';

// A lista dos épicos: status, progresso, requisitos sem card e os cards de cada um.
export function Epics({ data, onOpenCard, onOpenEpic }) {
  const { board, coverage } = data;
  if (board.epics.length === 0) {
    return html`<section class="epics"><${PageHead} title="Épicos" subtitle="Os marcos do projeto: cada um com o progresso e os cards que o entregam." /><p class="muted">Nenhum épico ainda. Para começar um, peça o /spec no chat do agente.</p></section>`;
  }
  return html`
    <section class="epics">
      <${PageHead} title="Épicos" subtitle="Os marcos do projeto: cada um com o progresso e os cards que o entregam." />
      ${board.epics.map((epic) => {
        const cards = board.cards.filter((card) => card.epico === epic.slug);
        const done = cards.filter((card) => card.column === 'feito').length;
        const uncovered = Object.entries(coverage[epic.slug] ?? {}).filter(([, ids]) => ids.length === 0).map(([id]) => id);
        return html`
          <article class="epic" key=${epic.slug}>
            <header>
              <button class="link" onClick=${() => onOpenEpic(epic.slug)}>${epic.titulo}</button>
              <span class=${`badge status-${epic.status ?? 'antigo'}`}>${epic.status ?? 'formato antigo'}</span>
              <span class="progress">${done}/${cards.length} feitos</span>
            </header>
            <span class="bar wide"><span style=${{ width: `${cards.length ? (done / cards.length) * 100 : 0}%` }}></span></span>
            ${uncovered.length > 0 && html`<p class="warn small">Sem card: ${uncovered.join(', ')}</p>`}
            <div class="epic-cards">
              ${cards.map((card) => html`<button class=${`pill col-${card.column}`} onClick=${() => onOpenCard(card.id)}>#${card.id} ${card.titulo}</button>`)}
            </div>
          </article>
        `;
      })}
    </section>
  `;
}

export function EpicPanel({ project, slug, version, onClose, onOpenCard }) {
  const [epic, setEpic] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    api(`/api/epic?p=${project}&slug=${encodeURIComponent(slug)}`).then(setEpic).catch((reason) => setError(reason.message));
  }, [project, slug, version]);
  useEscape(onClose);
  return html`
    <div class="scrim" onClick=${onClose}></div>
    <aside class="drawer" role="dialog" aria-modal="true">
      <div class="drawer-head">
        <div>
          <div class="kicker">Épico · ${epic?.status ?? 'formato antigo'}</div>
          <h2>${slug}</h2>
        </div>
        <button class="icon" aria-label="Fechar" onClick=${onClose}>✕</button>
      </div>
      ${epic && html`<div class="path"><code>${epic.path}</code></div>`}
      <div class="drawer-body">
        ${error && html`<p class="error">${error}</p>`}
        ${epic && html`<${MarkdownDoc} text=${epic.text} />`}
      </div>
    </aside>
  `;
}

export function useEscape(onClose) {
  useEffect(() => {
    // Esc fecha, menos quando o dono está escrevendo: aí ele só sai do campo.
    const handler = (event) => event.key === 'Escape' && !/^(TEXTAREA|INPUT)$/.test(event.target.tagName) && onClose();
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);
}
