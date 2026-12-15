// O ticket de um card ou épico no board do time (Jira, Kanbanize...), que o quadro mostra ao lado
// do id do Harness. Opcional: projeto sem board do time não tem o campo nem as chaves.

// O id no board do time (`ticket: APP-123` ou `ticket: 858840`); vazio é nenhum.
export function ticketId(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text === '' ? null : text;
}

// O nome do board do time e o link do ticket, pelo `ticket_label` e o `ticket_url` do
// harness.yml. Sem ticket, nada; sem `ticket_url`, o id aparece sem link.
export function ticketLink(ticket, params) {
  if (!ticket) return {};
  return {
    ticketLabel: params.ticketLabel ?? 'Ticket',
    ticketUrl: params.ticketUrl ? params.ticketUrl.replaceAll('{ticket}', encodeURIComponent(ticket)) : null,
  };
}
