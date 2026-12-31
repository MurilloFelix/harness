import { html, statusOf } from '../lib.js';
import { PageHead } from './page-head.js';

// O que o dono abre em cada caso para agir: o arquivo da fatia que o motivo pede.
const ACTION_LABEL = {
  plano: 'Ler e aprovar o plano',
  decisao: 'Responder',
  emenda: 'Ver a emenda',
  teste: 'Abrir a checklist',
  merge: 'Abrir a verificação',
  release: 'Ver o release',
  'teste-release': 'Abrir o teste do release',
};

// A tela inicial: o resumo do projeto. Primeiro o que espera o dono, com o botão que leva
// direto ao lugar certo; depois o que anda sozinho e o que vem a seguir.
export function Home({ data, onOpenCard, onOpenEpic }) {
  const { board } = data;
  const cards = board.cards;
  const owner = cards.filter((card) => card.column === 'dono');
  const agent = cards.filter((card) => card.column === 'agente');
  const byId = new Map(cards.map((card) => [card.id, card]));
  const start = (board.startOrder ?? []).map((id) => byId.get(id)).filter(Boolean);
  const blocked = cards.filter((card) => card.column === 'bloqueado');
  const epics = (board.epics ?? []).filter((epic) => epic.status === 'rascunho' || epic.status === 'refinado');
  const { tracks, openPlans, ownerQueue } = board.capacity;
  const agentHints = data.guide.now.filter((item) => /\/cycle|\/epic|\/plan-epic|\/breakdown|vazio|libera o/.test(item));

  return html`
    <section class="home">
      <${PageHead}
        title=${owner.length === 0 ? 'Nada espera você agora' : `${owner.length} ${owner.length === 1 ? 'coisa espera' : 'coisas esperam'} você`}
        subtitle=${`Resumo do projeto: ${data.guide.where.charAt(0).toLowerCase()}${data.guide.where.slice(1)}`}
      />

      <div class="metrics">
        <${Metric} label="Com você" value=${owner.length} tone=${owner.length ? 'owner' : ''} />
        <${Metric} label="Com o agente" value=${agent.length} />
        <${Metric} label="Trilhas" value=${`${tracks.used}/${tracks.limit}`} />
        <${Metric} label="Planos abertos" value=${`${openPlans.used}/${openPlans.limit}`} />
        ${board.releaseTest && (board.releaseTest.items > 0 || board.releaseTest.decisions > 0) && html`<${Metric} label="Teste do release" value=${(board.releaseTest.tests ?? board.releaseTest.items) + board.releaseTest.decisions} />`}
        ${ownerQueue && html`<${Metric} label="Teste e merge" value=${`${ownerQueue.used}/${ownerQueue.limit}`} tone=${ownerQueue.used >= ownerQueue.limit ? 'owner' : ''} />`}
      </div>

      ${owner.length > 0 &&
      html`<div class="block">
        <h2>Esperando você</h2>
        ${owner.map(
          (card) => html`
            <div class="waiting">
              <div class="waiting-text">
                <div class="waiting-title">#${card.id} ${card.titulo}</div>
                <div class="muted small">${statusOf(card)}${card.detail ? ` · ${card.detail}` : ''}${card.epico ? ` · ${card.epico}` : ''}</div>
              </div>
              <button class="btn primary" onClick=${() => onOpenCard(card.id, card.file ? card.file.split(/[\\/]/).pop() : null)}>
                ${ACTION_LABEL[card.reason] ?? 'Abrir'}
              </button>
            </div>
          `,
        )}
        <p class="hint">Também dá para responder no chat do agente: "aprovo o plano do #${owner[0].id}", "o M1 passou".</p>
      </div>`}

      ${agentHints.length > 0 &&
      html`<div class="block">
        <h2>Para o agente andar</h2>
        <ul class="plain">${agentHints.map((item) => html`<li>${item}</li>`)}</ul>
      </div>`}

      <div class="home-grid">
        <div class="block">
          <h2>Com o agente</h2>
          ${agent.length === 0 && html`<p class="muted small">Nada com o agente agora.</p>`}
          ${agent.map((card) => html`<${Row} card=${card} onOpen=${onOpenCard} />`)}
        </div>
        <div class="block">
          <h2>Próximos no Start</h2>
          ${start.length === 0 && html`<p class="muted small">Nenhum card liberado. Para liberar, diga "libera o #N" ou use o quadro.</p>`}
          ${start.slice(0, 5).map((card) => html`<${Row} card=${card} onOpen=${onOpenCard} />`)}
          ${blocked.map((card) => html`<${Row} card=${card} onOpen=${onOpenCard} />`)}
        </div>
      </div>

      ${epics.length > 0 &&
      html`<div class="block">
        <h2>Épicos a caminho</h2>
        ${epics.map(
          (epic) => html`
            <button class="row" onClick=${() => onOpenEpic(epic.slug)}>
              <span>${epic.titulo}</span>
              <span class="muted small">${epic.status === 'rascunho' ? 'rascunho: /epic para refinar' : 'refinado: /breakdown para virar cards'}</span>
            </button>
          `,
        )}
      </div>`}

      ${board.warnings.length > 0 &&
      html`<div class="block">
        <h2>Avisos</h2>
        <ul class="plain warn-list">${board.warnings.map((item) => html`<li>${item}</li>`)}</ul>
      </div>`}
    </section>
  `;
}

function Metric({ label, value, tone }) {
  return html`<div class=${`metric ${tone ?? ''}`}><div class="metric-label">${label}</div><div class="metric-value">${value}</div></div>`;
}

function Row({ card, onOpen }) {
  return html`
    <button class="row" onClick=${() => onOpen(card.id)}>
      <span><span class="muted">#${card.id}</span> ${card.titulo}</span>
      <span class="muted small">${statusOf(card)}</span>
    </button>
  `;
}
