import { useEffect, useState } from '../vendor/preact-htm.mjs';
import { inline, renderMarkdown, splitFrontMatter } from '../markdown.js';
import { act, html, statusOf, TicketLink, toast } from '../lib.js';
import { PageHead } from './page-head.js';

// Os épicos em três colunas: à esquerda, a lista (com as seções do épico aberto); no meio, o
// texto do épico, com os requisitos mostrando os cards que cobrem cada um; à direita, o
// progresso e os cards, pela ordem de quem precisa agir.

const STATUS_LABELS = { rascunho: 'rascunho', refinado: 'refinado', quebrado: 'quebrado em cards' };
// A ordem dos cards à direita: primeiro o que espera você, por último o que já foi.
const FLOW = [
  ['dono', 'Com você'],
  ['agente', 'Com o agente'],
  ['bloqueado', 'Bloqueado'],
  ['start', 'Start'],
  ['backlog', 'Backlog'],
  ['ideias', 'Ideias'],
  ['feito', 'Feito'],
];
const DONE_CLAMP = 5;

// --- dados (puros, testados no Node) ---

// O texto do épico sem o front matter e sem o título, em seções `##`. A seção Cards fica de
// fora: a coluna da direita mostra os cards ao vivo.
export function epicSections(text) {
  const { body } = splitFrontMatter(text ?? '');
  const lines = body.replace(/\r\n/g, '\n').replace(/^\s*# [^\n]*\n/, '').split('\n');
  const intro = [];
  const sections = [];
  let fence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) fence = !fence;
    const heading = !fence && /^## (.+)$/.exec(line);
    if (heading) sections.push({ title: heading[1].trim(), body: [] });
    else (sections.at(-1)?.body ?? intro).push(line);
  }
  return {
    intro: intro.join('\n').trim(),
    sections: sections.map((section) => ({ ...section, body: section.body.join('\n').trim() })).filter((section) => !/^cards\b/i.test(section.title)),
  };
}

// Os requisitos `- **R1:** texto`, com as linhas recuadas abaixo; o resto da seção é texto solto.
export function parseRequirements(body) {
  const items = [];
  const before = [];
  let current = null;
  for (const line of (body ?? '').split('\n')) {
    const item = /^- \*\*(R\d+):\*\*\s*(.*)$/.exec(line);
    if (item) {
      current = { id: item[1], text: item[2] };
      items.push(current);
    } else if (current && /^\s+\S/.test(line)) {
      current.text += ` ${line.trim()}`;
    } else if (line.trim() !== '') {
      current = null;
      if (items.length === 0) before.push(line);
    }
  }
  return { before: before.join('\n'), items };
}

// Os cards do épico e a conta por coluna. Descartados não contam.
export function epicStats(epic, cards) {
  const own = cards.filter((card) => card.epico === epic.slug && card.column !== 'descartado');
  const byColumn = Object.fromEntries(FLOW.map(([key]) => [key, own.filter((card) => card.column === key)]));
  const done = byColumn.feito.length;
  const group = own.length > 0 && done === own.length ? 'concluido' : epic.status === 'rascunho' ? 'rascunho' : 'ativo';
  return { cards: own, byColumn, done, total: own.length, group };
}

// --- tela ---

const GROUPS = [
  ['ativo', 'Em andamento'],
  ['rascunho', 'Rascunhos'],
  ['concluido', 'Concluídos'],
];

export function Epics({ data, project, epic: selected, onOpenCard, onOpenEpic, onChanged }) {
  const { board, coverage } = data;
  const subtitle = 'Os marcos do projeto: o texto de cada um, o progresso e os cards que o entregam.';
  if (board.epics.length === 0) {
    return html`<section class="epics-view"><${PageHead} title="Épicos" subtitle=${subtitle} /><p class="muted">Nenhum épico ainda. Para começar um, peça o /epic no chat do agente.</p></section>`;
  }
  const all = board.epics.map((epic) => ({ epic, stats: epicStats(epic, board.cards) }));
  const ordered = GROUPS.flatMap(([key]) => all.filter((entry) => entry.stats.group === key));
  const current = ordered.find((entry) => entry.epic.slug === selected) ?? ordered[0];
  const { intro, sections } = epicSections(current.epic.text);

  return html`
    <section class="epics-view">
      <${PageHead} title="Épicos" subtitle=${subtitle} />
      <div class="epics-grid">
        <${EpicList} groups=${GROUPS} entries=${ordered} current=${current.epic.slug} sections=${sections} onOpenEpic=${onOpenEpic} />
        <${EpicDoc}
          key=${current.epic.slug}
          epic=${current.epic}
          intro=${intro}
          sections=${sections}
          coverage=${coverage[current.epic.slug] ?? {}}
          cards=${board.cards}
          onOpenCard=${onOpenCard}
        />
        <${EpicSide} epic=${current.epic} stats=${current.stats} coverage=${coverage[current.epic.slug] ?? {}} project=${project} onOpenCard=${onOpenCard} onChanged=${onChanged} />
      </div>
    </section>
  `;
}

