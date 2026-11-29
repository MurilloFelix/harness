import { html, REASONS } from '../lib.js';
import { useEffect } from '../vendor/preact-htm.mjs';
import { SHORTCUTS } from '../shortcuts.js';
import { PageHead } from './page-head.js';

const COUNT_LABELS = [
  ['agente', 'com o agente'],
  ['bloqueado', 'bloqueado(s)'],
  ['start', 'no Start'],
  ['backlog', 'no Backlog'],
  ['ideias', 'ideia(s)'],
  ['feito', 'feito(s)'],
];

// Todos os projetos registrados numa tela: o que espera você em cada um, primeiro os que têm
// algo esperando. Um clique abre o card no projeto dele.
export function Overview({ overview, project, onProject, onOpenCardIn }) {
  if (overview === null) return html`<section class="overview"><${Head} /><p class="muted">Lendo os projetos…</p></section>`;
  const waiting = overview.reduce((sum, entry) => sum + (entry.owner?.length ?? 0), 0);
  const ordered = [...overview].sort((a, b) => (b.owner?.length ?? 0) - (a.owner?.length ?? 0) || a.name.localeCompare(b.name));
  return html`
    <section class="overview">
      <${Head}>
        <div class="strip">
          <span class=${waiting ? 'strip-owner' : ''}>${waiting} com você</span>
          <span>${overview.length} projeto(s)</span>
        </div>
      </${Head}>
      <div class="overview-grid">
        ${ordered.map(
          (entry) => html`
            <article class=${`project-box${entry.index === project ? ' current' : ''}${entry.owner?.length ? ' has-owner' : ''}`} key=${entry.path}>
              <header>
                <div>
                  <h2>${entry.name}${entry.index === project && html` <span class="muted small">(aberto)</span>`}</h2>
                  <code class="project-path" title=${entry.path}>${entry.path}</code>
                </div>
                <button class="btn" onClick=${() => onProject(entry.index)}>Abrir</button>
              </header>
              ${entry.error
                ? html`<p class="bad-text small">Não consegui ler: ${entry.error}</p>`
                : html`
                    ${entry.owner.length === 0
                      ? html`<p class="muted small">Nada esperando você.</p>`
                      : html`
                          <ul class="owner-list">
                            ${entry.owner.map(
                              (item) => html`
                                <li key=${item.id}>
                                  <button onClick=${() => onOpenCardIn(entry.index, item.id)}>
                                    <span class="owner-reason">${REASONS[item.reason] ?? 'com você'}</span>
                                    <span class="id">#${item.id}</span>
                                    <span class="title">${item.titulo}</span>
                                  </button>
                                </li>
                              `,
                            )}
                          </ul>
                        `}
                    <p class="project-counts">
                      ${COUNT_LABELS.filter(([key]) => entry.counts[key] > 0).map(([key, label]) => html`<span key=${key}>${entry.counts[key]} ${label}</span>`)}
                      ${entry.warnings > 0 && html`<span class="warn-text">${entry.warnings} aviso(s)</span>`}
                    </p>
                  `}
            </article>
          `,
        )}
      </div>
    </section>
  `;
}

function Head({ children }) {
  return html`<${PageHead} title="Todos os projetos" subtitle="O que espera você em cada projeto com o Harness. Um projeto entra aqui quando o Harness é instalado nele.">${children}</${PageHead}>`;
}

// A ajuda dos atalhos, aberta com `?`.
export function ShortcutsHelp({ onClose }) {
  // Na captura da janela, antes dos outros: com um card aberto por baixo, o Esc fecha só a ajuda.
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  const groups = [...new Set(SHORTCUTS.map((shortcut) => shortcut.group))];
  return html`
    <div class="modal-back" onClick=${onClose}>
      <div class="help" role="dialog" aria-modal="true" aria-label="Atalhos de teclado" onClick=${(event) => event.stopPropagation()}>
        <header class="help-head">
          <h2>Atalhos de teclado</h2>
          <button class="icon" aria-label="Fechar" onClick=${onClose}>✕</button>
        </header>
        ${groups.map(
          (group) => html`
            <section key=${group}>
              <h3>${group}</h3>
              <dl>
                ${SHORTCUTS.filter((shortcut) => shortcut.group === group).map(
                  (shortcut) => html`
                    <div key=${shortcut.label}>
                      <dt>${shortcut.keys.map((key, index) => html`${index > 0 && html`<span class="then">depois</span>`}<kbd>${key}</kbd>`)}</dt>
                      <dd>${shortcut.label}</dd>
                    </div>
                  `,
                )}
              </dl>
            </section>
          `,
        )}
        <p class="muted small">Os atalhos não valem enquanto você escreve num campo.</p>
      </div>
    </div>
  `;
}
