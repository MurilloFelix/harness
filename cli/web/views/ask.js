import { useState } from '../vendor/preact-htm.mjs';
import { html, toast } from '../lib.js';

// Um campo de texto que aparece no lugar do botão, para o "falhou", o "corrigir", o "recusar"
// e o "pedir mudança". O valor é lido do campo na hora de enviar.
export function AskText({ placeholder, button, onSubmit, onCancel }) {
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