function EpicList({ groups, entries, current, sections, onOpenEpic }) {
  const active = useActiveSection(sections.length, current);
  return html`
    <nav class="epic-list" aria-label="Épicos">
      ${groups.map(([key, label]) => {
        const group = entries.filter((entry) => entry.stats.group === key);
        if (group.length === 0) return null;
        return html`
          <div class="epic-group" key=${key}>
            <h3>${label}</h3>
            ${group.map(({ epic, stats }) => {
              const open = epic.slug === current;
              return html`
                <div class=${`epic-item${open ? ' open' : ''}`} key=${epic.slug}>
                  <button class="epic-link" aria-current=${open ? 'page' : undefined} onClick=${() => onOpenEpic(epic.slug)}>
                    <span class="epic-name">${epic.titulo}</span>
                    <span class="epic-meta">${stats.total ? `${stats.done}/${stats.total}` : 'sem cards'}</span>
                    <span class="bar"><span style=${{ width: `${stats.total ? (stats.done / stats.total) * 100 : 0}%` }}></span></span>
                  </button>
                  ${open &&
                  sections.length > 0 &&
                  html`
                    <ol class="outline">
                      ${sections.map(
                        (section, index) => html`
                          <li key=${index}>
                            <button class=${index === active ? 'on' : ''} onClick=${() => scrollToSection(index)}>${section.title}</button>
                          </li>
                        `,
                      )}
                    </ol>
                  `}
                </div>
              `;
            })}
          </div>
        `;
      })}
    </nav>
  `;
}

