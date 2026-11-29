import { useEffect, useState } from '../vendor/preact-htm.mjs';
import { inline, renderMarkdown } from '../markdown.js';
import { act, api, COLUMN_LABELS, fileLabel, html, REASONS, toast } from '../lib.js';
import { useEscape } from './epics.js';
import { MarkdownDoc } from './markdown-view.js';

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
  const [text, setText] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  useEscape(onClose);

  const files = data?.slice.files ?? [];
  const current = file && files.includes(file) ? file : null;
  const tab = tabOf(current);

  const reload = () => api(`/api/card?p=${project}&id=${id}`).then(setData);
  useEffect(() => {
    reload().catch((reason) => setError(reason.message));
  }, [project, id, version]);

  useEffect(() => {
    if (!data) return;
    if (!current) return setText(data.body);
    api(`/api/file?p=${project}&id=${id}&name=${encodeURIComponent(current)}`)
      .then((body) => setText(body.text))
      .catch((reason) => setError(reason.message));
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
  // Com a verificação aberta, os dados do teste dela vão para o topo da coluna da direita.
  const testMeta = tab === 'verification' && text !== null ? parseVerification(text).meta : null;
  const openTab = (key) => onFile(key === 'card' ? null : defaultFile(key, files, data?.rounds ?? []));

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
            <button class="icon" title="Copiar o link deste card" onClick=${() => navigator.clipboard?.writeText(location.href).then(() => toast('Link copiado.'))}>Copiar link</button>
            <button class="icon" aria-label="Fechar" onClick=${onClose}>✕</button>
          </span>
        </header>
        <div class="modal-grid">
          <section class="modal-main">
            <h1 class="modal-title">${shown?.titulo ?? `#${id}`}</h1>
            ${data && html`<${Tabs} files=${files} rounds=${data.rounds} tab=${tab} onTab=${openTab} />`}
            ${(tab === 'critique' || tab === 'verification') &&
            html`<${RoundPicker} rounds=${data.rounds.filter((round) => round.kind === tab)} current=${current} onFile=${onFile} />`}
            <div class="modal-body">
              ${error && html`<p class="error">${error}</p>`}
              ${text !== null && tab === 'verification'
                ? html`<${Verification} key=${current} text=${text} file=${current} actions=${data.actions} saving=${saving} decide=${decide} request=${request} />`
                : text !== null && tab === 'plan'
                  ? html`<${Plan} text=${text} actions=${data.actions} saving=${saving} request=${request} />`
                  : text !== null && html`<${MarkdownDoc} text=${text} fields=${tab !== 'card'} title=${tab !== 'card'} />`}
            </div>
          </section>
          <aside class="modal-side">
            ${testMeta?.length > 0 && html`<${TestMeta} meta=${testMeta} />`}
            ${shown && html`<${StatusPill} card=${shown} />`}
            ${data && html`<${Decisions} data=${data} id=${id} current=${current} saving=${saving} decide=${decide} request=${request} onFile=${onFile} />`}
            ${shown && data && html`<${Details} card=${shown} data=${data} onOpenCard=${onOpenCard} onOpenEpic=${onOpenEpic} onFile=${onFile} />`}
          </aside>
        </div>
      </div>
    </div>
  `;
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

// --- verificação: os tópicos do arquivo em abas, a checklist aberta primeiro ---

// Os dados do teste (data, branch, commit, ambiente, resultado) e as seções do arquivo. Os
// dados vão para a coluna da direita; as seções viram as abas de tópico.
export function parseVerification(text) {
  const lines = text.split(/\r?\n/);
  let first = lines.findIndex((line) => /^## /.test(line));
  if (first < 0) first = lines.length;
  const meta = lines
    .slice(0, first)
    .map((line) => /^- \*\*(.+?):\*\*\s*(.*)$/.exec(line))
    .filter(Boolean)
    .map((match) => [match[1], match[2]]);
  const sections = [];
  for (const line of lines.slice(first)) {
    const heading = /^## (.+)$/.exec(line);
    if (heading) sections.push({ title: heading[1].trim(), body: [] });
    else sections.at(-1)?.body.push(line);
  }
  return { meta, sections: sections.map((section) => ({ ...section, body: section.body.join('\n') })) };
}

// "Observações (fora dos critérios, não afetam o resultado)" vira "Observações" na aba.
function topicLabel(title) {
  return title.replace(/\s*\(.*\)\s*$/, '');
}

function Verification({ text, file, actions, saving, decide, request }) {
  const { sections } = parseVerification(text);
  const checklistSection = sections.find((section) => /^Checklist manual/i.test(section.title));
  const { preparation, items } = parseChecklist(checklistSection?.body ?? '');
  const others = sections.filter((section) => section !== checklistSection);
  const topics = [
    preparation.trim() && { key: 'prep', label: 'Preparação' },
    items.length > 0 && { key: 'checklist', label: 'Checklist' },
    ...others.map((section, index) => ({ key: `s${index}`, label: topicLabel(section.title), section })),
  ].filter(Boolean);
  const [topic, setTopic] = useState(items.length > 0 ? 'checklist' : topics[0]?.key);
  const current = topics.find((item) => item.key === topic) ?? topics[0];

  return html`
    <nav class="topics" role="tablist">
      ${topics.map(
        (item) => html`
          <button role="tab" aria-selected=${item.key === current?.key} class=${item.key === 'checklist' ? 'topic-main' : ''} onClick=${() => setTopic(item.key)}>
            ${item.label}${item.key === 'checklist' ? html` <${ChecklistCount} items=${items} />` : ''}
          </button>
        `,
      )}
    </nav>
    ${current?.key === 'prep' && html`<div class="doc topic-body" dangerouslySetInnerHTML=${{ __html: renderMarkdown(preparation) }}></div>`}
    ${current?.key === 'checklist' &&
    html`<${Checklist} items=${items} file=${file} actions=${actions} saving=${saving} decide=${decide} request=${request} />`}
    ${current?.section && html`<div class="topic-body"><${MarkdownDoc} text=${current.section.body} /></div>`}
  `;
}

function ChecklistCount({ items }) {
  const done = items.filter((item) => item.checked).length;
  return html`<span class="topic-count">${done}/${items.length}</span>`;
}

// Todos os itens abertos, com os passos e o esperado à vista. Marcar é instantâneo e volta
// atrás se a gravação falhar.
function Checklist({ items, file, actions, saving, decide, request }) {
  const editable = actions.checklist?.file === file;
  const [checked, setChecked] = useState(() => Object.fromEntries(items.map((item) => [item.id, item.checked])));
  const [failing, setFailing] = useState(null);

  async function toggle(item, value) {
    setChecked((state) => ({ ...state, [item.id]: value }));
    const ok = await decide({ type: 'checklist', item: item.id, checked: value }, file);
    if (!ok) setChecked((state) => ({ ...state, [item.id]: !value }));
  }

  return html`
    <div class="checklist">
      <p class="muted small checklist-note">
        ${editable ? 'Marque cada item depois de testar. O que falhar, aponte em "Falhou".' : 'Só leitura: a checklist é marcada na rodada aprovada, quando o card chega para você testar.'}
      </p>
      ${items.map(
        (item) => html`
          <div class=${`check-item${checked[item.id] ? ' done' : ''}`} key=${item.id}>
            <label>
              <input type="checkbox" checked=${checked[item.id]} disabled=${!editable || saving} onChange=${(event) => toggle(item, event.target.checked)} />
              <b>${item.id}</b>
              <span dangerouslySetInnerHTML=${{ __html: inline(item.title) }}></span>
            </label>
            ${item.details.trim() && html`<div class="doc check-steps" dangerouslySetInnerHTML=${{ __html: renderMarkdown(item.details) }}></div>`}
            ${actions.request &&
            (failing === item.id
              ? html`<${AskText}
                  placeholder=${`O que aconteceu no ${item.id}?`}
                  button="Avisar o agente"
                  onCancel=${() => setFailing(null)}
                  onSubmit=${async (value) => (await request(`**${item.id} falhou** (${fileLabel(file)}): ${value}`)) && setFailing(null)}
                />`
              : html`<button class="text-btn danger" onClick=${() => setFailing(item.id)}>Falhou…</button>`)}
          </div>
        `,
      )}
    </div>
  `;
}

// Os itens M da checklist: a primeira linha é o título; as recuadas abaixo, os passos e o
// esperado. O que vem antes do primeiro item (pasta, preparação, o que fazer se falhar) é a
// preparação.
export function parseChecklist(block) {
  const lines = block.split(/\r?\n/);
  const items = [];
  const preparation = [];
  let current = null;
  for (const line of lines) {
    const item = /^- \[( |x|X)\] \*\*(M\d+):\*\*\s*(.*)$/.exec(line);
    if (item) {
      current = { id: item[2], checked: item[1] !== ' ', title: item[3], details: [] };
      items.push(current);
    } else if (current && (/^\s/.test(line) || line === '')) {
      current.details.push(line.replace(/^ {2}/, ''));
    } else {
      current = null;
      preparation.push(line);
    }
  }
  return {
    preparation: preparation.join('\n').trim(),
    items: items.map((item) => ({ ...item, details: item.details.join('\n').trim() })),
  };
}

// --- plano: as inferências com o "corrigir" no topo ---

function Plan({ text, actions, saving, request }) {
  const inferences = [...text.matchAll(/^- \*\*(INF\d+):\*\*\s*(.+)$/gm)].map((match) => ({ id: match[1], text: match[2] }));
  const [fixing, setFixing] = useState(null);
  return html`
    ${inferences.length > 0 &&
    html`<div class="inferences">
      <div class="checklist-head"><b>Inferências</b><span class="muted small">o que o plano supôs sem você dizer; corrija o que estiver errado</span></div>
      ${inferences.map(
        (item) => html`
          <div class="inference" key=${item.id}>
            <div><b>${item.id}</b> <span dangerouslySetInnerHTML=${{ __html: inline(item.text) }}></span></div>
            ${actions.request &&
            (fixing === item.id
              ? html`<${AskText}
                  placeholder=${`Como é, de verdade? (${item.id})`}
                  button="Corrigir"
                  onCancel=${() => setFixing(null)}
                  onSubmit=${async (value) => (await request(`**${item.id}**: ${value}`)) && setFixing(null)}
                />`
              : html`<button class="text-btn" disabled=${saving} onClick=${() => setFixing(item.id)}>Corrigir…</button>`)}
          </div>
        `,
      )}
    </div>`}
    <${MarkdownDoc} text=${text} />
  `;
}

// --- painel da direita ---

function TestMeta({ meta }) {
  const tone = (label, value) => {
    if (label !== 'Resultado') return '';
    if (/^APROVADO/i.test(value)) return 'ok-text';
    return /^REPROVADO/i.test(value) ? 'bad-text' : 'warn-text';
  };
  return html`
    <dl class="details test-meta">
      ${meta.map(([label, value]) => html`<dt>${label}</dt><dd class=${tone(label, value)} dangerouslySetInnerHTML=${{ __html: inline(value) }}></dd>`)}
    </dl>
  `;
}

function StatusPill({ card }) {
  const label = card.column === 'dono' ? `Com você · ${REASONS[card.reason]}` : `${COLUMN_LABELS[card.column] ?? card.column}${card.detail ? ` · ${card.detail}` : ''}`;
  return html`<div class=${`status-pill col-${card.column}`}>${label}</div>${card.warning && html`<p class="warn">${card.warning}</p>`}`;
}

function Decisions({ data, id, current, saving, decide, request, onFile }) {
  const { actions } = data;
  const [asking, setAsking] = useState(null);
  const parts = [];
  if (actions.approvePlan) {
    parts.push(html`
      <button class="btn primary wide" disabled=${saving} onClick=${() => decide({ type: 'approve-plan' }, 'plan.md', `Aprovar o plano do #${id}?\n\nOs critérios ficam congelados: daqui em diante, mudança só por emenda.`)}>Aprovar o plano</button>
      <p class="muted small">Leia antes as <em>Decisões para o dono</em> e as <em>Inferências</em>, na aba Plano.</p>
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
  for (const question of actions.questions) {
    parts.push(html`<${Question} question=${question} saving=${saving} decide=${decide} />`);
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

function Question({ question, saving, decide }) {
  const [answer, setAnswer] = useState('');
  return html`
    <form
      class="question"
      onSubmit=${async (event) => {
        event.preventDefault();
        const typed = event.currentTarget.querySelector('textarea').value;
        if (!typed.trim()) return toast('Escreva a resposta antes de enviar.', true);
        if (await decide({ type: 'answer', index: question.index, answer: typed }, 'pendencias.md')) setAnswer('');
      }}
    >
      <div class="q-text doc" dangerouslySetInnerHTML=${{ __html: renderMarkdown(question.text) }}></div>
      <textarea rows="2" placeholder="Sua resposta (a letra da opção já basta)" value=${answer} onInput=${(event) => setAnswer(event.target.value)}></textarea>
      <button class="btn primary" type="submit" disabled=${saving}>Responder</button>
    </form>
  `;
}

function Details({ card, data, onOpenCard, onOpenEpic, onFile }) {
  const plan = data.plan;
  const rows = [
    ['Épico', card.epico && html`<button class="link plain" onClick=${() => onOpenEpic(card.epico)}>${card.epico}</button>`],
    ['Cobre', card.cobre?.length > 0 && card.cobre.join(', ')],
    ['Tipo', card.tipo],
    ['Depende de', card.depende?.length > 0 && card.depende.map((dep) => html`<button class="link plain" onClick=${() => onOpenCard(dep)}>#${dep} </button>`)],
    ['Tags', card.tags?.length > 0 && card.tags.join(', ')],
    ['Prioridade', card.prioridade],
    ['Branch', data.slice.branch && html`<code>${data.slice.branch}</code>`],
    ['PR', card.pr && html`<a href=${card.pr.url} target="_blank" rel="noopener noreferrer">#${card.pr.number}</a> ${prState(card.pr)}`],
    ['Plano', plan?.status && plan.status.replace('-', ' ')],
    ['Aprovado', plan?.approval && html`${plan.approval.date} · <span class=${plan.changed ? 'bad-text' : 'ok-text'}>${plan.changed ? 'mudou depois' : 'hash confere'}</span>`],
  ].filter(([, value]) => value !== null && value !== undefined && value !== false && value !== '');
  return html`
    <dl class="details">${rows.map(([label, value]) => html`<dt>${label}</dt><dd>${value}</dd>`)}</dl>
    ${data.rounds.length > 0 &&
    html`<div class="timeline">
      <div class="muted small">Rodadas</div>
      ${data.rounds.map((round) => {
        const [label, tone] = OUTCOMES[round.outcome] ?? ['sem veredito', ''];
        const name = round.kind === 'critique' ? `Crítica ${round.amendment ? `${round.amendment}.${round.n}` : round.n}` : `Verificação ${round.n}`;
        return html`<button class=${`tl-item ${tone}`} onClick=${() => onFile(round.file)}><span>${name}</span><span>${label}</span></button>`;
      })}
    </div>`}
  `;
}

function prState(pr) {
  const state = { OPEN: 'aberto', MERGED: 'mergeado', CLOSED: 'fechado' }[pr.state] ?? pr.state;
  const ci = { ok: 'CI ok', falhou: 'CI falhou', rodando: 'CI rodando' }[pr.ci];
  return ci ? `${state} · ${ci}` : state;
}

// Um campo de texto que aparece no lugar do botão, para o "falhou", o "corrigir" e o "recusar".
function AskText({ placeholder, button, onSubmit, onCancel }) {
  const [value, setValue] = useState('');
  return html`
    <form
      class="ask"
      onSubmit=${(event) => {
        event.preventDefault();
        const typed = event.currentTarget.querySelector('textarea').value.trim();
        if (!typed) return toast('Escreva antes de enviar.', true);
        onSubmit(typed);
      }}
    >
      <textarea rows="2" placeholder=${placeholder} value=${value} onInput=${(event) => setValue(event.target.value)} autofocus></textarea>
      <div class="pair">
        <button class="btn primary" type="submit">${button}</button>
        <button class="btn" type="button" onClick=${onCancel}>Cancelar</button>
      </div>
    </form>
  `;
}
