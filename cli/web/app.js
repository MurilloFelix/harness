import { html, render, useEffect, useRef, useState } from './vendor/preact-htm.mjs';
import { api, copyText, Loading, onToast, readRoute, REASONS, sendShortcut, toast, writeRoute } from './lib.js';
import { arrivals, notificationState, notificationsWanted, setNotificationsWanted } from './notify.js';
import { ignoresShortcuts, shortcutAction } from './shortcuts.js';
import { Board } from './views/board.js';
import { CardPanel } from './views/card.js';
import { Epics } from './views/epics.js';
import { Home } from './views/home.js';
import { Overview, ShortcutsHelp } from './views/overview.js';
import { Sidebar } from './views/sidebar.js';
import { Vision } from './views/vision.js';

const FALLBACK_MS = 30_000;
const OVERVIEW_MS = 60_000;
const VIEW_LABELS = { todos: 'Todos os projetos', inicio: 'Início', quadro: 'Quadro', epicos: 'Épicos', visao: 'Visão' };

function App() {
  const [route, setRoute] = useState(readRoute);
  const [projects, setProjects] = useState([]);
  const [data, setData] = useState(null);
  const [loaded, setLoaded] = useState(null); // o projeto de que o data é
  const [error, setError] = useState(null);
  const [version, setVersion] = useState(0);
  const [live, setLive] = useState(false);
  const [overview, setOverview] = useState(null);
  const [help, setHelp] = useState(false);
  const [notify, setNotify] = useState(() => notificationState(notificationsWanted()));
  const seen = useRef(null);

  // Muda o endereço e o estado juntos, para recarregar a página no mesmo lugar.
  const navigate = (patch) =>
    setRoute((current) => {
      const next = { ...current, ...patch };
      writeRoute(next);
      return next;
    });
  const refresh = () => setVersion((value) => value + 1);

  useEffect(() => {
    api('/api/projects').then(setProjects).catch((reason) => setError(reason.message));
  }, []);

  useEffect(() => {
    let alive = true;
    api(`/api/board?p=${route.project}`)
      .then((body) => alive && (setData(body), setLoaded(route.project), setError(null)))
      .catch((reason) => alive && (setLoaded(route.project), setError(reason.message)));
    return () => (alive = false);
  }, [route.project, version]);

  // Ao vivo: o servidor avisa quando um arquivo do projeto muda. A cada 30 s, uma busca de
  // garantia, para o caso de o aviso se perder.
  useEffect(() => {
    const events = new EventSource(`/api/events?p=${route.project}`);
    events.addEventListener('change', refresh);
    events.addEventListener('open', () => setLive(true));
    events.addEventListener('error', () => setLive(false));
    const timer = setInterval(() => document.visibilityState === 'visible' && refresh(), FALLBACK_MS);
    return () => {
      events.close();
      clearInterval(timer);
    };
  }, [route.project]);

  // Todos os projetos: lidos ao abrir, a cada mudança do projeto aberto e a cada minuto. É daqui
  // que saem a contagem da barra lateral e os avisos de "chegou para você".
  useEffect(() => {
    let alive = true;
    api('/api/overview')
      .then((body) => alive && setOverview(body))
      .catch(() => {});
    return () => (alive = false);
  }, [version]);
  useEffect(() => {
    const timer = setInterval(refresh, OVERVIEW_MS);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!overview) return;
    const { keys, arrived } = arrivals(seen.current, overview);
    seen.current = keys;
    for (const { project, item } of arrived) announce(project, item);
  }, [overview]);

  function announce(project, item) {
    const reason = REASONS[item.reason] ?? 'com você';
    if (document.visibilityState === 'visible') return toast(`#${item.id} chegou para você em ${project.name}: ${reason}.`);
    if (notificationState(notificationsWanted()) !== 'on') return;
    const notice = new Notification(`${project.name}: ${reason}`, { body: `#${item.id} ${item.titulo}`, tag: `${project.path}#${item.id}`, icon: '/favicon.svg' });
    notice.onclick = () => {
      window.focus();
      navigate({ project: project.index, card: item.id, file: null });
      notice.close();
    };
  }

  async function toggleNotify() {
    if (notify === 'unsupported') return toast('Este navegador não tem avisos.', true);
    if (notify === 'denied') return toast('Os avisos estão bloqueados para esta página: libere nas permissões do site, no cadeado da barra de endereço.', true);
    if (notify === 'on') {
      setNotificationsWanted(false);
      setNotify('off');
      return toast('Avisos desligados.');
    }
    const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    setNotificationsWanted(permission === 'granted');
    setNotify(notificationState(permission === 'granted'));
    toast(permission === 'granted' ? 'Avisos ligados: quando um card chegar para você com a aba em segundo plano, o navegador avisa.' : 'Sem permissão, sem avisos.', permission !== 'granted');
  }

  // Os atalhos de teclado (`?` mostra a lista).
  const keys = useRef({ pending: false, timer: 0 });
  useEffect(() => {
    const onKey = (event) => {
      if (ignoresShortcuts(event)) return;
      const state = keys.current;
      const { action, pending } = shortcutAction(event.key, { pending: state.pending, cardOpen: Boolean(route.card) || help });
      clearTimeout(state.timer);
      state.pending = pending;
      if (pending) state.timer = setTimeout(() => (state.pending = false), 1500);
      if (!action) return;
      event.preventDefault();
      if (action.type === 'help') return setHelp((shown) => !shown);
      if (action.type === 'view') {
        setHelp(false);
        return navigate({ view: action.view, card: null, file: null });
      }
      if (action.type === 'tab') return stepTab(action.step);
      if (action.type === 'board') {
        if (route.view !== 'quadro') navigate({ view: 'quadro' });
        sendShortcut(action.name);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [route.card, route.view, help]);

  useEffect(() => {
    const owner = data?.board.cards.filter((card) => card.column === 'dono').length ?? 0;
    const name = data?.project.name ?? 'Harness';
    document.title = owner > 0 ? `(${owner}) ${name} · Quadro do Harness` : `${name} · Quadro do Harness`;
  }, [data]);

  // O card abre por cima da página: o épico que estava aberto continua selecionado atrás dele.
  const openCard = (id, file = null) => navigate({ card: id, file });
  const openEpic = (slug) => navigate({ view: 'epicos', epic: slug, card: null, file: null });
  const close = () => navigate({ card: null, file: null });
  const views = { todos: Overview, inicio: Home, quadro: Board, epicos: Epics, visao: Vision };
  const totalOwner = overview?.reduce((sum, entry) => sum + (entry.owner?.length ?? 0), 0) ?? null;
  const View = views[route.view];
  // Trocou de projeto e o quadro novo ainda não chegou: nada do anterior fica na tela. Todos os
  // projetos não dependem do projeto aberto.
  const switching = loaded !== route.project;
  const current = switching ? null : data;
  const shown = route.view === 'todos' ? data : current;
  const projectName = current?.project.name ?? projects.find((entry) => entry.index === route.project)?.name ?? 'Harness';

  return html`
    <div class="shell">
      <${Sidebar}
        projects=${projects}
        project=${route.project}
        view=${route.view}
        data=${current}
        loading=${switching && !error}
        totalOwner=${totalOwner}
        onProject=${(project) => navigate({ project, card: null, file: null, epic: null })}
        onView=${(view) => navigate({ view })}
        onOpenCard=${openCard}
      />
      <main class="main">
        <header class="topbar">
          <nav class="crumbs" aria-label="Onde você está">
            ${route.view !== 'todos' && html`<span>${projectName}</span><span class="sep">/</span>`}
            <b>${VIEW_LABELS[route.view]}</b>
          </nav>
          <button class=${`top-btn notify-${notify}`} onClick=${toggleNotify} title="Avisar no navegador quando um card chegar para você">
            ${{ on: 'Avisos ligados', off: 'Ligar avisos', denied: 'Avisos bloqueados', unsupported: 'Sem avisos' }[notify]}
          </button>
          <button class="top-btn" onClick=${() => setHelp(true)} title="Atalhos de teclado (?)" aria-label="Atalhos de teclado">?</button>
          <span class=${`live${live ? '' : ' off'}`} title=${live ? 'A página se atualiza sozinha quando um arquivo do projeto muda' : 'Sem conexão com o servidor: tentando de novo'}>
            ${live ? 'Ao vivo' : 'Reconectando…'}
          </span>
        </header>
        ${error && html`<div class="error">Não consegui ler o projeto: ${error}</div>`}
        ${shown
          ? html`<${View}
              data=${shown}
              overview=${overview}
              project=${route.project}
              epic=${route.epic}
              onOpenCard=${openCard}
              onOpenCardIn=${(project, id) => navigate({ project, card: id, file: null })}
              onProject=${(project) => navigate({ project, view: 'inicio', card: null, file: null, epic: null })}
              onOpenEpic=${openEpic}
              onChanged=${refresh}
            />`
          : !error && html`<${Loading} label=${`Carregando ${projectName}… (a primeira abertura consulta os PRs no GitHub)`} />`}
      </main>
    </div>
    ${route.card &&
    html`<${CardPanel}
      key=${`${route.project}-${route.card}`}
      project=${route.project}
      projectName=${current?.project.name ?? ''}
      id=${route.card}
      file=${route.file}
      version=${version}
      entry=${current?.board.cards.find((card) => card.id === route.card)}
      onFile=${(file) => navigate({ file })}
      onClose=${close}
      onChanged=${refresh}
      onOpenCard=${openCard}
      onOpenEpic=${openEpic}
    />`}
    ${help && html`<${ShortcutsHelp} onClose=${() => setHelp(false)} />`}
    <${Toast} />
  `;
}

// Troca de aba no card aberto: a anterior ou a próxima, na ordem em que aparecem.
function stepTab(step) {
  const tabs = [...document.querySelectorAll('.modal-tabs [role="tab"]')];
  const current = tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true');
  tabs[(current + step + tabs.length) % tabs.length]?.click();
}

function Toast() {
  const [current, setCurrent] = useState(null);
  useEffect(
    () =>
      onToast((next) => {
        setCurrent(next);
        setTimeout(() => setCurrent((shown) => (shown === next ? null : shown)), 6000);
      }),
    [],
  );
  if (!current) return null;
  return html`<div class=${`toast${current.bad ? ' bad' : ''}`} role="status">${current.message}</div>`;
}

// O botão "Copiar" dos blocos de código, que entram como HTML pronto do markdown. Escuta na
// captura porque o card no meio da tela não deixa o clique subir (para não fechar).
document.addEventListener('click', async (event) => {
  const button = event.target.closest?.('.copy-code');
  if (!button) return;
  const text = button.parentElement.querySelector('code')?.textContent ?? '';
  if (!(await copyText(text))) return toast('Não consegui copiar: selecione o texto e use Ctrl+C.', true);
  button.textContent = 'Copiado';
  button.classList.add('done');
  setTimeout(() => {
    button.textContent = 'Copiar';
    button.classList.remove('done');
  }, 1500);
}, true);

render(html`<${App} />`, document.getElementById('app'));
