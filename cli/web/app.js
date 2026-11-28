import { escape, renderMarkdown, splitFrontMatter } from './markdown.js';

// Na ordem do fluxo do workflow, da esquerda para a direita: Ideias → Backlog → Start →
// Com o agente ⇄ Com você → Feito. Bloqueado fica ao lado do Start, de onde ele sai.
const COLUMNS = [
  ['ideias', 'Ideias'],
  ['backlog', 'Backlog'],
  ['start', 'Start'],
  ['bloqueado', 'Bloqueado'],
  ['agente', 'Com o agente'],
  ['dono', 'Com você'],
  ['feito', 'Feito'],
];
const REASONS = { plano: 'aprovar o plano', decisao: 'decidir', emenda: 'aprovar a emenda', teste: 'testar', merge: 'fazer o merge', release: 'release' };
const REFRESH_MS = 5000;

const state = { project: 0, view: 'board', data: null, raw: '', open: null };
const $ = (id) => document.getElementById(id);

async function api(path) {
  const response = await fetch(path);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? response.statusText);
  return body;
}

// --- estado na URL (#p=0&card=31&file=plan.md), para recarregar no mesmo lugar ---

function readHash() {
  const params = new URLSearchParams(location.hash.slice(1));
  state.project = Number(params.get('p') ?? 0);
  state.view = params.get('view') === 'epics' ? 'epics' : 'board';
  const card = params.get('card');
  const epic = params.get('epic');
  state.open = card ? { kind: 'card', id: Number(card), file: params.get('file') } : epic ? { kind: 'epic', slug: epic } : null;
}

function writeHash() {
  const params = new URLSearchParams({ p: state.project });
  if (state.view === 'epics') params.set('view', 'epics');
  if (state.open?.kind === 'card') {
    params.set('card', state.open.id);
    if (state.open.file) params.set('file', state.open.file);
  }
  if (state.open?.kind === 'epic') params.set('epic', state.open.slug);
  history.replaceState(null, '', `#${params}`);
}

// --- carregar ---

async function loadProjects() {
  const projects = await api('/api/projects');
  $('project').innerHTML = projects.map(({ index, name, path }) => `<option value="${index}" title="${escape(path)}">${escape(name)}</option>`).join('');
  $('project').value = String(state.project);
}

async function refresh() {
  try {
    const data = await api(`/api/board?p=${state.project}`);
    const raw = JSON.stringify(data);
    if (raw === state.raw) return;
    state.raw = raw;
    state.data = data;
    render();
  } catch (error) {
    $('now').innerHTML = `<div class="error">Não consegui ler o projeto: ${escape(error.message)}</div>`;
  }
}

// --- desenhar ---

function render() {
  const { board, guide, project } = state.data;
  document.title = `${project.name} · Quadro do Harness`;
  const { tracks, openPlans } = board.capacity;
  $('meta').innerHTML = `
    <span class="chip" title="Fatias implementando até o merge (tracks no harness.yml)">Trilhas ${tracks.used}/${tracks.limit}</span>
    <span class="chip" title="Planos planejando, em crítica ou esperando você (open_plans)">Planos ${openPlans.used}/${openPlans.limit}</span>
    <span class="updated">atualizado ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>`;
  renderNow(guide);
  renderBoard(board);
  renderEpics(board);
  showView();
}

function renderNow(guide) {
  const also = guide.also.length
    ? `<details class="also"><summary>Também (${guide.also.length})</summary><ul>${guide.also.map((item) => `<li>${escape(item)}</li>`).join('')}</ul></details>`
    : '';
  $('now').innerHTML = `
    <div class="where">${escape(guide.where)}</div>
    <ol class="steps">${guide.now.map((item) => `<li>${linkCards(escape(item))}</li>`).join('')}</ol>
    ${also}
    <p class="hint">Tudo o que é seu dá para responder no chat do agente: "aprovo o plano do #31", "libera o #40", "e agora?".</p>`;
}

