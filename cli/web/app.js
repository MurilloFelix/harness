import { escape, inline, renderMarkdown, splitFrontMatter } from './markdown.js';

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
  state.view = ['epics', 'vision'].includes(params.get('view')) ? params.get('view') : 'board';
  const card = params.get('card');
  const epic = params.get('epic');
  state.open = card ? { kind: 'card', id: Number(card), file: params.get('file') } : epic ? { kind: 'epic', slug: epic } : null;
}

function writeHash() {
  const params = new URLSearchParams({ p: state.project });
  if (state.view !== 'board') params.set('view', state.view);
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
    <ol class="steps">${guide.now.map((item) => `<li>${linkCards(inline(item))}</li>`).join('')}</ol>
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
  $('vision').hidden = state.view !== 'vision';
  if (state.view === 'vision' && !state.editingVision) loadVision();
}

// --- visão do projeto (opcional) ---

async function loadVision() {
  const data = await api(`/api/vision?p=${state.project}`);
  state.vision = data;
  if (!data.exists) {
    $('vision').innerHTML = `
      <div class="vision-empty">
        <h2>Este projeto não tem visão</h2>
        <p>A visão é opcional. Ela serve ao projeto que nasce com o Harness: para quem é, o problema, o que é, o que <b>não</b> é e a ordem dos marcos. Num projeto que já existia, ou para uma tarefa pontual, não precisa.</p>
        <p>Para criar com a ajuda do agente, peça <code>/vision</code> no chat. Ou comece aqui a partir do modelo.</p>
        <button class="act primary" data-vision="create">Criar a partir do modelo</button>
      </div>`;
    return;
  }
  $('vision').innerHTML = `
    <div class="vision-bar">
      <code>${escape(data.path)}</code>
      <button class="act" data-vision="edit">Editar</button>
    </div>
    <article class="doc vision-doc">${renderMarkdown(data.text)}</article>`;
}

function editVision(text) {
  state.editingVision = true;
  $('vision').innerHTML = `
    <form class="vision-edit">
      <textarea name="text" rows="28" spellcheck="true">${escape(text)}</textarea>
      <label>O que mudou e por quê (vai para <em>Mudanças</em>)
        <input name="change" placeholder="ex.: o app também precisa funcionar offline">
      </label>
      <div class="act-row">
        <button class="act primary" type="submit">Salvar</button>
        <button class="act" type="button" data-vision="cancel">Cancelar</button>
        <span class="act-note">Grava no arquivo, sem commit: o tech lead commita no próximo ciclo. Mudou o escopo? Depois, um <code>/spec</code> no chat.</span>
      </div>
    </form>`;
  $('vision').querySelector('textarea').focus();
}

async function saveVision(form) {
  try {
    const response = await fetch('/api/action', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-harness': '1' },
      body: JSON.stringify({ p: state.project, type: 'vision', text: form.text.value, change: form.change.value, expect: state.vision.version }),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error);
    toast(`${body.message}. O tech lead commita no próximo ciclo.`);
    state.editingVision = false;
    loadVision();
  } catch (error) {
    toast(`Não gravei: ${error.message}`, true);
  }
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
  state.card = { id, ...data };
  renderActions(data.actions);
  if (current === 'card') showDoc(data.body, data.card.cardFile);
  else await showFile(id, current);
  openDrawer();
}

async function showFile(id, name) {
  const data = await api(`/api/file?p=${state.project}&id=${id}&name=${encodeURIComponent(name)}`);
  showDoc(data.text, data.path);
  enableChecklist(name);
}

// --- decisões do dono pela página ---

const MOVES = { ideias: 'Ideias', backlog: 'Backlog', start: 'Liberar (Start)', descartado: 'Descartar' };

function renderActions(actions) {
  const parts = [];
  if (actions.move?.length) {
    parts.push(`<div class="act-row"><span class="act-label">Mover para</span>${actions.move
      .map((column) => `<button class="act${column === 'start' ? ' primary' : ''}${column === 'descartado' ? ' danger' : ''}" data-act="move" data-column="${column}">${MOVES[column]}</button>`)
      .join('')}</div>`);
  }
  if (actions.approvePlan) {
    parts.push(`<div class="act-row"><button class="act primary" data-act="approve-plan">Aprovar o plano</button><span class="act-note">Leia antes as <em>Decisões para o dono</em> e as <em>Inferências</em>, na aba Plano. Aprovado, o plano congela: mudança só por emenda.</span></div>`);
  }
  for (const id of actions.amendments) {
    parts.push(`<div class="act-row"><button class="act primary" data-act="approve-amendment" data-amendment="${id}">Aprovar a emenda ${id}</button><span class="act-note">Ela está no fim da aba Plano. Para recusar, diga no chat o que não serve.</span></div>`);
  }
  for (const question of actions.questions) {
    parts.push(`
      <form class="question" data-index="${question.index}">
        <div class="q-text">${renderMarkdown(question.text)}</div>
        <textarea name="answer" rows="2" placeholder="Sua resposta (a letra da opção já basta)" required></textarea>
        <button class="act primary" type="submit">Responder</button>
      </form>`);
  }
  if (actions.checklist) {
    parts.push(`<div class="act-row"><button class="act" data-file="${escape(actions.checklist.file)}">Abrir a checklist</button><span class="act-note">Marque cada item M depois de testar. O que falhar, conte no chat.</span></div>`);
  }
  $('actions').innerHTML = parts.join('');
  $('actions').hidden = parts.length === 0;
}

