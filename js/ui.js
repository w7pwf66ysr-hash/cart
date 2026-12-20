// Componentes de interface: ícones, folhas (modais), avisos, gráficos
export const ICONES = {
  inicio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
  carteira: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="14" rx="2"/><path d="M16 13h2M3 10h18M7 6V4h10v2"/></svg>',
  proventos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M15 9.5c0-1.4-1.3-2.5-3-2.5s-3 1-3 2.3c0 3.2 6 1.8 6 5 0 1.4-1.3 2.7-3 2.7s-3-1.1-3-2.5M12 5.5V7M12 17v1.5"/></svg>',
  valuation: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16M7 16v-5M12 16V6M17 16v-8"/></svg>',
  alocacao: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12A9 9 0 1 1 12 3v9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/></svg>',
  mais: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>',
  mais_add: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  atualizar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/></svg>',
  nuvem: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.1 9.6 4.2 4.2 0 0 0 7 18z"/></svg>',
  fechar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  olho: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  imposto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>',
  historico: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></svg>',
  exportar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5M4 21h16"/></svg>',
  config: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  importar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3M7 8l5-5 5 5M4 14v6h16v-6"/></svg>',
  base: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/></svg>',
};

let folhaAtual = null;

/** Abre uma folha inferior. `montar(corpo, fechar)` é chamado após inserir o HTML. */
export function abrirFolha(titulo, html, montar) {
  fecharFolha(true);
  const fundo = document.createElement('div');
  fundo.className = 'fundo';
  const folha = document.createElement('div');
  folha.className = 'folha';
  folha.setAttribute('role', 'dialog');
  folha.innerHTML = `<div class="puxador"></div><div class="cab"><h2>${titulo}</h2><button class="icone-btn" data-fechar aria-label="Fechar">${ICONES.fechar}</button></div><div class="corpo">${html}</div>`;
  document.body.append(fundo, folha);
  requestAnimationFrame(() => { fundo.classList.add('vis'); folha.classList.add('vis'); });
  const fechar = () => fecharFolha();
  fundo.addEventListener('click', fechar);
  folha.querySelector('[data-fechar]').addEventListener('click', fechar);
  folhaAtual = { fundo, folha };
  const corpo = folha.querySelector('.corpo');
  montar?.(corpo, fechar);
  return { corpo, fechar };
}

export function fecharFolha(imediato = false) {
  if (!folhaAtual) return;
  const { fundo, folha } = folhaAtual;
  folhaAtual = null;
  if (imediato) { fundo.remove(); folha.remove(); return; }
  fundo.classList.remove('vis');
  folha.classList.remove('vis');
  setTimeout(() => { fundo.remove(); folha.remove(); }, 260);
}

export const folhaAberta = () => !!folhaAtual;

let toastTimer = null;
export function toast(msg, ms = 2600) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  requestAnimationFrame(() => el.classList.add('vis'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('vis'), ms);
}

export function confirmar(titulo, texto, rotuloOk = 'Confirmar', perigo = false) {
  return new Promise((ok) => {
    let respondeu = false;
    abrirFolha(titulo, `<p class="muted" style="margin-top:0">${texto}</p><div class="botoes"><button class="btn sec" data-r="0">Cancelar</button><button class="btn ${perigo ? 'perigo' : ''}" data-r="1">${rotuloOk}</button></div>`, (corpo, fechar) => {
      corpo.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => { respondeu = true; fechar(); ok(b.dataset.r === '1'); }));
    });
    const obs = setInterval(() => { if (!folhaAtual && !respondeu) { clearInterval(obs); ok(false); } else if (respondeu) clearInterval(obs); }, 300);
  });
}

// ---------------------------------------------------------------- Gráficos
const graficos = new Map();
export function destruirGraficos() {
  graficos.forEach((g) => g.destroy());
  graficos.clear();
}

export const CORES = ['#2f80ed', '#22c55e', '#f5b942', '#a78bfa', '#14b8a6', '#f472b6', '#fb923c', '#60a5fa', '#84cc16', '#e879f9'];

export function grafico(id, config) {
  const el = document.getElementById(id);
  if (!el || !window.Chart) return null;
  graficos.get(id)?.destroy();
  Chart.defaults.color = '#9fb0d3';
  Chart.defaults.borderColor = 'rgba(36,52,90,.7)';
  Chart.defaults.font.family = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const g = new Chart(el, {
    ...config,
    options: {
      responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
      ...config.options,
      plugins: { legend: { labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true } }, ...(config.options?.plugins || {}) },
    },
  });
  graficos.set(id, g);
  return g;
}