function renderBoard(board) {
  const by = (column) => board.cards.filter((card) => card.column === column);
  const start = new Map((board.startOrder ?? []).map((id, index) => [id, index]));
  $('board').innerHTML = COLUMNS.map(([key, label]) => {
    let cards = by(key);
    if (key === 'start') cards = [...cards].sort((a, b) => (start.get(a.id) ?? a.id) - (start.get(b.id) ?? b.id));
    if (key === 'feito') cards = [...cards].sort((a, b) => b.id - a.id);
    const collapsed = key === 'feito' || key === 'ideias';
    return `
      <div class="column col-${key}${cards.length === 0 ? ' empty' : ''}">
        <h2>${label} <span class="count">${cards.length}</span></h2>
        <div class="cards${collapsed && cards.length > 6 ? ' clamp' : ''}">${cards.map(tile).join('') || '<p class="none">nada</p>'}</div>
        ${collapsed && cards.length > 6 ? `<button class="more" data-more>mostrar todos</button>` : ''}
      </div>`;
  }).join('');
}

function tile(card) {
  const detail = card.column === 'dono' ? REASONS[card.reason] : card.detail;
  const tags = [card.tipo !== 'fatia' ? card.tipo : null, card.epico].filter(Boolean);
  return `
    <button class="card" data-card="${card.id}">
      <span class="id">#${card.id}</span>
      <span class="title">${escape(card.titulo)}</span>
      ${detail ? `<span class="detail">${escape(detail)}</span>` : ''}
      ${tags.length ? `<span class="tags">${tags.map((tag) => `<span>${escape(tag)}</span>`).join('')}</span>` : ''}
      ${card.warning ? `<span class="warn">${escape(card.warning)}</span>` : ''}
    </button>`;
}

