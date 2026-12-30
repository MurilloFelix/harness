import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// O modelo (com a versão) e o esforço que um subagente usou de fato, lidos da transcrição que o
// Claude Code grava em `~/.claude/projects/<projeto>/<sessão>/subagents/agent-<id>.jsonl`. O
// apelido (`opus`) não diz a versão, e o agente não sabe a dele. É um arquivo interno do Claude
// Code: se o formato mudar, ou em outra ferramenta, volta null e a linha fica sem o modelo.
export function agentRun(id, base = path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude'), 'projects')) {
  if (!/^[\w-]+$/.test(id ?? '')) return null;
  const file = findTranscript(base, `agent-${id}.jsonl`);
  if (!file) return null;
  let last = null;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.includes('"assistant"')) continue;
    try {
      const entry = JSON.parse(line);
      const model = entry.type === 'assistant' ? entry.message?.model : null;
      // `<synthetic>` é um aviso do próprio Claude Code, não uma resposta de modelo.
      if (typeof model === 'string' && /^[\w.-]+$/.test(model)) last = { model, effort: typeof entry.effort === 'string' ? entry.effort : null };
    } catch {
      // linha pela metade: a transcrição ainda está sendo escrita
    }
  }
  return last;
}

function findTranscript(base, name) {
  for (const project of folders(base)) {
    for (const session of folders(project)) {
      const file = path.join(session, 'subagents', name);
      if (fs.existsSync(file)) return file;
    }
  }
  return null;
}

function folders(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => path.join(dir, entry.name));
  } catch {
    return [];
  }
}
