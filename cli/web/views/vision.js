import { useEffect, useState } from '../vendor/preact-htm.mjs';
import { act, api, html, toast } from '../lib.js';
import { MarkdownDoc } from './markdown-view.js';
import { PageHead } from './page-head.js';

const HEAD = html`<${PageHead} title="Visão" subtitle="Para quem é, o problema, o que é e o que não é. Opcional." />`;

// A visão do projeto: opcional. Mostra, cria a partir do modelo e edita, com a linha em
// Mudanças. A página não commita: o tech lead commita no próximo ciclo.
export function Vision({ project }) {
  const [vision, setVision] = useState(null);
  const [draft, setDraft] = useState(null);
  const [change, setChange] = useState('');
  const [saving, setSaving] = useState(false);

  const load = () => api(`/api/vision?p=${project}`).then(setVision).catch((reason) => toast(reason.message, true));
  useEffect(() => {
    setDraft(null);
    load();
  }, [project]);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const body = await act(project, { type: 'vision', text: draft, change, expect: vision.version });
      toast(`${body.message}. O tech lead commita no próximo ciclo.`);
      setDraft(null);
      setChange('');
      await load();
    } catch (reason) {
      toast(`Não gravei: ${reason.message}`, true);
    } finally {
      setSaving(false);
    }
  }

  if (!vision) return html`<section class="vision">${HEAD}<p class="muted">Carregando a visão…</p></section>`;

  if (draft !== null) {
    return html`
      <section class="vision">${HEAD}
        <form class="vision-edit" onSubmit=${save}>
          <textarea rows="28" spellcheck="true" value=${draft} onInput=${(event) => setDraft(event.target.value)}></textarea>
          <label>O que mudou e por quê (vai para <em>Mudanças</em>)
            <input value=${change} placeholder="o app também precisa funcionar offline" onInput=${(event) => setChange(event.target.value)} />
          </label>
          <div class="act-row">
            <button class="btn primary" type="submit" disabled=${saving}>Salvar</button>
            <button class="btn" type="button" onClick=${() => setDraft(null)}>Cancelar</button>
            <span class="act-note">Grava no arquivo, sem commit. Mudou o escopo? Depois, um /spec no chat.</span>
          </div>
        </form>
      </section>
    `;
  }

  if (!vision.exists) {
    return html`
      <section class="vision">${HEAD}
        <div class="vision-empty">
          <h2>Este projeto não tem visão</h2>
          <p>A visão é opcional. Ela serve ao projeto que nasce com o Harness: para quem é, o problema, o que é, o que <b>não</b> é e a ordem dos marcos. Num projeto que já existia, ou para uma tarefa pontual, não precisa.</p>
          <p>Para criar com a ajuda do agente, peça <code>/vision</code> no chat. Ou comece aqui a partir do modelo.</p>
          <button class="btn primary" onClick=${() => setDraft(vision.template)}>Criar a partir do modelo</button>
        </div>
      </section>
    `;
  }

  return html`
    <section class="vision">${HEAD}
      <div class="vision-bar">
        <code>${vision.path}</code>
        <button class="btn" onClick=${() => setDraft(vision.text)}>Editar</button>
      </div>
      <div class="vision-doc"><${MarkdownDoc} text=${vision.text} /></div>
    </section>
  `;
}
