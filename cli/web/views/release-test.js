import { useState } from '../vendor/preact-htm.mjs';
import { inline, renderMarkdown } from '../markdown.js';
import { html } from '../lib.js';
import { AskText } from './ask.js';

const PARTS = { teste: 'Teste do release', decisoes: 'Decisões do piloto' };

// O teste do release no card de release: cada item com a caixa, os passos (fechados, para a
// lista de dezenas de itens caber) e o "Falhou…". Para quem vai testar usando no dia a dia,
// "Aceitar pelo uso" marca o que falta de uma vez, com uma linha no card dizendo isso.
export function ReleaseTest({ items, saving, decide }) {
  const [checked, setChecked] = useState(() => Object.fromEntries(items.map((item) => [item.key, item.checked])));
  const [failing, setFailing] = useState(null);
  const open = items.filter((item) => !checked[item.key]).length;
  const failed = items.filter((item) => item.failed.length > 0).length;

  async function toggle(item, value) {
    setChecked((state) => ({ ...state, [item.key]: value }));
    const ok = await decide({ type: 'release-item', item: item.key, checked: value });
    if (!ok) setChecked((state) => ({ ...state, [item.key]: !value }));
  }

  const accept = () =>
    decide(
      { type: 'release-accept' },
      `Aceitar o release pelo uso? Os ${open - failed} item(ns) abertos ficam marcados sem teste um a um, e o card registra isso. O que tem "Falhou" continua aberto.`,
    );

  const groups = [];
  for (const item of items) {
    const label = item.part === 'teste' ? item.environment ?? PARTS.teste : PARTS.decisoes;
    let group = groups.find((candidate) => candidate.label === label && candidate.part === item.part);
    if (!group) groups.push((group = { label, part: item.part, items: [] }));
    group.items.push(item);
  }

  return html`
    <div class="checklist release-test">
      <div class="release-head">
        <p class="muted small checklist-note">
          ${open === 0 ? 'Tudo marcado: o release está pronto para o merge na estável.' : `${open} de ${items.length} item(ns) abertos${failed ? `, ${failed} com falha` : ''}. Marque o que você testou; o que falhar, aponte em "Falhou".`}
        </p>
        ${open - failed > 0 && html`<button class="btn wide" disabled=${saving} onClick=${accept}>Aceitar pelo uso (${open - failed})</button>`}
      </div>
      ${groups.map(
        (group) => html`
          <h3 class="release-group">${group.part === 'decisoes' ? PARTS.decisoes : group.label}</h3>
          ${group.items.map(
            (item) => html`
              <div class=${`check-item${checked[item.key] ? ' done' : ''}${item.failed.length ? ' failed' : ''}`} key=${item.key}>
                <label>
                  <input type="checkbox" checked=${checked[item.key]} disabled=${saving} onChange=${(event) => toggle(item, event.target.checked)} />
                  <span dangerouslySetInnerHTML=${{ __html: inline(item.text) }}></span>
                </label>
                ${item.details &&
                html`<details class="check-steps-wrap">
                  <summary class="muted small">Passos e o esperado</summary>
                  <div class="doc check-steps" dangerouslySetInnerHTML=${{ __html: renderMarkdown(item.details) }}></div>
                </details>`}
                ${item.failed.map((text) => html`<p class="small danger-text">Falhou: ${text}</p>`)}
                ${failing === item.key
                  ? html`<${AskText}
                      placeholder=${`O que aconteceu em ${item.key}?`}
                      button="Anotar a falha"
                      onCancel=${() => setFailing(null)}
                      onSubmit=${async (value) => (await decide({ type: 'release-failed', item: item.key, text: value })) && setFailing(null)}
                    />`
                  : html`<button class="text-btn danger" onClick=${() => setFailing(item.key)}>Falhou…</button>`}
              </div>
            `,
          )}
        `,
      )}
    </div>
  `;
}

// O card de release sem as duas seções do teste, que o ReleaseTest mostra como caixas.
export function withoutReleaseSections(text) {
  const lines = text.split('\n');
  const kept = [];
  let skipping = false;
  for (const line of lines) {
    if (/^## /.test(line)) skipping = /^## (Teste do release|Decisões do piloto)\s*$/.test(line);
    if (!skipping) kept.push(line);
  }
  return kept.join('\n');
}
