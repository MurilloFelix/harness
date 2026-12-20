import { useEffect, useState } from '../vendor/preact-htm.mjs';
import { inline, renderMarkdown } from '../markdown.js';
import { act, api, COLUMN_LABELS, copyText, fileLabel, html, Loading, REASONS, toast, useEscape, TicketLink } from '../lib.js';
import { AskText } from './ask.js';
import { CritiqueTopics, docMeta, PlanTopics, VerificationTopics } from './doc-topics.js';
import { MarkdownDoc } from './markdown-view.js';
import { PendenciasView } from './questions.js';
import { ReleaseTest, withoutReleaseSections } from './release-test.js';

const MOVES = { ideias: 'Ideias', backlog: 'Backlog', start: 'Liberar (Start)', descartado: 'Descartar' };
const OUTCOMES = {
  aprovado: ['aprovado', 'ok'],
  'aprovado-com-ressalvas': ['aprovado com ressalvas', 'ok'],
  'precisa-revisao': ['pede revisão', 'bad'],
  reprovado: ['reprovado', 'bad'],
  incompleto: ['incompleto', 'warn'],
};

// O card aberto no meio da tela: o conteúdo em abas à esquerda e, à direita, o estado, as
// decisões do dono e os detalhes. Nada aqui recarrega a página: o que muda aparece na hora.
export function CardPanel({ project, projectName, id, file, version, entry, onFile, onClose, onChanged, onOpenCard, onOpenEpic }) {
  const [data, setData] = useState(null);
  // O texto guarda de que arquivo ele é: assim nenhuma aba desenha o conteúdo da aba anterior.
  const [text, setText] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  useEscape(onClose);

  const files = data?.slice.files ?? [];
  const current = file && files.includes(file) ? file : null;
  const tab = tabOf(current);
  const loaded = data && text && text.file === current ? text.value : null;

  const reload = () => api(`/api/card?p=${project}&id=${id}`).then(setData);
  useEffect(() => {
    reload().catch((reason) => setError(reason.message));
  }, [project, id, version]);

  useEffect(() => {
    if (!data) return;
    if (!current) return setText({ file: null, value: data.body });
    let alive = true;
    api(`/api/file?p=${project}&id=${id}&name=${encodeURIComponent(current)}`)
      .then((body) => alive && setText({ file: current, value: evidenceLinks(body.text, project, id) }))
      .catch((reason) => alive && setError(reason.message));
    return () => (alive = false);
  }, [data, current]);

  async function decide(action, target, confirmation) {
    if (confirmation && !confirm(confirmation)) return false;
    setSaving(true);
    try {
      const body = await act(project, { id, expect: data.versions[target], ...action });
      toast(`${body.message}. O tech lead commita no próximo ciclo.`);
      await reload();
      onChanged();
      return true;
    } catch (reason) {
      toast(`Não gravei: ${reason.message}`, true);
      return false;
    } finally {
      setSaving(false);
    }
  }
  const request = (message) => decide({ type: 'request', text: message }, 'pendencias.md');

  const shown = entry ?? data?.card;
  const openTab = (key) => onFile(key === 'card' ? null : defaultFile(key, files, data?.rounds ?? []));
  const round = data?.rounds.find((item) => item.file === current);
  const meta = loaded !== null && ['plan', 'critique', 'verification'].includes(tab) ? docMeta(tab, loaded) : [];

  return html`
    <div class="modal-back" onClick=${onClose}>
      <div class="modal" role="dialog" aria-modal="true" aria-label=${shown?.titulo ?? `#${id}`} onClick=${(event) => event.stopPropagation()}>
        <header class="modal-top">
          <nav class="crumbs">
            <span>${projectName}</span>
            ${shown?.epico && html`<span class="sep">/</span><button class="link plain" onClick=${() => onOpenEpic(shown.epico)}>${shown.epico}</button>`}
            <span class="sep">/</span><b>#${id}</b>
          </nav>
          <span class="modal-tools">
            <button class="icon" title="Copiar o link deste card" onClick=${async () => toast(...((await copyText(location.href)) ? ['Link copiado.'] : ['Não consegui copiar o link.', true]))}>Copiar link</button>
            <button class="icon" aria-label="Fechar" onClick=${onClose}>✕</button>
          </span>
        </header>
        <div class="modal-grid">
          <section class="modal-main">
            <h1 class="modal-title">${shown?.titulo ?? `#${id}`}</h1>
            ${data && html`<${Tabs} files=${files} rounds=${data.rounds} tab=${tab} onTab=${openTab} />`}
            ${data &&
            (tab === 'critique' || tab === 'verification') &&
            html`<${RoundPicker} rounds=${data.rounds.filter((item) => item.kind === tab)} current=${current} onFile=${onFile} />`}
            <div class="modal-body">
              ${error && html`<p class="error">${error}</p>`}
              ${!error && loaded === null && html`<${Loading} label="Carregando o card…" />`}
              ${loaded !== null && html`<${Content} key=${current ?? 'card'} tab=${tab} text=${loaded} file=${current} data=${data} saving=${saving} decide=${decide} request=${request} />`}
            </div>
          </section>
          <aside class="modal-side">
            ${shown && html`<${StatusPill} card=${shown} />`}
            ${!data && !error && html`<${Loading} small />`}
            ${data && html`<${Decisions} data=${data} id=${id} current=${current} saving=${saving} decide=${decide} request=${request} onFile=${onFile} />`}
            ${meta.length > 0 && html`<${SideSection} title=${round ? roundName(round) : 'Plano'}><${MetaList} meta=${meta} /></${SideSection}>`}
            ${shown && data && html`<${SideSection} title="Card"><${Details} card=${shown} data=${data} onOpenCard=${onOpenCard} onOpenEpic=${onOpenEpic} /></${SideSection}>`}
            ${data?.rounds.length > 0 && html`<${SideSection} title="Rodadas"><${Timeline} rounds=${data.rounds} current=${current} onFile=${onFile} /></${SideSection}>`}
          </aside>
        </div>
      </div>
    </div>
  `;
}

// A evidência citada como `evidence/...` (relativa à pasta da fatia) vem do quadro, que a lê
// do worktree ou da branch.
// O caminho só entre crases (`evidence/r2/E2.log`) também vira link, fora dos blocos de código.
export function evidenceLinks(text, project, id) {
  let fence = null;
  const lines = text.split('\n').map((line) => {
    const marker = /^\s*(`{3,})/.exec(line)?.[1];
    if (marker && (!fence || marker.length >= fence.length)) {
      fence = fence ? null : marker;
      return line;
    }
    if (fence) return line;
    return line.replace(/`(evidence\/[^`\s]+)`/g, (_, file) => `[${file.split('/').pop()}](${file})`);
  });
  return lines.join('\n').replace(/\]\((evidence\/[^)\s]+)\)/g, (_, file) => `](/api/evidence?p=${project}&id=${id}&path=${encodeURIComponent(file)})`);
}

function Content({ tab, text, file, data, saving, decide, request }) {
  if (tab === 'verification') return html`<${VerificationTopics} text=${text} file=${file} actions=${data.actions} saving=${saving} decide=${decide} request=${request} />`;
  if (tab === 'plan') return html`<${PlanTopics} text=${text} actions=${data.actions} saving=${saving} request=${request} />`;
  if (tab === 'critique') return html`<${CritiqueTopics} text=${text} />`;
  if (tab === 'card' && data.actions.releaseTest?.length > 0) {
    return html`
      <${ReleaseTest} items=${data.actions.releaseTest} saving=${saving} decide=${(action, confirmation) => decide(action, 'card', confirmation)} />
      <${MarkdownDoc} text=${withoutReleaseSections(text)} fields=${false} title=${false} />
    `;
  }
  if (tab === 'pendencias' && data.actions.questions.length > 0) return html`<${PendenciasView} text=${text} questions=${data.actions.questions} saving=${saving} decide=${decide} />`;
  return html`<${MarkdownDoc} text=${text} fields=${tab !== 'card'} title=${tab !== 'card'} />`;
}

// --- abas ---

function tabOf(file) {
  if (!file) return 'card';
  if (file === 'plan.md') return 'plan';
  if (file === 'pendencias.md') return 'pendencias';
  if (file === 'spike.md') return 'spike';
  if (file.startsWith('critique-')) return 'critique';
  if (file.startsWith('verification-')) return 'verification';
  return `file:${file}`;
}

// Abrir a aba de críticas ou de verificação mostra a rodada mais recente (das críticas, a do
// plano; as das emendas ficam no seletor).
function defaultFile(tab, files, rounds) {
  if (tab.startsWith('file:')) return tab.slice(5);
  const named = { plan: 'plan.md', pendencias: 'pendencias.md', spike: 'spike.md' };
  if (named[tab]) return named[tab];
  const own = rounds.filter((round) => round.kind === tab);
  const main = own.filter((round) => !round.amendment);
  return (main.at(-1) ?? own.at(-1))?.file ?? files[0];
}

function Tabs({ files, rounds, tab, onTab }) {
  const critiques = rounds.filter((round) => round.kind === 'critique').length;
  const verifications = rounds.filter((round) => round.kind === 'verification').length;
  const known = new Set(['plan.md', 'pendencias.md', 'spike.md']);
  const others = files.filter((name) => !known.has(name) && !/^(critique|verification)-/.test(name));
  const tabs = [
    ['card', 'Card'],
    files.includes('plan.md') && ['plan', 'Plano'],
    files.includes('pendencias.md') && ['pendencias', 'Pendências'],
    files.includes('spike.md') && ['spike', 'Spike'],
    critiques > 0 && ['critique', `Críticas ${critiques}`],
    verifications > 0 && ['verification', `Verificação ${verifications}`],
    ...others.map((name) => [`file:${name}`, fileLabel(name)]),
  ].filter(Boolean);
  return html`
    <nav class="modal-tabs" role="tablist">
      ${tabs.map(([key, label]) => html`<button role="tab" aria-selected=${tab === key} onClick=${() => onTab(key)}>${label}</button>`)}
    </nav>
  `;
}

function roundName(round) {
  if (round.kind === 'verification') return `Verificação ${round.n}`;
  return round.amendment ? `Crítica ${round.amendment}.${round.n}` : `Crítica ${round.n}`;
}

function RoundPicker({ rounds, current, onFile }) {
  return html`
    <div class="rounds">
      <span class="muted small">Rodada</span>
      ${rounds.map((round) => {
        const [label, tone] = OUTCOMES[round.outcome] ?? ['sem veredito', ''];
        const name = round.amendment ? `${round.amendment}.${round.n}` : `r${round.n}`;
        return html`<button class=${`round ${tone}${round.file === current ? ' current' : ''}`} onClick=${() => onFile(round.file)}>${name} · ${label}</button>`;
      })}
    </div>
  `;
}

// --- coluna da direita ---

function SideSection({ title, children }) {
  return html`<section class="side-section"><h3>${title}</h3>${children}</section>`;
}

function StatusPill({ card }) {
  const label = card.column === 'dono' ? `Com você · ${REASONS[card.reason]}` : `${COLUMN_LABELS[card.column] ?? card.column}${card.detail ? ` · ${card.detail}` : ''}`;
  return html`<div class=${`status-pill col-${card.column}`}>${label}</div>${card.warning && html`<p class="warn">${card.warning}</p>`}`;
}

// Os dados do cabeçalho do arquivo aberto (a verificação, a crítica ou o plano).
function MetaList({ meta }) {
  const tone = (label, value) => {
    if (label !== 'Resultado' && label !== 'Veredito') return '';
    if (/^APROVADO/i.test(value)) return 'ok-text';
    return /^(REPROVADO|PRECISA)/i.test(value) ? 'bad-text' : 'warn-text';
  };
  return html`
    <dl class="details">
      ${meta.map(
        ([label, value]) => html`<dt>${label}</dt><dd class=${`${tone(label, value)}${value.includes('\n') ? ' doc' : ''}`} dangerouslySetInnerHTML=${{ __html: value.includes('\n') ? renderMarkdown(value.trim()) : inline(value) }}></dd>`,
      )}
    </dl>
  `;
}

function Decisions({ data, id, current, saving, decide, request, onFile }) {
  const { actions } = data;
  const [asking, setAsking] = useState(null);
  const parts = [];
  if (actions.approvePlan) {
    parts.push(html`
      <button class="btn primary wide" disabled=${saving} onClick=${() => decide({ type: 'approve-plan' }, 'plan.md', `Aprovar o plano do #${id}?\n\nOs critérios ficam congelados: daqui em diante, mudança só por emenda.`)}>Aprovar o plano</button>
      <p class="muted small">Leia antes o tópico <em>Decisões</em> da aba Plano: as decisões para o dono e as inferências.</p>
    `);
  }
  for (const amendment of actions.amendments) {
    parts.push(html`
      <div class="pair">
        <button class="btn primary" disabled=${saving} onClick=${() => decide({ type: 'approve-amendment', amendment }, 'plan.md', `Aprovar a emenda ${amendment} do #${id}?`)}>Aprovar ${amendment}</button>
        <button class="btn" disabled=${saving} onClick=${() => setAsking(`reject:${amendment}`)}>Recusar…</button>
      </div>
      ${asking === `reject:${amendment}` &&
      html`<${AskText} placeholder="Por que não serve?" button="Recusar" onCancel=${() => setAsking(null)} onSubmit=${async (value) => (await request(`**${amendment} recusada**: ${value}`)) && setAsking(null)} />`}
    `);
  }
  // As perguntas se respondem na aba Pendências, ao lado do texto inteiro: aqui, só o aviso.
  if (actions.questions.length > 0) {
    const count = actions.questions.length;
    const label = count === 1 ? '1 pergunta para você' : `${count} perguntas para você`;
    parts.push(
      current === 'pendencias.md'
        ? html`<p class="side-note"><b>${label}.</b> Escolha a opção no cartão da pergunta, ao lado.</p>`
        : html`<p class="side-note"><b>${label}.</b></p><button class="btn primary wide" onClick=${() => onFile('pendencias.md')}>Responder</button>`,
    );
  }
  if (actions.checklist && actions.checklist.file !== current) {
    parts.push(html`<button class="btn primary wide" onClick=${() => onFile(actions.checklist.file)}>Abrir a checklist</button>`);
  }
  if (actions.move?.length) {
    parts.push(html`
      <div class="move">
        <span class="muted small">Mover para</span>
        ${actions.move.map(
          (column) => html`
            <button
              class=${`btn${column === 'start' ? ' primary' : ''}${column === 'descartado' ? ' danger' : ''}`}
              disabled=${saving}
              onClick=${() => decide({ type: 'move', column }, 'card', column === 'descartado' ? `Descartar o #${id}? Ele sai do quadro e fica como histórico.` : `Mover o #${id} para ${MOVES[column]}?`)}
            >${MOVES[column]}</button>
          `,
        )}
      </div>
    `);
  }
  if (actions.request) {
    parts.push(
      asking === 'change'
        ? html`<${AskText} placeholder="O que precisa mudar?" button="Pedir ao agente" onCancel=${() => setAsking(null)} onSubmit=${async (value) => (await request(value)) && setAsking(null)} />`
        : html`<button class="btn wide" disabled=${saving} onClick=${() => setAsking('change')}>Pedir mudança…</button>`,
    );
  }
  if (parts.length === 0) return null;
  return html`<section class="decisions">${parts}</section>`;
}