function scrollToSection(index) {
  document.getElementById(`epic-sec-${index}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// A seção que está no topo da tela, para marcar no sumário: a última cujo título já passou da
// barra do topo. No fim da página, a última seção, mesmo que ela não chegue ao topo.
const TOP_OFFSET = 120;

function useActiveSection(count, key) {
  const [active, setActive] = useState(0);
  useEffect(() => {
    setActive(0);
    if (count === 0) return undefined;
    let frame = 0;
    const update = () => {
      frame = 0;
      const nodes = [...document.querySelectorAll('.epic-section')];
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      if (atBottom && window.scrollY > 0) return setActive(nodes.length - 1);
      const passed = nodes.filter((node) => node.getBoundingClientRect().top <= TOP_OFFSET).length;
      setActive(Math.max(0, passed - 1));
    };
    const onScroll = () => frame || (frame = requestAnimationFrame(update));
    window.addEventListener('scroll', onScroll, { passive: true });
    update();
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [count, key]);
  return active;
}

function EpicDoc({ epic, intro, sections, coverage, cards, onOpenCard }) {
  const byId = new Map(cards.map((card) => [card.id, card]));
  return html`
    <article class="epic-doc">
      <header class="epic-head">
        <span class=${`badge status-${epic.status ?? 'antigo'}`}>${STATUS_LABELS[epic.status] ?? 'formato antigo'}</span>
        <h2>${epic.titulo}</h2>
        ${epic.ticket && html`<span class="epic-ticket">${epic.ticketLabel} <${TicketLink} item=${epic} /></span>`}
        <code class="epic-path">${epic.relativePath ?? `.harness/board/epics/${epic.slug}.md`}</code>
      </header>
      ${intro && html`<div class="doc" dangerouslySetInnerHTML=${{ __html: renderMarkdown(intro) }}></div>`}
      ${sections.map(
        (section, index) => html`
          <section class="epic-section" id=${`epic-sec-${index}`} data-index=${index} key=${index}>
            <h3>${section.title}</h3>
            ${/^requisitos\b/i.test(section.title)
              ? html`<${Requirements} body=${section.body} coverage=${coverage} byId=${byId} onOpenCard=${onOpenCard} />`
              : html`<div class="doc" dangerouslySetInnerHTML=${{ __html: renderMarkdown(section.body || '_vazio_') }}></div>`}
          </section>
        `,
      )}
    </article>
  `;
}

function Requirements({ body, coverage, byId, onOpenCard }) {
  const { before, items } = parseRequirements(body);
  if (items.length === 0) return html`<div class="doc" dangerouslySetInnerHTML=${{ __html: renderMarkdown(body) }}></div>`;
  return html`
    ${before && html`<div class="doc" dangerouslySetInnerHTML=${{ __html: renderMarkdown(before) }}></div>`}
    <ul class="reqs">
      ${items.map((item) => {
        const ids = coverage[item.id] ?? [];
        return html`
          <li class="req" key=${item.id}>
            <span class="req-id">${item.id}</span>
            <span class="req-text" dangerouslySetInnerHTML=${{ __html: inline(item.text) }}></span>
            <span class="req-cards">
              ${ids.length === 0
                ? html`<span class="warn-text small">sem card</span>`
                : ids.map((id) => {
                    const card = byId.get(id);
                    return html`<button class=${`pill col-${card?.column ?? ''}`} title=${card ? `${card.titulo} · ${statusOf(card)}` : ''} onClick=${() => onOpenCard(id)}>#${id}</button>`;
                  })}
            </span>
          </li>
        `;
      })}
    </ul>
  `;
}

function EpicSide({ epic, stats, coverage, project, onOpenCard, onChanged }) {
  const [allDone, setAllDone] = useState(false);
  const backlog = stats.byColumn.backlog ?? [];
  // Liberar o épico: os cards no Backlog vão para o Start de uma vez (no modo piloto, é a
  // única parada do dono antes do release).
  async function release() {
    if (!confirm(`Liberar o épico ${epic.titulo ?? epic.slug}? ${backlog.length} card(s) do Backlog vão para o Start.`)) return;
    try {
      const body = await act(project, { type: 'release-epic', epic: epic.slug });
      toast(`${body.message}. O tech lead commita no próximo ciclo.`);
      onChanged?.();
    } catch (reason) {
      toast(`Não liberei: ${reason.message}`, true);
    }
  }
  const requirements = Object.entries(coverage);
  const uncovered = requirements.filter(([, ids]) => ids.length === 0).map(([id]) => id);
  return html`
    <aside class="epic-side">
      <section class="side-section">
        <h3>Progresso</h3>
        <p class="epic-progress"><b>${stats.done}</b> de ${stats.total} card(s) feito(s)</p>
        ${backlog.length > 0 && html`<button class="btn primary" onClick=${release}>Liberar o épico (${backlog.length} card(s))</button>`}
        <span class="stack" aria-hidden="true">
          ${FLOW.map(([key]) => stats.byColumn[key].length > 0 && html`<span class=${`seg col-${key}`} style=${{ flexGrow: stats.byColumn[key].length }}></span>`)}
        </span>
        <ul class="legend">
          ${FLOW.map(
            ([key, label]) =>
              stats.byColumn[key].length > 0 &&
              html`<li key=${key}><span class=${`dot col-${key}`}></span>${label} <b>${stats.byColumn[key].length}</b></li>`,
          )}
        </ul>
      </section>
      ${requirements.length > 0 &&
      html`
        <section class="side-section">
          <h3>Requisitos</h3>
          <p class="small">${requirements.length - uncovered.length} de ${requirements.length} com card</p>
          ${uncovered.length > 0 && html`<p class="warn-text small">Sem card: ${uncovered.join(', ')}</p>`}
        </section>
      `}
      <section class="side-section">
        <h3>Cards</h3>
        ${stats.total === 0 && html`<p class="muted small">Nenhum card ainda. Com o épico refinado, peça o /breakdown no chat do agente.</p>`}
        ${FLOW.map(([key, label]) => {
          let list = stats.byColumn[key];
          if (list.length === 0) return null;
          if (key === 'feito') list = [...list].sort((a, b) => b.id - a.id);
          const clamp = key === 'feito' && !allDone && list.length > DONE_CLAMP;
          return html`
            <div class="epic-cards-group" key=${key}>
              <h4 class=${`col-${key}`}>${label} <span class="count">${list.length}</span></h4>
              ${(clamp ? list.slice(0, DONE_CLAMP) : list).map(
                (card) => html`
                  <button class=${`epic-card col-${key}`} key=${card.id} onClick=${() => onOpenCard(card.id)}>
                    <span class="id">#${card.id}</span>
                    <span class="title">${card.titulo}</span>
                    ${['dono', 'agente', 'bloqueado'].includes(key) && html`<span class="detail">${statusOf(card)}</span>`}
                  </button>
                `,
              )}
              ${clamp && html`<button class="more" onClick=${() => setAllDone(true)}>mostrar todos (${list.length})</button>`}
            </div>
          `;
        })}
      </section>
    </aside>
  `;
}
