import { useState } from '../vendor/preact-htm.mjs';
import { inline, renderMarkdown } from '../markdown.js';
import { html, toast } from '../lib.js';
import { MarkdownDoc } from './markdown-view.js';

// A aba Pendências com perguntas abertas para o dono: o documento como ele é, e cada pergunta,
// no lugar dela, vira um cartão com as opções para escolher e o campo da resposta. Assim a
// resposta fica ao lado do texto inteiro da pergunta, e não espremida na coluna da direita.
export function PendenciasView({ text, questions, saving, decide }) {
  const lines = text.split(/\r?\n/);
  const parts = [];
  let cursor = 0;
  for (const question of [...questions].sort((a, b) => a.line - b.line)) {
    const before = lines.slice(cursor, question.line - 1).join('\n');
    if (before.trim()) parts.push(html`<${MarkdownDoc} text=${before} fields=${cursor === 0} />`);
    parts.push(html`<${QuestionCard} key=${question.line} question=${question} saving=${saving} decide=${decide} />`);
    cursor = question.last;
  }
  const rest = lines.slice(cursor).join('\n');
  if (rest.trim()) parts.push(html`<${MarkdownDoc} text=${rest} fields=${cursor === 0} />`);
  return html`<div class="pendencias">${parts}</div>`;
}

function QuestionCard({ question, saving, decide }) {
  const { before, options, after } = splitOptions(question.text);
  const [choice, setChoice] = useState(null);
  const [note, setNote] = useState('');

  async function submit(event) {
    event.preventDefault();
    const typed = note.trim();
    if (!choice && !typed) return toast(options.length > 0 ? 'Escolha uma opção ou escreva a resposta.' : 'Escreva a resposta antes de enviar.', true);
    const answer = choice ? (typed ? `${choice}: ${typed}` : choice) : typed;
    if (await decide({ type: 'answer', index: question.index, answer }, 'pendencias.md')) {
      setChoice(null);
      setNote('');
    }
  }

  return html`
    <form class="qcard" id=${`pergunta-${question.index}`} onSubmit=${submit}>
      <div class="qcard-head">Para você decidir</div>
      <div class="doc" dangerouslySetInnerHTML=${{ __html: renderMarkdown(before) }}></div>
      ${options.length > 0 &&
      html`<div class="qoptions" role="radiogroup" aria-label="Opções">
        ${options.map(
          (option) => html`
            <button
              type="button"
              role="radio"
              aria-checked=${choice === option.letter}
              class=${`qoption${choice === option.letter ? ' chosen' : ''}${option.recommended ? ' recommended' : ''}`}
              onClick=${() => setChoice((current) => (current === option.letter ? null : option.letter))}
            >
              <span class="qletter">${option.letter}</span>
              <span class="qoption-text" dangerouslySetInnerHTML=${{ __html: inline(option.text) }}></span>
            </button>
          `,
        )}
      </div>`}
      ${after.trim() && html`<div class="doc" dangerouslySetInnerHTML=${{ __html: renderMarkdown(after) }}></div>`}
      <textarea
        rows="2"
        placeholder=${options.length > 0 ? (choice ? `Algo a acrescentar à opção ${choice}? (opcional)` : 'Escolha uma opção acima, ou escreva a sua resposta') : 'Sua resposta'}
        value=${note}
        onInput=${(event) => setNote(event.target.value)}
      ></textarea>
      <div class="pair">
        <button class="btn primary" type="submit" disabled=${saving}>${choice ? `Responder ${choice}` : 'Responder'}</button>
      </div>
    </form>
  `;
}

// As opções de uma pergunta são os itens que começam com uma letra: `- **(a) ...**`, `- (b) ...`,
// `- **A.** ...`. O que vem antes delas é a pergunta; o que vem depois, um adendo. Sem opções,
// tudo é a pergunta e a resposta é livre.
const OPTION = /^- (?:\*\*)?\(?([a-zA-Z])[).](?:\*\*)?\s*/;

export function splitOptions(text) {
  // As linhas de baixo do item vêm recuadas em dois espaços: sem o recuo, viram Markdown comum.
  const lines = text.split('\n').map((line) => line.replace(/^ {2}/, ''));
  const options = [];
  const before = [];
  const after = [];
  let current = null;
  for (const line of lines) {
    const match = OPTION.exec(line);
    if (match) {
      current = { letter: match[1].toLowerCase(), lines: [withoutLetter(line.replace(/^- /, ''))] };
      options.push(current);
    } else if (current && /^\s+\S/.test(line)) {
      current.lines.push(line.trim());
    } else {
      current = null;
      (options.length > 0 ? after : before).push(line);
    }
  }
  return {
    before: before.join('\n'),
    after: after.join('\n'),
    options: options.map(({ letter, lines: optionLines }) => {
      const body = optionLines.join(' ');
      return { letter, text: body, recommended: /recomendad/i.test(body) };
    }),
  };
}

// Tira a letra do começo da opção, que já aparece no marcador: `**(a) Texto**` fica `**Texto**`,
// `**A.** texto` fica `texto`, `(b) texto` fica `texto`.
function withoutLetter(text) {
  return text.replace(/^(\*\*)?\(?[a-zA-Z][).]\s*(\*\*)?\s*/, (_, open, close) => (open && !close ? open : ''));
}