function Details({ card, data, onOpenCard, onOpenEpic }) {
  const plan = data.plan;
  const rows = [
    ['Épico', card.epico && html`<button class="link plain" onClick=${() => onOpenEpic(card.epico)}>${card.epico}</button>`],
    ['Cobre', card.cobre?.length > 0 && card.cobre.join(', ')],
    ['Tipo', card.tipo],
    [card.ticketLabel ?? 'Ticket', card.ticket && html`<${TicketLink} item=${card} />`],
    ['Depende de', card.depende?.length > 0 && card.depende.map((dep) => html`<button class="link plain" onClick=${() => onOpenCard(dep)}>#${dep} </button>`)],
    ['Tags', card.tags?.length > 0 && card.tags.join(', ')],
    ['Prioridade', card.prioridade],
    ['Repositório', card.repo],
    ['Branch', data.slice.branch && html`<code>${data.slice.branch}</code>`],
    // Card em mais de um repositório (workspace): um PR por repositório.
    card.prs
      ? ['PRs', html`${card.prs.map((pr) => html`<div>${pr.repo}: ${pr.url ? html`<a href=${pr.url} target="_blank" rel="noopener noreferrer">#${pr.number}</a> ${prState(pr)}` : pr.unchecked ? 'não conferido (sem gh)' : 'sem PR'}</div>`)}`]
      : ['PR', card.pr && html`<a href=${card.pr.url} target="_blank" rel="noopener noreferrer">#${card.pr.number}</a> ${prState(card.pr)}`],
    ['Plano', plan?.status && plan.status.replace('-', ' ')],
    ['Aprovado', plan?.approval && html`${plan.approval.date} · <span class=${plan.changed ? 'bad-text' : 'ok-text'}>${plan.changed ? 'mudou depois' : 'hash confere'}</span>`],
  ].filter(([, value]) => value !== null && value !== undefined && value !== false && value !== '');
  return html`<dl class="details">${rows.map(([label, value]) => html`<dt>${label}</dt><dd>${value}</dd>`)}</dl>`;
}

function Timeline({ rounds, current, onFile }) {
  return html`
    <div class="timeline">
      ${rounds.map((round) => {
        const [label, tone] = OUTCOMES[round.outcome] ?? ['sem veredito', ''];
        return html`<button class=${`tl-item ${tone}${round.file === current ? ' current' : ''}`} onClick=${() => onFile(round.file)}><span>${roundName(round)}</span><span>${label}</span></button>`;
      })}
    </div>
  `;
}

function prState(pr) {
  const state = { OPEN: 'aberto', MERGED: 'mergeado', CLOSED: 'fechado' }[pr.state] ?? pr.state;
  const ci = { ok: 'CI ok', falhou: 'CI falhou', rodando: 'CI rodando' }[pr.ci];
  return ci ? `${state} · ${ci}` : state;
}
