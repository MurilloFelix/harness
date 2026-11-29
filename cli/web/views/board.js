import { html, REASONS } from '../lib.js';
import { useState } from '../vendor/preact-htm.mjs';
import { PageHead } from './page-head.js';

// Na ordem do fluxo, da esquerda para a direita. Na fase do quadro, Ideias vira uma gaveta.
const COLUMNS = [
  ['ideias', 'Ideias'],
  ['backlog', 'Backlog'],
  ['start', 'Start'],
  ['bloqueado', 'Bloqueado'],
  ['agente', 'Com o agente'],
  ['dono', 'Com você'],
  ['feito', 'Feito'],
];
const CLAMP = 6;

export function Board({ data, onOpenCard }) {
  const cards = data.board.cards;
  const startOrder = new Map((data.board.startOrder ?? []).map((id, index) => [id, index]));
  const owner = cards.filter((card) => card.column === 'dono').length;

  return html`
    <section class="board-view">
      <${PageHead} title="Quadro" subtitle="Todos os cards do projeto, na ordem do fluxo: da ideia ao feito.">
        <div class="strip">
          <span class=${owner ? 'strip-owner' : ''}>${owner} com você</span>
          <span>${cards.filter((card) => card.column === 'agente').length} com o agente</span>
          <span>${cards.filter((card) => card.column === 'start').length} no Start</span>
        </div>
      </${PageHead}>
      <div class="board">
        ${COLUMNS.map(([key, label]) => {
          let column = cards.filter((card) => card.column === key);
          if (key === 'start') column = column.sort((a, b) => (startOrder.get(a.id) ?? a.id) - (startOrder.get(b.id) ?? b.id));
          if (key === 'feito') column = column.sort((a, b) => b.id - a.id);
          return html`<${Column} key=${key} kind=${key} label=${label} cards=${column} onOpenCard=${onOpenCard} />`;
        })}
      </div>
    </section>
  `;
}

function Column({ kind, label, cards, onOpenCard }) {
  const [all, setAll] = useState(false);
  const clamp = (kind === 'feito' || kind === 'ideias') && !all;
  const shown = clamp ? cards.slice(0, CLAMP) : cards;
  return html`
    <div class=${`column col-${kind}${cards.length === 0 ? ' empty' : ''}`}>
      <h2>${label} <span class="count">${cards.length}</span></h2>
      <div class="cards">
        ${cards.length === 0 && html`<p class="muted small">nada</p>`}
        ${shown.map((card) => html`<${Tile} key=${card.id} card=${card} onOpen=${onOpenCard} />`)}
      </div>
      ${clamp && cards.length > CLAMP && html`<button class="more" onClick=${() => setAll(true)}>mostrar todos (${cards.length})</button>`}
    </div>
  `;
}

export function Tile({ card, onOpen }) {
  const detail = card.column === 'dono' ? REASONS[card.reason] : card.detail;
  const tags = [card.tipo !== 'fatia' ? card.tipo : null, card.epico].filter(Boolean);
  return html`
    <button class="card" onClick=${() => onOpen(card.id)}>
      <span class="id">#${card.id}</span>
      <span class="title">${card.titulo}</span>
      ${detail && html`<span class="detail">${detail}</span>`}
      ${tags.length > 0 && html`<span class="tags">${tags.map((tag) => html`<span>${tag}</span>`)}</span>`}
      ${card.warning && html`<span class="warn">${card.warning}</span>`}
    </button>
  `;
}
