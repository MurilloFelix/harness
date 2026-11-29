import { html, render, useEffect, useState } from './vendor/preact-htm.mjs';
import { api, copyText, onToast, readRoute, toast, writeRoute } from './lib.js';
import { Board } from './views/board.js';
import { CardPanel } from './views/card.js';
import { EpicPanel, Epics } from './views/epics.js';
import { Home } from './views/home.js';
import { Sidebar } from './views/sidebar.js';
import { Vision } from './views/vision.js';

const FALLBACK_MS = 30_000;
const VIEW_LABELS = { inicio: 'Início', quadro: 'Quadro', epicos: 'Épicos', visao: 'Visão' };

function App() {
  const [route, setRoute] = useState(readRoute);
  const [projects, setProjects] = useState([]);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [version, setVersion] = useState(0);
  const [live, setLive] = useState(false);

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
      .then((body) => alive && (setData(body), setError(null)))
      .catch((reason) => alive && setError(reason.message));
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

  useEffect(() => {
    const owner = data?.board.cards.filter((card) => card.column === 'dono').length ?? 0;
    const name = data?.project.name ?? 'Harness';
    document.title = owner > 0 ? `(${owner}) ${name} · Quadro do Harness` : `${name} · Quadro do Harness`;
  }, [data]);

  const openCard = (id, file = null) => navigate({ card: id, file, epic: null });
  const openEpic = (slug) => navigate({ epic: slug, card: null, file: null });
  const close = () => navigate({ card: null, file: null, epic: null });
  const views = { inicio: Home, quadro: Board, epicos: Epics, visao: Vision };
  const View = views[route.view];

  return html`
    <div class="shell">
      <${Sidebar}
        projects=${projects}
        project=${route.project}
        view=${route.view}
        data=${data}
        onProject=${(project) => navigate({ project, card: null, file: null, epic: null })}
        onView=${(view) => navigate({ view })}
        onOpenCard=${openCard}
      />
      <main class="main">
        <header class="topbar">
          <nav class="crumbs" aria-label="Onde você está">
            <span>${data?.project.name ?? 'Harness'}</span>
            <span class="sep">/</span>
            <b>${VIEW_LABELS[route.view]}</b>
          </nav>
          <span class=${`live${live ? '' : ' off'}`} title=${live ? 'A página se atualiza sozinha quando um arquivo do projeto muda' : 'Sem conexão com o servidor: tentando de novo'}>
            ${live ? 'Ao vivo' : 'Reconectando…'}
          </span>
        </header>
        ${error && html`<div class="error">Não consegui ler o projeto: ${error}</div>`}
        ${data
          ? html`<${View} data=${data} project=${route.project} onOpenCard=${openCard} onOpenEpic=${openEpic} onChanged=${refresh} />`
          : !error && html`<p class="muted">Carregando o quadro…</p>`}
      </main>
    </div>
    ${route.card &&
    html`<${CardPanel}
      key=${`${route.project}-${route.card}`}
      project=${route.project}
      projectName=${data?.project.name ?? ''}
      id=${route.card}
      file=${route.file}
      version=${version}
      entry=${data?.board.cards.find((card) => card.id === route.card)}
      onFile=${(file) => navigate({ file })}
      onClose=${close}
      onChanged=${refresh}
      onOpenCard=${openCard}
      onOpenEpic=${openEpic}
    />`}
    ${route.epic && html`<${EpicPanel} project=${route.project} slug=${route.epic} version=${version} onClose=${close} onOpenCard=${openCard} />`}
    <${Toast} />
  `;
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
