import { html, Loading, progressOf, statusOf } from '../lib.js';

const NAV = [
  ['todos', 'Todos os projetos'],
  ['inicio', 'Início'],
  ['quadro', 'Quadro'],
  ['epicos', 'Épicos'],
  ['visao', 'Visão'],
];

// A barra lateral: o projeto, a navegação e os cards em andamento (com branch), o que está
// com o dono primeiro.
export function Sidebar({ projects, project, view, data, loading, totalOwner, onProject, onView, onOpenCard }) {
  const active = (data?.board.cards ?? [])
    .filter((card) => card.branch && card.column !== 'feito' && card.column !== 'descartado')
    .sort((a, b) => Number(b.column === 'dono') - Number(a.column === 'dono') || a.id - b.id);
  const owner = (data?.board.cards ?? []).filter((card) => card.column === 'dono').length;

  return html`
    <aside class="sidebar">
      <div class="brand">
        <img src="/favicon.svg" alt="" width="22" height="22" />
        <div>
          <div class="brand-name">Harness</div>
          <select aria-label="Projeto" value=${project} onChange=${(event) => onProject(Number(event.target.value))}>
            ${projects.map(({ index, name, path }) => html`<option value=${index} title=${path}>${name}</option>`)}
          </select>
        </div>
      </div>
      <nav class="nav">
        ${NAV.map(
          ([key, label]) => html`
            <button class=${view === key ? 'active' : ''} onClick=${() => onView(key)}>
              <span>${label}</span>
              ${key === 'inicio' && owner > 0 && html`<span class="count owner">${owner}</span>`}
              ${key === 'todos' && totalOwner > 0 && html`<span class="count owner" title="com você, em todos os projetos">${totalOwner}</span>`}
            </button>
          `,
        )}
      </nav>
      <div class="side-title">Em andamento</div>
      <div class="active-list">
        ${loading && html`<${Loading} small label="Carregando…" />`}
        ${!loading && active.length === 0 && html`<p class="muted small">Nenhum card com branch agora.</p>`}
        ${active.map(
          (card) => html`
            <button class=${`active-card col-${card.column}`} onClick=${() => onOpenCard(card.id)}>
              <span class="active-status">#${card.id} · ${statusOf(card)}</span>
              <span class="active-title">${card.titulo}</span>
              <span class="bar"><span style=${{ width: `${progressOf(card)}%` }}></span></span>
            </button>
          `,
        )}
      </div>
      ${data &&
      html`<div class="side-foot">
        <span>Trilhas ${data.board.capacity.tracks.used}/${data.board.capacity.tracks.limit}</span>
        <span>Planos ${data.board.capacity.openPlans.used}/${data.board.capacity.openPlans.limit}</span>
      </div>`}
    </aside>
  `;
}
