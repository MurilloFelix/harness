# Branches e pull requests

<!-- Arquivo do Harness (genérico). Não edite aqui: mude no Harness e atualize com `harness update`. O que é do projeto fica no project.md. -->

Parte do [fluxo de trabalho](../workflow.md): as branches, os PRs de fatia, de correção e de release, e o merge.

Nomes padrão abaixo; o `harness.yml` do projeto pode trocá-los.

- **Integração (`dev`):** ninguém commita direto nela, **exceto o quadro** (`.harness/board/` e `.harness/vision.md`, `chore(quadro): ...`, pelo dono ou pelo tech lead). Todo PR vai para ela. O checkout principal do repositório fica nela; as fatias ficam nos worktrees.
- **Estável (`main`):** só recebe a integração por um card `release`, que o dono põe em Start quando quiser (o tech lead pode criar um em Ideias quando um épico atinge o *pronto quando* ou muitos cards se acumulam). O tech lead abre o PR listando os cards feitos desde o último release e atualiza a lista a cada ciclo enquanto ele estiver aberto:
  `gh pr create --base <estável> --head <integração> --title "release: [<id>] <título>" --body-file <arquivo>`
  O dono faz o merge **com merge commit** (squash aqui faria a estável divergir da integração).
- **Fatia:** `slice/<id>-<slug>` (ex.: `slice/31-overlay-remap`). **Correção:** `fix/<id>-<slug>`, mesmo fluxo de PR.
- O PR de fatia é aberto pelo tech lead, só depois de o `plan-verifier` dar `APROVADO`; o de correção, depois de a **Verificação** passar:
  `gh pr create --base <integração> --title "<tipo>(<escopo>): [<id>] <título>" --body-file <arquivo>`
  O id vai entre colchetes, não com `#`: no GitHub, `#31` vira link para o issue ou PR 31, que não é o card.
- A descrição do PR tem: link para o card, o `plan.md` e a última verificação, o resumo do que mudou e as *Inferências na implementação* do relatório do implementador. A **checklist manual** fica só na verificação, onde o dono marca.
- **Merge de fatia e correção pelo dono**, por **squash** (no **modo piloto**, pelo agente, só com o `harness merge <card>`, que confere a verificação, o CI e o conflito antes; a estável continua só do dono): o título do PR vira o commit na integração, então segue [Conventional Commits](https://www.conventionalcommits.org/) (`feat(input): [31] force paste`).
- Nenhum agente faz merge de PR (fora o `harness merge` do piloto), rebase ou push forçado. A única exceção é o tech lead trazer a integração para a branch de um card por merge (passo 3.3 do [ciclo](cycle.md#cada-volta)). No Claude Code, o hook do Harness (`harness guard`, gravado no `.claude/settings.json` pelo install) recusa esses comandos antes de rodarem.
- Depois do merge a branch e o worktree são apagados, e o próximo card nasce da integração **atualizada**. Nunca comece um card a partir da branch de outro ainda não mergeado: com squash, o conflito é garantido. É por isso que card com dependência aberta fica **Bloqueado**, em vez de começar.
