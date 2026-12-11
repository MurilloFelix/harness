import { useState } from '../vendor/preact-htm.mjs';
import { inline, renderMarkdown } from '../markdown.js';
import { fileLabel, html } from '../lib.js';
import { AskText } from './ask.js';
import { MarkdownDoc } from './markdown-view.js';

// Os arquivos da fatia em tópicos: os dados do cabeçalho (`- **Campo:** valor`, antes da
// primeira seção) vão para a coluna da direita, e as seções `##` viram as abas de tópico.

export function parseDoc(text) {
  const lines = text.split(/\r?\n/);
  let first = lines.findIndex((line) => /^## /.test(line));
  if (first < 0) first = lines.length;
  // Os dados são o bloco de campos do topo, logo depois do título `#`. Um campo pode ter
  // subitens nas linhas recuadas abaixo (a lista de ADRs, por exemplo). O primeiro parágrafo
  // encerra o bloco: dali até a primeira seção é a abertura do arquivo, que vira um tópico.
  const meta = [];
  const intro = [];
  let phase = 'start';
  for (const line of lines.slice(0, first)) {
    if (phase !== 'intro') {
      if (/^# /.test(line) || line.trim() === '') continue;
      const field = /^- \*\*(.+?):\*\*\s*(.*)$/.exec(line);
      if (field) {
        meta.push([field[1], field[2]]);
        phase = 'meta';
        continue;
      }
      if (phase === 'meta' && /^\s+\S/.test(line)) {
        meta.at(-1)[1] += `\n${line.replace(/^ {2}/, '')}`;
        continue;
      }
      phase = 'intro';
    }
    intro.push(line);
  }
  const sections = [];
  for (const line of lines.slice(first)) {
    const heading = /^## (.+)$/.exec(line);
    if (heading) sections.push({ title: heading[1].trim(), body: [] });
    else sections.at(-1)?.body.push(line);
  }
  return {
    meta,
    intro: intro.join('\n').trim(),
    sections: sections.map((section) => ({ ...section, body: section.body.join('\n') })),
  };
}

// Do cabeçalho do plano, o que já aparece em outro lugar (o card, o épico, o status e a
// aprovação, na seção do card) e o que vira tópico (a trilha) não vão para a direita.
const PLAN_META_HIDDEN = new Set(['Card', 'Épico', 'Status', 'Aprovação', 'Trilha']);

export function docMeta(kind, text) {
  const meta = parseDoc(text).meta.filter(([, value]) => value.trim() !== '');
  return kind === 'plan' ? meta.filter(([label]) => !PLAN_META_HIDDEN.has(label)) : meta;
}

// Os nomes das seções dos modelos ficam curtos na barra, para ela caber numa linha; o nome
// inteiro aparece ao passar o mouse. O resto perde só o parêntese do fim: "Observações (fora
// dos critérios, não afetam o resultado)" vira "Observações".
const SHORT_LABELS = [
  [/^situacao d(as criticas anteriores|a rodada anterior)/, 'Anteriores'],
  [/^criterios m que poderiam virar a/, 'M que viram A'],
  [/^perguntas para o autor/, 'Perguntas'],
  [/^o que conferi/, 'Conferido'],
  [/^detalhes das falhas/, 'Falhas'],
  [/^verificacao padrao/, 'Padrão'],
];

export function topicLabel(title) {
  const short = SHORT_LABELS.find(([pattern]) => pattern.test(normalize(title)));
  return short ? short[1] : title.replace(/\s*\(.*\)\s*$/, '');
}

function topicOf(key, section, render) {
  return { key, label: topicLabel(section.title), full: section.title, render };
}

function normalize(text) {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

// A abertura do arquivo entra sem título; as seções, com o `##` delas.
function asMarkdown(sections) {
  return sections.map((section) => (section.opening ? section.body : `## ${section.title}\n${section.body}`)).join('\n\n');
}

function Topics({ topics, initial }) {
  const [chosen, setChosen] = useState(initial ?? topics[0]?.key);
  const current = topics.find((topic) => topic.key === chosen) ?? topics[0];
  if (!current) return null;
  return html`
    <nav class="topics" role="tablist">
      ${topics.map(
        (topic) => html`
          <button
            role="tab"
            aria-selected=${topic.key === current.key}
            class=${topic.main ? 'topic-main' : ''}
            title=${topic.full && topic.full !== topic.label ? topic.full : undefined}
            onClick=${() => setChosen(topic.key)}
          >
            ${topic.label}${topic.count && html` <span class="topic-count">${topic.count}</span>`}
          </button>
        `,
      )}
    </nav>
    <div class="topic-body">${current.render()}</div>
  `;
}

// --- crítica: cada seção é um tópico ---

export function CritiqueTopics({ text }) {
  const { intro, sections } = parseDoc(text);
  if (sections.length === 0) return html`<${MarkdownDoc} text=${text} />`;
  const topics = [
    intro && { key: 'intro', label: 'Resumo', render: () => html`<${MarkdownDoc} text=${intro} />` },
    ...sections.map((section, index) => topicOf(`s${index}`, section, () => html`<${MarkdownDoc} text=${section.body} />`)),
  ].filter(Boolean);
  return html`<${Topics} topics=${topics} />`;
}

// --- plano: as seções do modelo juntas em poucos tópicos ---

const PLAN_GROUPS = [
  { key: 'resumo', label: 'Resumo', titles: ['Objetivo', 'Fora de escopo', 'Riscos'] },
  { key: 'decisoes', label: 'Decisões', titles: ['Decisões para o dono', 'Inferências', 'Emendas'] },
  { key: 'criterios', label: 'Critérios', titles: ['Critérios de aceite'] },
  { key: 'como', label: 'Como será feito', titles: ['Desenho', 'Passos'] },
  { key: 'trilha', label: 'Trilha e críticas', titles: ['Trilha', 'Respostas às perguntas das críticas'] },
];

export function PlanTopics({ text, actions, saving, request }) {
  const { meta, intro, sections } = parseDoc(text);
  const track = meta.find(([label]) => label === 'Trilha');
  // A abertura do plano, se houver, vai para o topo do Resumo.
  const opening = intro ? [{ title: 'Objetivo', body: intro, opening: true }] : [];
  const all = [...opening, ...sections, ...(track ? [{ title: 'Trilha', body: `\n${track[1]}\n` }] : [])];
  const groupOf = (title) => PLAN_GROUPS.find((group) => group.titles.some((name) => normalize(title).startsWith(normalize(name))));
  const leftovers = all.filter((section) => !groupOf(section.title));
  const groups = [...PLAN_GROUPS, { key: 'outros', label: 'Outros', titles: [] }]
    .map((group) => ({
      ...group,
      sections: group.key === 'outros' ? leftovers : all.filter((section) => groupOf(section.title) === group),
    }))
    .filter((group) => group.sections.length > 0);
  if (groups.length === 0) return html`<${MarkdownDoc} text=${text} />`;

  const topics = groups.map((group) => ({
    key: group.key,
    label: group.label,
    render: () => {
      if (group.key !== 'decisoes') return html`<${MarkdownDoc} text=${asMarkdown(group.sections)} />`;
      const inferences = group.sections.find((section) => normalize(section.title).startsWith('inferencias'));
      const rest = group.sections.filter((section) => section !== inferences);
      return html`
        ${inferences && html`<${Inferences} body=${inferences.body} actions=${actions} saving=${saving} request=${request} />`}
        <${MarkdownDoc} text=${asMarkdown(rest)} />
      `;
    },
  }));
  return html`<${Topics} topics=${topics} />`;
}

function Inferences({ body, actions, saving, request }) {
  const items = [...body.matchAll(/^- \*\*(INF\d+):\*\*\s*(.+)$/gm)].map((match) => ({ id: match[1], text: match[2] }));
  const [fixing, setFixing] = useState(null);
  if (items.length === 0) return html`<${MarkdownDoc} text=${`## Inferências\n${body}`} />`;
  return html`
    <div class="inferences">
      <div class="checklist-head"><b>Inferências</b><span class="muted small">o que o plano supôs sem você dizer; corrija o que estiver errado</span></div>
      ${items.map(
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
    </div>
  `;
}

// --- verificação: a checklist aberta primeiro ---

export function VerificationTopics({ text, file, actions, saving, decide, request }) {
  const { intro, sections } = parseDoc(text);
  const checklistSection = sections.find((section) => /^Checklist manual/i.test(section.title));
  const { preparation, items } = parseChecklist(checklistSection?.body ?? '');
  const others = sections.filter((section) => section !== checklistSection);
  const done = items.filter((item) => item.checked).length;
  const topics = [
    intro && { key: 'intro', label: 'Resumo', render: () => html`<${MarkdownDoc} text=${intro} />` },
    preparation && { key: 'prep', label: 'Preparação', render: () => html`<div class="doc" dangerouslySetInnerHTML=${{ __html: renderMarkdown(preparation) }}></div>` },
    items.length > 0 && {
      key: 'checklist',
      label: 'Checklist',
      main: true,
      count: `${done}/${items.length}`,
      render: () => html`<${Checklist} items=${items} file=${file} actions=${actions} saving=${saving} decide=${decide} request=${request} />`,
    },
    ...others.map((section, index) => topicOf(`s${index}`, section, () => html`<${MarkdownDoc} text=${section.body} />`)),
  ].filter(Boolean);
  return html`<${Topics} topics=${topics} initial=${items.length > 0 ? 'checklist' : undefined} />`;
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
            ${item.details && html`<div class="doc check-steps" dangerouslySetInnerHTML=${{ __html: renderMarkdown(item.details) }}></div>`}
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
    const item = /^- \[( |x|X)\] \*\*([EM]\d+):\*\*\s*(.*)$/.exec(line);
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