function enableChecklist(name) {
  const checklist = state.card?.actions.checklist;
  if (!checklist || checklist.file !== name) return;
  for (const input of $('doc').querySelectorAll('label.task input')) {
    const id = /^(M\d+):/.exec(input.parentElement.textContent.trim())?.[1];
    if (!id) continue;
    input.disabled = false;
    input.dataset.item = id;
  }
}

async function act(action, file) {
  const { id, versions } = state.card;
  try {
    const response = await fetch('/api/action', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-harness': '1' },
      body: JSON.stringify({ p: state.project, id, expect: versions[file], ...action }),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error);
    toast(`${body.message}. O tech lead commita no próximo ciclo.`);
  } catch (error) {
    toast(`Não gravei: ${error.message}`, true);
  }
  state.raw = '';
  await refresh();
  await openCard(id, state.open?.file ?? null);
}

function toast(message, bad = false) {
  const element = $('toast');
  element.textContent = message;
  element.classList.toggle('bad', bad);
  element.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (element.hidden = true), 6000);
}

async function openEpic(slug) {
  state.open = { kind: 'epic', slug };
  writeHash();
  const data = await api(`/api/epic?p=${state.project}&slug=${encodeURIComponent(slug)}`);
  $('drawer-title').innerHTML = `<div class="kicker">Épico · ${escape(data.status ?? 'formato antigo')}</div><h2>${escape(slug)}</h2>`;
  $('actions').hidden = true;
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
  if (target.dataset.act) return decide(target);
  if (target.dataset.vision === 'create') return editVision(state.vision.template);
  if (target.dataset.vision === 'edit') return editVision(state.vision.text);
  if (target.dataset.vision === 'cancel') {
    state.editingVision = false;
    return loadVision();
  }
  if (target.dataset.file) {
    const id = Number($('files').dataset.card);
    for (const button of $('files').children) button.setAttribute('aria-pressed', String(button.dataset.file === target.dataset.file));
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

// Toda decisão pede confirmação: ela grava no arquivo do projeto.
function decide(button) {
  const id = state.card.id;
  const { act: type, column, amendment } = button.dataset;
  if (type === 'move') {
    const question = column === 'descartado' ? `Descartar o #${id}? Ele sai do quadro e fica como histórico.` : `Mover o #${id} para ${MOVES[column]}?`;
    if (confirm(question)) act({ type, column }, 'card');
  }
  if (type === 'approve-plan' && confirm(`Aprovar o plano do #${id}?\n\nOs critérios ficam congelados: daqui em diante, mudança só por emenda.`)) {
    act({ type }, 'plan.md');
  }
  if (type === 'approve-amendment' && confirm(`Aprovar a emenda ${amendment} do #${id}?`)) act({ type, amendment }, 'plan.md');
}

document.addEventListener('submit', (event) => {
  const vision = event.target.closest('form.vision-edit');
  if (vision) {
    event.preventDefault();
    return saveVision(vision);
  }
  const form = event.target.closest('form.question');
  if (!form) return;
  event.preventDefault();
  act({ type: 'answer', index: Number(form.dataset.index), answer: form.answer.value }, 'pendencias.md');
});

document.addEventListener('change', (event) => {
  const input = event.target;
  if (!input.dataset?.item) return;
  act({ type: 'checklist', item: input.dataset.item, checked: input.checked }, state.card.actions.checklist.file);
});

$('scrim').addEventListener('click', closeDrawer);
document.addEventListener('keydown', (event) => event.key === 'Escape' && !$('drawer').hidden && closeDrawer());
$('project').addEventListener('change', () => {
  state.project = Number($('project').value);
  state.raw = '';
  state.editingVision = false;
  closeDrawer();
  refresh();
  if (state.view === 'vision') loadVision();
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