function renderEpics(board) {
  const coverage = state.data.coverage;
  if (board.epics.length === 0) {
    $('epics').innerHTML = '<p class="none">Nenhum épico ainda. Para começar um, peça o /spec no chat do agente.</p>';
    return;
  }
  $('epics').innerHTML = board.epics
    .map((epic) => {
      const cards = board.cards.filter((card) => card.epico === epic.slug);
      const done = cards.filter((card) => card.column === 'feito').length;
      const requirements = Object.entries(coverage[epic.slug] ?? {});
      return `
        <article class="epic">
          <header>
            <button class="link" data-epic="${escape(epic.slug)}">${escape(epic.titulo)}</button>
            <span class="badge status-${escape(epic.status ?? 'antigo')}">${escape(epic.status ?? 'formato antigo')}</span>
            <span class="progress" title="cards feitos / cards do épico">${done}/${cards.length} feitos</span>
          </header>
          ${requirements.length
            ? `<ul class="reqs">${requirements.map(([id, ids]) => `<li class="${ids.length ? '' : 'uncovered'}"><b>${id}</b> ${ids.length ? ids.map((n) => `<button class="link" data-card="${n}">#${n}</button>`).join(' ') : 'sem card'}</li>`).join('')}</ul>`
            : ''}
          <div class="epic-cards">${cards.map((card) => `<button class="pill col-${card.column}" data-card="${card.id}">#${card.id} ${escape(card.titulo)}</button>`).join('')}</div>
        </article>`;
    })
    .join('');
}

function showView() {
  for (const tab of document.querySelectorAll('[role="tab"]')) tab.setAttribute('aria-selected', String(tab.dataset.view === state.view));
  $('board').hidden = state.view !== 'board';
  $('epics').hidden = state.view !== 'epics';
}

function linkCards(html) {
  return html.replace(/#(\d+)/g, '<button class="link" data-card="$1">#$1</button>');
}

// --- gaveta: card, arquivos da fatia, épico ---

async function openCard(id, file = null) {
  state.open = { kind: 'card', id, file };
  writeHash();
  const data = await api(`/api/card?p=${state.project}&id=${id}`);
  const entry = state.data?.board.cards.find((card) => card.id === id) ?? data.card;
  const where = entry.column === 'dono' ? `Com você: ${REASONS[entry.reason]}` : COLUMNS.find(([key]) => key === entry.column)?.[1] ?? entry.column;
  $('drawer-title').innerHTML = `
    <div class="kicker">#${id} · ${escape(where)}${entry.detail ? ` · ${escape(entry.detail)}` : ''}</div>
    <h2>${escape(entry.titulo)}</h2>
    ${data.slice.branch ? `<div class="branch">${escape(data.slice.branch)}</div>` : ''}`;
  const tabs = [['card', 'Card'], ...data.slice.files.map((name) => [name, label(name)])];
  const current = file && data.slice.files.includes(file) ? file : 'card';
  $('files').innerHTML = tabs.map(([key, text]) => `<button data-file="${escape(key)}" aria-pressed="${key === current}" class="${fileClass(key)}">${escape(text)}</button>`).join('');
  $('files').dataset.card = id;
  if (current === 'card') showDoc(data.body, data.card.cardFile);
  else await showFile(id, current);
  openDrawer();
}

async function showFile(id, name) {
  const data = await api(`/api/file?p=${state.project}&id=${id}&name=${encodeURIComponent(name)}`);
  showDoc(data.text, data.path);
}

async function openEpic(slug) {
  state.open = { kind: 'epic', slug };
  writeHash();
  const data = await api(`/api/epic?p=${state.project}&slug=${encodeURIComponent(slug)}`);
  $('drawer-title').innerHTML = `<div class="kicker">Épico · ${escape(data.status ?? 'formato antigo')}</div><h2>${escape(slug)}</h2>`;
  $('files').innerHTML = '';
  showDoc(data.text, data.path);
  openDrawer();
}

function showDoc(text, path) {
  const { fields, body } = splitFrontMatter(text);
  const result = /^- \*\*(Resultado|Veredito):\*\*\s*(.+)$/m.exec(body);
  const badge = result ? `<div class="verdict v-${result[2].split(/\s/)[0].toLowerCase()}">${escape(result[1])}: ${escape(result[2])}</div>` : '';
  const chips = fields.length ? `<div class="fields">${fields.map(([key, value]) => `<span><b>${escape(key)}</b> ${escape(value || '—')}</span>`).join('')}</div>` : '';
  $('path').innerHTML = path ? `<code>${escape(path)}</code><button class="icon" data-copy="${escape(path)}" aria-label="Copiar caminho">⧉</button>` : '';
  $('doc').innerHTML = `${badge}${chips}${renderMarkdown(body)}`;
  $('doc').scrollTop = 0;
}

function label(name) {
  if (name === 'plan.md') return 'Plano';
  if (name === 'pendencias.md') return 'Pendências';
  if (name === 'spike.md') return 'Spike';
  let match = /^critique-r(\d+)\.md$/.exec(name);
  if (match) return `Crítica ${match[1]}`;
  match = /^critique-(e\d+)-r(\d+)\.md$/.exec(name);
  if (match) return `Crítica ${match[1].toUpperCase()}.${match[2]}`;
  match = /^verification-r(\d+)\.md$/.exec(name);
  if (match) return `Verificação ${match[1]}`;
  return name;
}

function fileClass(name) {
  if (name.startsWith('verification')) return 'f-verification';
  if (name.startsWith('critique')) return 'f-critique';
  return '';
}

function openDrawer() {
  $('drawer').hidden = false;
  $('scrim').hidden = false;
}

function closeDrawer() {
  $('drawer').hidden = true;
  $('scrim').hidden = true;
  state.open = null;
  writeHash();
}

// --- eventos ---

document.addEventListener('click', async (event) => {
  const target = event.target.closest('button');
  if (!target) return;
  if (target.dataset.card) return openCard(Number(target.dataset.card));
  if (target.dataset.epic) return openEpic(target.dataset.epic);
  if (target.dataset.file) {
    const id = Number($('files').dataset.card);
    for (const button of $('files').children) button.setAttribute('aria-pressed', String(button === target));
    state.open = { kind: 'card', id, file: target.dataset.file === 'card' ? null : target.dataset.file };
    writeHash();
    if (target.dataset.file === 'card') return openCard(id);
    return showFile(id, target.dataset.file);
  }
  if (target.dataset.view) {
    state.view = target.dataset.view;
    writeHash();
    return showView();
  }
  if (target.dataset.more !== undefined) {
    target.previousElementSibling.classList.remove('clamp');
    target.remove();
  }
  if (target.dataset.copy) navigator.clipboard?.writeText(target.dataset.copy);
  if (target.id === 'close') closeDrawer();
});

$('scrim').addEventListener('click', closeDrawer);
document.addEventListener('keydown', (event) => event.key === 'Escape' && !$('drawer').hidden && closeDrawer());
$('project').addEventListener('change', () => {
  state.project = Number($('project').value);
  state.raw = '';
  closeDrawer();
  refresh();
});

async function start() {
  readHash();
  await loadProjects();
  await refresh();
  if (state.open?.kind === 'card') openCard(state.open.id, state.open.file);
  if (state.open?.kind === 'epic') openEpic(state.open.slug);
  setInterval(() => document.visibilityState === 'visible' && refresh(), REFRESH_MS);
}

start();
