import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { findCard, openProject } from './board.js';
import { pilotBlocked } from './pilot.js';
import { newSinceScript, releaseNeedsScript, releaseTest, renderReleaseTest, scriptProblems, withReleaseTest } from './release.js';

export const RELEASE_TEST_USAGE = 'uso: harness release-test [<card de release> --write] [--json]';

// `harness release-test`: o que o dono testa e revisa no release do modo piloto. Sem card,
// mostra; com o card de release e `--write`, grava as seções no card (na integração, que o
// tech lead commita como qualquer mudança do quadro), guardando o que o dono já marcou.
export function releaseTestCommand(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { repo: { type: 'string', default: process.cwd() }, write: { type: 'boolean', default: false }, json: { type: 'boolean', default: false } },
  });
  if (positionals.length > 1 || (values.write && positionals.length !== 1)) throw new Error(RELEASE_TEST_USAGE);
  const project = openProject(values.repo);
  const blocked = pilotBlocked(project.params, project.layout);
  if (blocked) throw new Error(`não há teste do release aqui: ${blocked}`);
  const git = project.git;
  // O release é mergeado no GitHub: a estável local pode estar velha e repetir itens já lançados.
  git?.fetchBranch(project.params.stable);
  const changed = git?.changedFiles(git.publishedRef(project.params.stable), project.params.integration) ?? null;
  if (changed === null) throw new Error(`não consegui comparar ${project.params.stable} com ${project.params.integration}: as duas branches existem nesta máquina?`);
  const test = releaseTest(project, changed);

  if (values.json) {
    console.log(JSON.stringify(test, null, 2));
    return 0;
  }
  if (!values.write) {
    console.log(renderReleaseTest(test));
    return 0;
  }
  const card = findCard(project, Number(positionals[0]));
  if (card.tipo !== 'release') throw new Error(`#${card.id} não é um card de release (tipo: ${card.tipo})`);
  const file = path.join(project.root, card.cardFile);
  const text = fs.readFileSync(file, 'utf8');
  const limit = project.params.releaseTests;
  const problems = scriptProblems(text, test, limit);
  if (problems.length > 0) throw new Error(`nada foi gravado em #${card.id}: ${problems.join('; ')}`);
  const written = withReleaseTest(text, test, limit);
  fs.writeFileSync(file, written);
  console.log(`Teste do release gravado em #${card.id}: ${test.items.length} item(ns) manual(is) e ${test.decisions.length} decisão(ões) do piloto.\n  ${file}\nCommite na integração como chore(quadro).`);
  const added = newSinceScript(text, test);
  if (added.length > 0) console.log(`Chegaram depois do roteiro: ${added.join(', ')}. Se mudam uma experiência principal, acerte o roteiro.`);
  if (releaseNeedsScript(written)) console.log(`Falta o roteiro: escreva em *Teste do release* até ${limit} testes das principais experiências (R1, R2...; ver pilot.md) e rode de novo. Os passos de cada item: harness release-test.`);
  return 0;
}
