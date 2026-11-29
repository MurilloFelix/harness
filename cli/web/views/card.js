import { useEffect, useRef, useState } from '../vendor/preact-htm.mjs';
import { renderMarkdown } from '../markdown.js';
import { act, api, COLUMN_LABELS, fileLabel, html, REASONS, toast } from '../lib.js';
import { useEscape } from './epics.js';
import { MarkdownDoc } from './markdown-view.js';

const MOVES = { ideias: 'Ideias', backlog: 'Backlog', start: 'Liberar (Start)', descartado: 'Descartar' };

// O card aberto: o card, os arquivos da fatia em abas e as decisões do dono. Gravar não
// recarrega a página: a mudança aparece na hora, e o resto se atualiza por baixo.
export function CardPanel({ project, id, file, version, entry, onFile, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [text, setText] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const docRef = useRef(null);
  useEscape(onClose);

  const current = file && data?.slice.files.includes(file) ? file : 'card';

  useEffect(() => {
    api(`/api/card?p=${project}&id=${id}`).then(setData).catch((reason) => setError(reason.message));
  }, [project, id, version]);

  useEffect(() => {
    if (!data) return;
    if (current === 'card') return setText(data.body);
    api(`/api/file?p=${project}&id=${id}&name=${encodeURIComponent(current)}`)
      .then((body) => setText(body.text))
      .catch((reason) => setError(reason.message));
  }, [data, current]);

  // Na verificação que espera o teste, as caixas dos itens M ficam clicáveis.
  const checklist = data?.actions.checklist;
  useEffect(() => {
    const doc = docRef.current;
    if (!doc || !checklist || checklist.file !== current) return;
    for (const input of doc.querySelectorAll('label.task input')) {
      const item = /^(M\d+):/.exec(input.parentElement.textContent.trim())?.[1];
      if (!item) continue;
      input.disabled = saving;
      input.dataset.item = item;
    }
  }, [text, checklist, current, saving]);

  async function decide(action, target, confirmation) {
    if (confirmation && !confirm(confirmation)) return false;
    setSaving(true);
    try {
      const body = await act(project, { id, expect: data.versions[target], ...action });
      toast(`${body.message}. O tech lead commita no próximo ciclo.`);
      setData(await api(`/api/card?p=${project}&id=${id}`));
      onChanged();
      return true;
    } catch (reason) {
      toast(`Não gravei: ${reason.message}`, true);
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function onCheck(event) {
    const input = event.target;
    if (!input.dataset?.item) return;
    const ok = await decide({ type: 'checklist', item: input.dataset.item, checked: input.checked }, checklist.file);
    if (!ok) input.checked = !input.checked;
  }

  const shown = entry ?? data?.card;
  const where = shown ? (shown.column === 'dono' ? `Com você: ${REASONS[shown.reason]}` : COLUMN_LABELS[shown.column] ?? shown.column) : '';

  return html`
    <div class="scrim" onClick=${onClose}></div>
    <aside class="drawer" role="dialog" aria-modal="true">
      <div class="drawer-head">
        <div>
          <div class="kicker">#${id} · ${where}${shown?.detail ? ` · ${shown.detail}` : ''}</div>
          <h2>${shown?.titulo ?? `#${id}`}</h2>
          ${data?.slice.branch && html`<div class="branch">${data.slice.branch}</div>`}
        </div>
        <button class="icon" aria-label="Fechar" onClick=${onClose}>✕</button>
      </div>
      ${data && html`<${Actions} actions=${data.actions} id=${id} saving=${saving} decide=${decide} onFile=${onFile} />`}
      ${data &&
      html`<nav class="files">
        ${[['card', 'Card'], ...data.slice.files.map((name) => [name, fileLabel(name)])].map(
          ([key, label]) => html`<button aria-pressed=${key === current} onClick=${() => onFile(key === 'card' ? null : key)}>${label}</button>`,
        )}
      </nav>`}
      <div class="drawer-body">
        ${error && html`<p class="error">${error}</p>`}
        ${text !== null && html`<${MarkdownDoc} text=${text} docRef=${docRef} onChange=${onCheck} />`}
      </div>
    </aside>
  `;
}

function Actions({ actions, id, saving, decide, onFile }) {
  const [answers, setAnswers] = useState({});
  const parts = [];
  if (actions.move?.length) {
    parts.push(html`
      <div class="act-row">
        <span class="act-label">Mover para</span>
        ${actions.move.map(
          (column) => html`
            <button
              class=${`btn${column === 'start' ? ' primary' : ''}${column === 'descartado' ? ' danger' : ''}`}
              disabled=${saving}
              onClick=${() =>
                decide(
                  { type: 'move', column },
                  'card',
                  column === 'descartado' ? `Descartar o #${id}? Ele sai do quadro e fica como histórico.` : `Mover o #${id} para ${MOVES[column]}?`,
                )}
            >${MOVES[column]}</button>
          `,
        )}
      </div>
    `);
  }
  if (actions.approvePlan) {
    parts.push(html`
      <div class="act-row">
        <button class="btn primary" disabled=${saving} onClick=${() => decide({ type: 'approve-plan' }, 'plan.md', `Aprovar o plano do #${id}?\n\nOs critérios ficam congelados: daqui em diante, mudança só por emenda.`)}>Aprovar o plano</button>
        <span class="act-note">Leia antes as <em>Decisões para o dono</em> e as <em>Inferências</em>, na aba Plano. Aprovado, o plano congela: mudança só por emenda.</span>
      </div>
    `);
  }
  for (const amendment of actions.amendments) {
    parts.push(html`
      <div class="act-row">
        <button class="btn primary" disabled=${saving} onClick=${() => decide({ type: 'approve-amendment', amendment }, 'plan.md', `Aprovar a emenda ${amendment} do #${id}?`)}>Aprovar a emenda ${amendment}</button>
        <span class="act-note">Ela está no fim da aba Plano. Para recusar, diga no chat o que não serve.</span>
      </div>
    `);
  }
  for (const question of actions.questions) {
    parts.push(html`
      <form
        class="question"
        onSubmit=${async (event) => {
          event.preventDefault();
          const answer = answers[question.index] ?? '';
          if (!answer.trim()) return toast('Escreva a resposta antes de enviar.', true);
          if (await decide({ type: 'answer', index: question.index, answer }, 'pendencias.md')) setAnswers({});
        }}
      >
        <div class="q-text" dangerouslySetInnerHTML=${{ __html: renderMarkdown(question.text) }}></div>
        <textarea rows="2" placeholder="Sua resposta (a letra da opção já basta)" value=${answers[question.index] ?? ''} onInput=${(event) => setAnswers({ ...answers, [question.index]: event.target.value })}></textarea>
        <button class="btn primary" type="submit" disabled=${saving}>Responder</button>
      </form>
    `);
  }
  if (actions.checklist) {
    parts.push(html`
      <div class="act-row">
        <button class="btn" onClick=${() => onFile(actions.checklist.file)}>Abrir a checklist</button>
        <span class="act-note">Marque cada item M depois de testar. O que falhar, conte no chat.</span>
      </div>
    `);
  }
  if (parts.length === 0) return null;
  return html`<section class="actions">${parts}</section>`;
}
