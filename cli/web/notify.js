// Os avisos de "chegou para você": compara o que espera o dono agora, em todos os projetos,
// com o que esperava na última leitura. Card que sai e volta (testar de novo depois de uma
// correção) avisa de novo.

export function ownerItems(overview) {
  const items = new Map();
  for (const project of overview ?? []) {
    for (const item of project.owner ?? []) items.set(`${project.path}#${item.id}:${item.reason}`, { project, item });
  }
  return items;
}

// O que chegou desde a leitura anterior. Na primeira leitura (`previous` nulo), nada: o que já
// estava lá não é novidade.
export function arrivals(previous, overview) {
  const current = ownerItems(overview);
  if (previous === null) return { keys: new Set(current.keys()), arrived: [] };
  return {
    keys: new Set(current.keys()),
    arrived: [...current.entries()].filter(([key]) => !previous.has(key)).map(([, value]) => value),
  };
}

const PREF = 'harness.notify';

export function notificationsWanted() {
  try {
    return localStorage.getItem(PREF) === 'on';
  } catch {
    return false;
  }
}

export function setNotificationsWanted(on) {
  try {
    localStorage.setItem(PREF, on ? 'on' : 'off');
  } catch {
    // sem armazenamento: vale só até recarregar
  }
}

// O estado do aviso para o botão da barra do topo.
export function notificationState(wanted) {
  if (typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return wanted && Notification.permission === 'granted' ? 'on' : 'off';
}
