import { act, COLUMN_LABELS, html, REASONS, takeShortcut, toast } from '../lib.js';
import { chipText, isEmptyFilter, KEY_LABELS, matchesFilter, parseFilter } from '../filter.js';
import { useEffect, useRef, useState } from '../vendor/preact-htm.mjs';
import { PageHead } from './page-head.js';

// Na ordem do fluxo, da esquerda para a direita. As Ideias ficam numa gaveta à parte: são
// rascunhos, e o quadro mostra o que já entrou no fluxo.
const COLUMNS = [
  ['backlog', 'Backlog'],
  ['start', 'Start'],
  ['bloqueado', 'Bloqueado'],
  ['agente', 'Com o agente'],
  ['dono', 'Com você'],
  ['feito', 'Feito'],
];
const CLAMP = 6;
// O dono só move entre Ideias, Backlog e Start; daí em diante a coluna é calculada da fatia.
const MOVABLE = new Set(['ideias', 'backlog', 'start']);
const TIPOS = ['fatia', 'correcao', 'release'];

export function Board({ data, project, onOpenCard, onChanged }) {
  const cards = data.board.cards;
  const startOrder = new Map((data.board.startOrder ?? []).map((id, index) => [id, index]));
  const [moved, setMoved] = useState({});
  const [dragging, setDragging] = useState(null);
  const [over, setOver] = useState(null);
  const [filter, setFilter] = useStored(`harness.filter.${project}`, { chips: [], text: '' });
  const [drawer, setDrawer] = useStored(`harness.ideas.${project}`, false);
  const [ideaForm, setIdeaForm] = useState(0);

  // Os atalhos do quadro (`/`, `n`, `i`): o pedido pode ter chegado antes de a tela abrir.
  const onShortcut = useRef(null);
  onShortcut.current = (name) => {
    if (name === 'filter') setTimeout(() => document.querySelector('.filter-box input')?.focus(), 0);
    if (name === 'ideas') setDrawer(!drawer);
    if (name === 'new-idea') {
      setDrawer(true);
      setIdeaForm((count) => count + 1);
    }
  };
  useEffect(() => {
    const pending = takeShortcut();
    if (pending) onShortcut.current(pending);
    const listener = (event) => {
      takeShortcut();
      onShortcut.current(event.detail);
    };
    window.addEventListener('harness:shortcut', listener);
    return () => window.removeEventListener('harness:shortcut', listener);
  }, []);

  // Os dados novos chegam com a coluna gravada: as mudanças otimistas saem.
  useEffect(() => setMoved({}), [data]);

  // Esc fecha a gaveta. Com um card aberto por cima, o Esc é dele; num campo, é do campo.
  useEffect(() => {
    if (!drawer) return undefined;
    const onKey = (event) => {
      if (event.key !== 'Escape' || document.querySelector('.modal')) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return;
      setDrawer(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawer]);

  const typed = parseFilter(filter.text);
  const active = { chips: [...filter.chips, ...typed.chips], words: typed.words };
  const columnOf = (card) => moved[card.id] ?? card.column;
  const visible = cards.filter((card) => matchesFilter(card, active));
  const inFlow = visible.filter((card) => columnOf(card) !== 'ideias' && columnOf(card) !== 'descartado');
  const ideas = visible.filter((card) => columnOf(card) === 'ideias').sort((a, b) => b.id - a.id);
  const allIdeas = cards.filter((card) => columnOf(card) === 'ideias').length;
  const owner = cards.filter((card) => card.column === 'dono').length;

  async function move(card, column) {
    if (!card || columnOf(card) === column) return;
    setMoved((state) => ({ ...state, [card.id]: column }));
    try {
      await act(project, { type: 'move', id: card.id, column });
      toast(column === 'start' ? `#${card.id} no Start: o agente puxa no próximo ciclo.` : `#${card.id} em ${COLUMN_LABELS[column] ?? column}.`);
      onChanged();
    } catch (error) {
      setMoved((state) => {
        const { [card.id]: _, ...rest } = state;
        return rest;
      });
      toast(`Não movi: ${error.message}`, true);
    }
  }

  // O que torna um lugar alvo de soltar: aceita o card arrastado se ele pode ir para lá.
  const accepts = (key) => Boolean(dragging) && MOVABLE.has(key) && MOVABLE.has(columnOf(dragging)) && columnOf(dragging) !== key;
  const dropProps = (key) =>
    MOVABLE.has(key)
      ? {
          onDragOver: (event) => {
            if (!accepts(key)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            if (over !== key) setOver(key);
          },
          onDragLeave: (event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setOver((current) => (current === key ? null : current));
          },
          onDrop: (event) => {
            event.preventDefault();
            const card = dragging;
            setDragging(null);
            setOver(null);
            move(card, key);
          },
        }
      : {};
  const dropClass = (key) => (dragging ? (accepts(key) ? (over === key ? ' drop-over' : ' drop-ok') : ' drop-no') : '');
  const drag = {
    start: (card) => setDragging(card),
    end: () => {
      setDragging(null);
      setOver(null);
    },
  };

  return html`
    <section class=${`board-view${drawer ? ' with-drawer' : ''}`}>
      <${PageHead} title="Quadro" subtitle="Os cards no fluxo, do Backlog ao Feito. Arraste entre Ideias, Backlog e Start para liberar.">
        <div class="strip">
          <span class=${owner ? 'strip-owner' : ''}>${owner} com você</span>
          <span>${cards.filter((card) => card.column === 'agente').length} com o agente</span>
          <span>${cards.filter((card) => card.column === 'start').length} no Start</span>
          <button class=${`btn ideas-toggle${drawer ? ' on' : ''}`} aria-expanded=${drawer} onClick=${() => setDrawer(!drawer)}>
            Ideias <span class="count">${allIdeas}</span>
          </button>
        </div>
      </${PageHead}>
      <${FilterBar} filter=${filter} setFilter=${setFilter} cards=${cards} epics=${data.board.epics ?? []} shown=${visible.length} total=${cards.length} active=${!isEmptyFilter(active)} />
      <div class="board">
        ${COLUMNS.map(([key, label]) => {
          let column = inFlow.filter((card) => columnOf(card) === key);
          if (key === 'start') column = column.sort((a, b) => (startOrder.get(a.id) ?? 1e9 + a.id) - (startOrder.get(b.id) ?? 1e9 + b.id));
          if (key === 'feito') column = column.sort((a, b) => b.id - a.id);
          return html`<${Column}
            key=${key}
            kind=${key}
            label=${label}
            cards=${column}
            onOpenCard=${onOpenCard}
            drag=${drag}
            columnOf=${columnOf}
            drop=${dropProps(key)}
            dropClass=${dropClass(key)}
          />`;
        })}
      </div>
      ${drawer &&
      html`<${IdeasDrawer}
        ideas=${ideas}
        hidden=${allIdeas - ideas.length}
        epics=${data.board.epics ?? []}
        project=${project}
        onOpenCard=${onOpenCard}
        onMove=${move}
        onChanged=${onChanged}
        onClose=${() => setDrawer(false)}
        ideaForm=${ideaForm}
        drag=${drag}
        drop=${dropProps('ideias')}
        dropClass=${dropClass('ideias')}
      />`}
    </section>
  `;
}

function Column({ kind, label, cards, onOpenCard, drag, columnOf, drop, dropClass }) {
  const [all, setAll] = useState(false);
  const clamp = kind === 'feito' && !all;
  const shown = clamp ? cards.slice(0, CLAMP) : cards;
  return html`
    <div class=${`column col-${kind}${cards.length === 0 ? ' empty' : ''}${dropClass}`} ...${drop}>
      <h2>${label} <span class="count">${cards.length}</span></h2>
      <div class="cards">
        ${cards.length === 0 && html`<p class="muted small">${MOVABLE.has(kind) ? 'solte um card aqui' : 'nada'}</p>`}
        ${shown.map((card) => html`<${Tile} key=${card.id} card=${card} onOpen=${onOpenCard} drag=${drag} movable=${MOVABLE.has(columnOf(card))} />`)}
      </div>
      ${clamp && cards.length > CLAMP && html`<button class="more" onClick=${() => setAll(true)}>mostrar todos (${cards.length})</button>`}
    </div>
  `;
}

export function Tile({ card, onOpen, drag, movable = false }) {
  const detail = card.column === 'dono' ? REASONS[card.reason] : card.detail;
  const tags = [card.tipo !== 'fatia' ? card.tipo : null, card.epico].filter(Boolean);
  return html`
    <button
      class=${`card${movable ? ' movable' : ''}`}
      draggable=${movable}
      onDragStart=${movable && drag ? (event) => startDrag(event, card, drag) : undefined}
      onDragEnd=${movable && drag ? drag.end : undefined}
      onClick=${() => onOpen(card.id)}
    >
      <span class="id">#${card.id}${card.ticket ? html` <span class="ticket" title=${card.ticketLabel}>${card.ticketLabel} ${card.ticket}</span>` : ''}${card.prioridade !== null && card.prioridade !== undefined && card.column === 'start' ? html` <span class="prio" title="prioridade">p${card.prioridade}</span>` : ''}</span>
      <span class="title">${card.titulo}</span>
      ${detail && html`<span class="detail">${detail}</span>`}
      ${tags.length > 0 && html`<span class="tags">${tags.map((tag) => html`<span>${tag}</span>`)}</span>`}
      ${card.warning && html`<span class="warn">${card.warning}</span>`}
    </button>
  `;
}

function startDrag(event, card, drag) {
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', `#${card.id}`);
  drag.start(card);
}

// --- filtro ---

function FilterBar({ filter, setFilter, cards, epics, shown, total, active }) {
  const epicSlugs = [...new Set([...epics.map((epic) => epic.slug), ...cards.map((card) => card.epico).filter(Boolean)])].sort();
  const tags = [...new Set(cards.flatMap((card) => card.tags ?? []))].sort();
  const add = (key, value) => value && setFilter({ ...filter, chips: [...filter.chips.filter((chip) => !(chip.key === key && chip.value === value)), { key, value }] });
  const remove = (index) => setFilter({ ...filter, chips: filter.chips.filter((_, position) => position !== index) });

  // Um `chave:valor` completo vira chip ao dar espaço ou Enter; as palavras soltas ficam no campo.
  function commit(text, force) {
    const quotes = (text.match(/"/g) ?? []).length;
    if (!force && (quotes % 2 === 1 || !/\s$/.test(text))) return setFilter({ ...filter, text });
    const { chips, words } = parseFilter(text);
    if (chips.length === 0) return setFilter({ ...filter, text });
    setFilter({ chips: [...filter.chips, ...chips], text: words.length ? `${words.join(' ')}${force ? '' : ' '}` : '' });
  }

  return html`
    <div class="filter-bar">
      <label class="filter-box">
        <span class="filter-icon" aria-hidden="true">⌕</span>
        ${filter.chips.map(
          (chip, index) => html`
            <span class="chip" key=${chipText(chip)}>
              <b>${KEY_LABELS[chip.key]}</b> ${chip.value}
              <button type="button" aria-label=${`Tirar ${chipText(chip)}`} onClick=${() => remove(index)}>×</button>
            </span>
          `,
        )}
        <input
          type="search"
          aria-label="Filtrar os cards"
          placeholder=${filter.chips.length ? 'mais um filtro…' : 'Filtrar: texto, épico:x, tag:y, tipo:correcao, prioridade:1'}
          value=${filter.text}
          onInput=${(event) => commit(event.target.value, false)}
          onKeyDown=${(event) => {
            if (event.key === 'Enter') commit(event.target.value, true);
            if (event.key === 'Escape') setFilter({ chips: [], text: '' });
            if (event.key === 'Backspace' && event.target.value === '' && filter.chips.length) remove(filter.chips.length - 1);
          }}
        />
      </label>
      <${Pick} label="épico" values=${epicSlugs} onPick=${(value) => add('epico', value)} />
      <${Pick} label="tag" values=${tags} onPick=${(value) => add('tag', value)} />
      <${Pick} label="tipo" values=${TIPOS} onPick=${(value) => add('tipo', value)} />
      ${active &&
      html`
        <span class="muted small">${shown} de ${total} cards</span>
        <button class="link" onClick=${() => setFilter({ chips: [], text: '' })}>Limpar</button>
      `}
    </div>
  `;
}

// Um atalho para não precisar lembrar a sintaxe: escolher na lista vira chip.
function Pick({ label, values, onPick }) {
  if (values.length === 0) return null;
  return html`
    <select
      class="filter-pick"
      aria-label=${`Filtrar por ${label}`}
      onChange=${(event) => {
        onPick(event.target.value);
        event.target.value = '';
      }}
    >
      <option value="">+ ${label}</option>
      ${values.map((value) => html`<option value=${value}>${value}</option>`)}
    </select>
  `;
}

// --- ideias ---

function IdeasDrawer({ ideas, hidden, epics, project, onOpenCard, onMove, onChanged, onClose, drag, drop, dropClass, ideaForm }) {
  return html`
    <aside class=${`ideas-drawer${dropClass}`} aria-label="Ideias" ...${drop}>
      <header class="ideas-head">
        <h2>Ideias <span class="count">${ideas.length + hidden}</span></h2>
        <button class="icon" aria-label="Fechar as ideias" onClick=${onClose}>×</button>
      </header>
      <p class="muted small">Rascunhos fora do fluxo. Arraste para o Backlog ou o Start quando quiser liberar; o que vier de lá para cá volta a ser ideia.</p>
      <${NewIdea} epics=${epics} project=${project} onChanged=${onChanged} openSignal=${ideaForm} />
      <div class="ideas-list">
        ${ideas.length === 0 && html`<p class="muted small">${hidden ? 'Nenhuma ideia passa no filtro.' : 'Nenhuma ideia ainda.'}</p>`}
        ${ideas.map(
          (card) => html`
            <div class="idea" key=${card.id} draggable="true" onDragStart=${(event) => startDrag(event, card, drag)} onDragEnd=${drag.end}>
              <button class="idea-open" onClick=${() => onOpenCard(card.id)}>
                <span class="id">#${card.id}</span>
                <span class="title">${card.titulo}</span>
                ${card.epico && html`<span class="tags"><span>${card.epico}</span></span>`}
              </button>
              <button class="text-btn" title="Mover para o Backlog" onClick=${() => onMove(card, 'backlog')}>→ Backlog</button>
            </div>
          `,
        )}
        ${hidden > 0 && ideas.length > 0 && html`<p class="muted small">${hidden} escondida(s) pelo filtro.</p>`}
      </div>
    </aside>
  `;
}

function NewIdea({ epics, project, onChanged, openSignal = 0 }) {
  const [open, setOpen] = useState(openSignal > 0);
  // O atalho `n` abre o formulário, mesmo com a gaveta já aberta.
  useEffect(() => {
    if (openSignal > 0) setOpen(true);
  }, [openSignal]);
  const [saving, setSaving] = useState(false);
  if (!open) return html`<button class="btn new-idea" onClick=${() => setOpen(true)}>+ Nova ideia</button>`;

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const title = form.elements.title.value.trim();
    if (!title) return toast('Dê um título para a ideia.', true);
    setSaving(true);
    try {
      const result = await act(project, { type: 'new-idea', title, text: form.elements.text.value, epic: form.elements.epic.value || null });
      toast(`${result.message}. O tech lead commita no próximo ciclo.`);
      setOpen(false);
      onChanged();
    } catch (error) {
      toast(`Não anotei: ${error.message}`, true);
    } finally {
      setSaving(false);
    }
  }

  return html`
    <form class="ask idea-form" onSubmit=${submit}>
      <input name="title" placeholder="Título curto da ideia" maxlength="120" autofocus />
      <textarea name="text" rows="3" placeholder="O que entrega, em 1 a 3 frases (opcional)"></textarea>
      ${epics.length > 0 &&
      html`
        <select name="epic" aria-label="Épico da ideia">
          <option value="">sem épico</option>
          ${epics.map((epic) => html`<option value=${epic.slug}>${epic.titulo ?? epic.slug}</option>`)}
        </select>
      `}
      ${epics.length === 0 && html`<input type="hidden" name="epic" value="" />`}
      <div class="pair">
        <button class="btn primary" type="submit" disabled=${saving}>Anotar</button>
        <button class="btn" type="button" onClick=${() => setOpen(false)}>Cancelar</button>
      </div>
    </form>
  `;
}

// Estado que sobrevive a recarregar a página, nesta aba. Se o navegador não deixar guardar,
// fica só na memória.
function useStored(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const saved = sessionStorage.getItem(key);
      return saved === null ? initial : JSON.parse(saved);
    } catch {
      return initial;
    }
  });
  const set = (next) => {
    setValue(next);
    try {
      sessionStorage.setItem(key, JSON.stringify(next));
    } catch {
      // sem armazenamento: segue só na memória
    }
  };
  return [value, set];
}
