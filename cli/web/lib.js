import { html, useEffect } from './vendor/preact-htm.mjs';

export { html };

// Enquanto algo chega do servidor: o card, o arquivo, o quadro de outro projeto.
export function Loading({ label = '', small = false }) {
  return html`<div class=${`loading${small ? ' small' : ''}`} role="status"><span class="spinner"></span>${label}</div>`;
}

export async function api(path) {
  const response = await fetch(path);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? response.statusText);
  return body;
}

// Grava uma decisão do dono. A página manda o cabeçalho e a origem dela; o servidor recusa
// qualquer outra coisa.
export async function act(project, action) {
  const response = await fetch('/api/action', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-harness': '1' },
    body: JSON.stringify({ p: project, ...action }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error);
  return body;
}

// --- avisos (toast), um de cada vez ---

const listeners = new Set();
export function toast(message, bad = false) {
  for (const listener of listeners) listener({ message, bad, at: Date.now() });
}
export function onToast(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// --- área de transferência ---

// Copia pelo campo escondido primeiro, que funciona na hora em qualquer navegador; a API nova
// fica de reserva, com prazo, porque em alguns painéis embutidos a promessa nunca termina.
export async function copyText(text) {
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  document.body.append(field);
  field.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  field.remove();
  if (ok || !navigator.clipboard) return ok;
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1500));
  return Promise.race([navigator.clipboard.writeText(text), timeout]).then(
    () => true,
    () => false,
  );
}

// --- rótulos ---

export const COLUMN_LABELS = {
  ideias: 'Ideias',
  backlog: 'Backlog',
  start: 'Start',
  bloqueado: 'Bloqueado',
  agente: 'Com o agente',
  dono: 'Com você',
  feito: 'Feito',
  descartado: 'Descartado',
};

export const REASONS = {
  plano: 'aprovar o plano',
  decisao: 'decidir',
  emenda: 'aprovar a emenda',
  teste: 'testar',
  merge: 'fazer o merge',
  release: 'release',
  'teste-release': 'testar o release',
  tela: 'ajustar a tela',
};

export function statusOf(card) {
  if (card.column === 'dono') return REASONS[card.reason] ?? 'com você';
  return card.detail ?? COLUMN_LABELS[card.column] ?? card.column;
}

// Onde a fatia está no caminho plano → crítica → implementação → verificação, para a barra
// de progresso da lista "Em andamento". É uma indicação, não uma medida.
export function progressOf(card) {
  if (card.column === 'feito') return 100;
  if (card.column === 'dono') return { plano: 35, decisao: 20, emenda: 60, teste: 90, merge: 95, release: 95, 'teste-release': 92 }[card.reason] ?? 50;
  const byStatus = { 'em-critica': 25, aprovado: 40, 'em-implementacao': 60, implementado: 80 };
  return byStatus[card.planStatus] ?? (card.tipo === 'correcao' ? 50 : 10);
}

export function fileLabel(name) {
  if (name === 'plan.md') return 'Plano';
  if (name === 'pendencias.md') return 'Pendências';
  if (name === 'spike.md') return 'Spike';
  if (name === 'usage.md') return 'Consumo';
  if (name === 'baseline.md') return 'Baseline';
  let match = /^critique-r(\d+)\.md$/.exec(name);
  if (match) return `Crítica ${match[1]}`;
  match = /^critique-(e\d+)-r(\d+)\.md$/.exec(name);
  if (match) return `Crítica ${match[1].toUpperCase()}.${match[2]}`;
  match = /^verification-r(\d+)\.md$/.exec(name);
  if (match) return `Verificação ${match[1]}`;
  return name;
}

// --- endereço (#p=0&view=quadro&card=31&file=plan.md) ---

export const VIEWS = ['todos', 'inicio', 'quadro', 'epicos', 'visao'];

export function readRoute() {
  const params = new URLSearchParams(location.hash.slice(1));
  const view = VIEWS.includes(params.get('view')) ? params.get('view') : 'inicio';
  return {
    project: Number(params.get('p') ?? 0),
    view,
    card: params.get('card') ? Number(params.get('card')) : null,
    file: params.get('file'),
    epic: params.get('epic'),
  };
}

export function writeRoute(route) {
  const params = new URLSearchParams({ p: route.project, view: route.view });
  if (route.card) params.set('card', route.card);
  if (route.card && route.file) params.set('file', route.file);
  if (route.epic) params.set('epic', route.epic);
  history.replaceState(null, '', `#${params}`);
}

// Esc fecha (o card, a gaveta), menos quando o dono está escrevendo: aí ele só sai do campo.
export function useEscape(onClose) {
  useEffect(() => {
    const handler = (event) => event.key === 'Escape' && !/^(TEXTAREA|INPUT)$/.test(event.target.tagName) && onClose();
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);
}

// Os atalhos que são de uma tela (o filtro e as ideias do quadro): o app pede, a tela atende.
// Se a tela ainda não estava aberta, ela pega o pedido pendente ao montar.
let pendingShortcut = null;

export function sendShortcut(name) {
  pendingShortcut = name;
  window.dispatchEvent(new CustomEvent('harness:shortcut', { detail: name }));
}

export function takeShortcut() {
  const name = pendingShortcut;
  pendingShortcut = null;
  return name;
}

// O id no board do time, com link quando o harness.yml diz o endereço.
export function TicketLink({ item }) {
  if (!item.ticket) return null;
  return item.ticketUrl ? html`<a href=${item.ticketUrl} target="_blank" rel="noopener noreferrer">${item.ticket}</a>` : item.ticket;
}
