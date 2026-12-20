// Inicialização, navegação, atualização de cotações e sincronização
import * as store from './store.js';
import * as drive from './drive.js';
import * as api from './api.js';
import { resumo, snapshotHoje, posicoes } from './calc.js';
import { hojeISO, fmtDataHora, addDias, fmtBRL, parseNum, esc, uid, isoOf } from './util.js';
import { ICONES, destruirGraficos, toast, abrirFolha, folhaAberta } from './ui.js';
import { telaInicio, telaProventos, telaAlocacao, telaMais, telaIR, telaHistorico, telaLancamentos } from './screens.js';
import { telaCarteira } from './carteira.js';
import { initDetalhes, telaTicker, folhaAnoAno, folhaRanking } from './detalhes.js';
import * as formsMod from './forms.js';
import { initForms, menuNovo, detalheAtivo, detalheRF, formProvento, detalheIRMes, formOperacao, formBase } from './forms.js';
import { initConfig, telaConfig } from './config.js';
import { exportarCarteira, exportarIRAnual } from './export.js';
import { initImportar, telaImportar, mesclarBase } from './importar.js';
import { initValuation, telaValuation, abrirValuation, formValuation, formPreco } from './valuation.js';

const ui = { rota: 'inicio', filtroCarteira: 'todos', abaProventos: 'lista', aporte: 0, buscaBase: '', buscaLanc: '', filtroLanc: 'todos', ticker: null, voltarTicker: null, anosProv: null, provIni: null, provFim: null, simValor: 1000, simAnos: 5 };
const valorDe = (x) => (typeof x === 'function' ? x() : x);
const ROTAS = {
  inicio: { titulo: 'Carteira de investimentos', tela: telaInicio },
  carteira: { titulo: 'Carteira', tela: telaCarteira },
  valuation: { titulo: 'Valuation', tela: telaValuation },
  proventos: { titulo: 'Proventos', tela: telaProventos },
  alocacao: { titulo: 'Alocação (KRAKEN)', tela: telaAlocacao },
  mais: { titulo: 'Mais', tela: telaMais },
  ir: { titulo: 'Imposto de renda', tela: telaIR, voltar: 'mais' },
  historico: { titulo: 'Histórico de alterações', tela: telaHistorico, voltar: 'mais' },
  config: { titulo: 'Configurações', tela: telaConfig, voltar: 'mais' },
  importar: { titulo: 'Importar dados', tela: telaImportar, voltar: 'mais' },
  lancamentos: { titulo: 'Lançamentos', tela: telaLancamentos, voltar: 'mais' },
  ticker: { titulo: () => ui.ticker || 'Ativo', tela: telaTicker, voltar: () => ui.voltarTicker || 'carteira' },
};
const ABAS = [['inicio', 'Início'], ['carteira', 'Carteira'], ['valuation', 'Valuation'], ['proventos', 'Proventos'], ['alocacao', 'Alocação'], ['mais', 'Mais']];

let atualizando = false;
let sincronizando = false;
let ultimoErroCotacao = null;
let erroIndices = false;
let syncErro = null;

// ---------------------------------------------------------------- Render
const calcularResumo = () => resumo(store.get(), hojeISO());

function avisos(state) {
  const a = [];
  const c = state.config;
  if (!c.googleClientId) a.push({ tipo: 'info', titulo: 'Configure o Google Drive', texto: 'Para guardar seus dados com segurança, informe o Client ID do Google.', acao: 'irConfig', rotuloAcao: 'Abrir Configurações' });
  else if (!drive.tokenValido()) a.push({ tipo: 'alerta', titulo: 'Google Drive desconectado', texto: 'Seus lançamentos ficam salvos no iPhone e serão enviados ao reconectar.', acao: 'conectar', rotuloAcao: 'Conectar agora' });
  if (!c.brapiToken) a.push({ tipo: 'info', titulo: 'Cotações desativadas', texto: 'Informe o token da brapi para buscar as cotações.', acao: 'irConfig', rotuloAcao: 'Configurar' });
  if (ultimoErroCotacao) a.push({ tipo: 'erro-box', titulo: 'Falha ao atualizar cotações', texto: esc(ultimoErroCotacao) });
  if (erroIndices && state.rendaFixa.length) a.push({ tipo: 'alerta', titulo: 'Índices do Banco Central indisponíveis', texto: 'A renda fixa está usando CDI/IPCA de reserva (Configurações → Índices).' });
  if (syncErro) a.push({ tipo: 'erro-box', titulo: 'Erro de sincronização', texto: esc(syncErro) });
  return a;
}

function statusSync() {
  const s = store.get();
  if (!s.config.googleClientId || !drive.tokenValido()) return { cls: 'sync-off', txt: 'Drive desconectado' };
  if (syncErro) return { cls: 'sync-off', txt: 'Erro ao sincronizar' };
  if (sincronizando) return { cls: 'sync-pend', txt: 'Sincronizando…' };
  if (s.rev !== drive.syncMeta().revSincronizada) return { cls: 'sync-pend', txt: 'Alterações pendentes' };
  return { cls: 'sync-ok', txt: 'Sincronizado' };
}

function renderTopo() {
  const r = ROTAS[ui.rota];
  const s = store.get();
  const sy = statusSync();
  const sub = `${navigator.onLine ? '' : 'Offline · '}Cotações: ${fmtDataHora(s.ultimaAtualizacao)} · ${sy.txt}`;
  document.getElementById('topo').innerHTML = `
    ${r.voltar ? `<button class="icone-btn" data-action="nav" data-rota="${valorDe(r.voltar)}" aria-label="Voltar">‹</button>` : ''}
    <div class="titulo"><h1>${esc(valorDe(r.titulo))}</h1><div class="sub">${sub}</div></div>
    <button class="icone-btn ${sy.cls}" data-action="sync" aria-label="Sincronizar">${ICONES.nuvem}</button>
    <button class="icone-btn ${atualizando ? 'girando' : ''}" data-action="atualizar" aria-label="Atualizar cotações">${ICONES.atualizar}</button>`;
}

function renderAbas() {
  const atual = valorDe(ROTAS[ui.rota].voltar) || ui.rota;
  document.getElementById('abas').innerHTML = ABAS.map(([k, v]) => `<button class="${k === atual ? 'ativo' : ''}" data-action="nav" data-rota="${k}">${ICONES[k]}<span>${v}</span></button>`).join('');
  document.getElementById('fab').style.display = ['config', 'historico', 'ir', 'importar', 'ticker'].includes(ui.rota) ? 'none' : '';
}

export function render() {
  const state = store.get();
  const hoje = hojeISO();
  const res = calcularResumo();
  const main = document.getElementById('conteudo');
  const scroll = window.scrollY;
  destruirGraficos();
  const { html, montar } = ROTAS[ui.rota].tela({ state, res, hoje, ui, avisos: avisos(state), abrirTicker });
  main.innerHTML = html;
  renderTopo();
  renderAbas();
  montar?.(main);
  window.scrollTo(0, scroll);
}

function abrirTicker(t) {
  if (ui.rota !== 'ticker') ui.voltarTicker = ui.rota;
  ui.ticker = t;
  navegar('ticker');
}

function navegar(rota) {
  ui.rota = rota;
  render();
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- Cotações e índices
function tickersParaAtualizar(s) {
  const pos = posicoes(s);
  const t = new Set(Object.values(pos).filter((p) => p.qtd > 0).map((p) => p.ticker));
  Object.values(s.ativos).forEach((a) => { if (a.meta > 0) t.add(a.ticker); });
  return [...t];
}

function gravarSnapshot(ibov) {
  const s = store.get();
  if (!s.operacoes.length && !s.rendaFixa.length) return;
  const hoje = hojeISO();
  const snap = { ...snapshotHoje(calcularResumo()), ibov: ibov ?? s.snapshots[hoje]?.ibov ?? s.cotacoes['^BVSP']?.preco ?? null };
  store.mutate((x) => { x.snapshots[hoje] = snap; }, null, { silencioso: true });
}

// ---- Cota da brapi (plano gratuito: 1.000 requisições/mês, 1 por vez)
function usoAtual(s) {
  const hoje = hojeISO();
  const u = s.usoBrapi || {};
  return { mes: hoje.slice(0, 7), dia: hoje, req: u.mes === hoje.slice(0, 7) ? u.req || 0 : 0, reqDia: u.dia === hoje ? u.reqDia || 0 : 0 };
}
export function resumoUsoBrapi() {
  const s = store.get();
  const u = usoAtual(s);
  return { ...u, limite: s.config.brapiLimiteMensal || 1000 };
}
function registrarUso(n) {
  if (!n) return;
  store.mutate((x) => {
    const u = usoAtual(x);
    x.usoBrapi = { mes: u.mes, req: u.req + n, dia: u.dia, reqDia: u.reqDia + n };
  }, null, { silencioso: true });
}
const pregaoAberto = (d = new Date()) => {
  const w = d.getDay();
  const m = d.getHours() * 60 + d.getMinutes();
  return w !== 0 && w !== 6 && m >= 600 && m <= 1110; // 10:00–18:30
};
function ultimoFechamento() {
  const d = new Date();
  d.setSeconds(0, 0);
  const fech = new Date(d); fech.setHours(18, 30, 0, 0);
  if (d < fech) fech.setDate(fech.getDate() - 1);
  while (fech.getDay() === 0 || fech.getDay() === 6) fech.setDate(fech.getDate() - 1);
  return fech.getTime();
}
function precisaIbov(s) {
  const ts = s.cotacoes['^BVSP']?.ts;
  return !ts || hojeISO() !== isoOf(new Date(ts)) || pregaoAberto();
}
/** Decide se a atualização automática pode gastar requisições agora */
function podeAutoAtualizar(s, n) {
  if (!s.config.brapiToken || !n) return false;
  const u = usoAtual(s);
  const limite = s.config.brapiLimiteMensal || 1000;
  const restante = limite - u.req;
  if (restante < n) return false;
  if (!s.config.atualizarForaPregao && !pregaoAberto() && (s.ultimaAtualizacao || 0) >= ultimoFechamento()) return false;
  const hoje = new Date();
  const diasRest = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate() - hoje.getDate() + 1;
  const cotaDia = (limite - (u.req - u.reqDia)) / diasRest;
  if (u.reqDia > 0 && u.reqDia + n > cotaDia) return false;
  return true;
}

export async function atualizar(manual = false) {
  if (atualizando) return;
  if (!navigator.onLine) { if (manual) toast('Sem internet'); return; }
  atualizando = true;
  renderTopo();
  const s = store.get();
  const tickers = tickersParaAtualizar(s);
  let ok = {};
  ultimoErroCotacao = null;
  try {
    if (tickers.length) {
      if (!s.config.brapiToken) ultimoErroCotacao = 'Token da brapi não configurado.';
      else {
        const lista = precisaIbov(s) ? [...tickers, '^BVSP'] : tickers;
        const u = resumoUsoBrapi();
        if (manual && u.limite - u.req < lista.length) toast(`Atenção: restam ~${Math.max(0, u.limite - u.req)} requisições da brapi neste mês`, 4000);
        const r = await api.cotacoes(lista, s.config.brapiToken);
        registrarUso(r.requisicoes);
        ok = r.ok;
        const erros = Object.entries(r.erros).filter(([t]) => t !== '^BVSP');
        if (r.interrompido) ultimoErroCotacao = r.interrompido;
        else if (erros.length) ultimoErroCotacao = erros.map(([t, m]) => `${t}: ${m}`).join(' · ');
      }
    }
    await atualizarIndices(false);
    store.mutate((x) => {
      x.cotacoes = { ...x.cotacoes, ...ok };
      for (const [t, q] of Object.entries(ok)) if (x.ativos[t] && !x.ativos[t].nome && q.nome) x.ativos[t].nome = q.nome;
      x.ultimaAtualizacao = Date.now();
    }, null, { silencioso: true });
    gravarSnapshot(ok['^BVSP']?.preco);
    if (manual) toast(ultimoErroCotacao ? 'Atualizado com avisos' : 'Cotações atualizadas');
  } catch (e) {
    console.error(e);
    ultimoErroCotacao = e.message;
  } finally {
    atualizando = false;
    render();
  }
}

export async function buscarCotacao(t) {
  const s = store.get();
  if (!s.config.brapiToken || !navigator.onLine) return;
  try {
    const c = { n: 0 };
    const q = await api.cotacao(t, s.config.brapiToken, c).finally(() => registrarUso(c.n));
    store.mutate((x) => {
      x.cotacoes[t] = q;
      if (x.ativos[t] && !x.ativos[t].nome) x.ativos[t].nome = q.nome;
    }, null, { silencioso: true });
  } catch (e) {
    toast(e.message);
  }
}

const indicesTentados = new Set();
/** Garante CDI desde uma data (usado pelo simulador). Retorna true se baixou algo novo. */
export async function garantirIndices(desde) {
  const s = store.get();
  const primeiro = Object.keys(s.indices.cdi).sort()[0];
  if ((primeiro && primeiro <= addDias(desde, 7)) || indicesTentados.has(desde) || !navigator.onLine) return false;
  indicesTentados.add(desde);
  try {
    const idx = await api.atualizarIndices(s.indices, desde);
    store.mutate((x) => { x.indices = idx; }, null, { silencioso: true });
    return true;
  } catch (e) { console.error(e); return false; }
}

export async function atualizarIndices(manual = false) {
  const s = store.get();
  const precisa = s.rendaFixa.length || s.operacoes.length;
  if (!precisa && !manual) return;
  const idadeH = s.indices.atualizadoEm ? (Date.now() - new Date(s.indices.atualizadoEm)) / 3600000 : Infinity;
  const datas = [...s.operacoes.map((o) => o.data), ...s.rendaFixa.map((r) => r.dataAplicacao)].sort();
  const desde = [datas[0], addDias(hojeISO(), -400)].filter(Boolean).sort()[0];
  const primeiroCdi = Object.keys(s.indices.cdi).sort()[0];
  if (!manual && idadeH < 12 && primeiroCdi && primeiroCdi <= addDias(desde, 7)) return;
  if (!navigator.onLine) return;
  try {
    const idx = await api.atualizarIndices(s.indices, desde);
    store.mutate((x) => { x.indices = idx; }, null, { silencioso: true });
    erroIndices = false;
    if (manual) toast('Índices atualizados');
  } catch (e) {
    console.error(e);
    erroIndices = true;
    if (manual) toast('Banco Central indisponível: ' + e.message);
  }
}

function verificarAtualizacao() {
  const s = store.get();
  const intervalo = (s.config.intervaloMin || 30) * 60000;
  if (Date.now() - (s.ultimaAtualizacao || 0) < intervalo) return;
  const n = tickersParaAtualizar(s).length + (precisaIbov(s) ? 1 : 0);
  if (podeAutoAtualizar(s, n)) atualizar(false);
}

// ---------------------------------------------------------------- Google Drive
let timerSync = null;
function agendarSync() {
  clearTimeout(timerSync);
  timerSync = setTimeout(() => sincronizar(false), 2500);
}

export async function sincronizar(manual = false, resolver = null) {
  if (sincronizando) return;
  if (!navigator.onLine) { if (manual) toast('Sem internet — sincroniza quando voltar'); return; }
  if (!drive.tokenValido()) { renderTopo(); if (manual) toast('Conecte ao Google Drive'); return; }
  sincronizando = true;
  renderTopo();
  try {
    const r = await drive.sincronizar(store, { resolver });
    syncErro = null;
    if (r.status === 'conflito') resolverConflito(r.remoto);
    else if (manual) toast(r.status === 'baixado' ? 'Dados baixados do Drive' : r.status === 'enviado' ? 'Dados enviados ao Drive' : 'Tudo sincronizado');
  } catch (e) {
    console.error(e);
    syncErro = e.codigo === 'auth' ? null : e.message;
    if (manual || e.codigo !== 'auth') toast(e.message);
  } finally {
    sincronizando = false;
    render();
  }
}

function resolverConflito(remoto) {
  const l = store.get();
  const desc = (s) => `${s.operacoes?.length || 0} operações · ${s.proventos?.length || 0} proventos · ${s.rendaFixa?.length || 0} renda fixa<br><span class="muted">alterado em ${fmtDataHora(s.updatedAt)}</span>`;
  abrirFolha('Escolha qual versão manter', `
    <p class="muted" style="margin-top:0">Os dados deste aparelho e os do Google Drive foram alterados desde a última sincronização.</p>
    <div class="card"><b>Neste aparelho</b><div class="pequeno">${desc(l)}</div></div>
    <div class="card"><b>No Google Drive</b><div class="pequeno">${desc(remoto)}</div></div>
    <div class="botoes"><button class="btn sec" data-r="remoto">Usar do Drive</button><button class="btn" data-r="local">Manter deste aparelho</button></div>
    <div class="pequeno muted" style="margin-top:8px">Dica: antes de escolher, você pode exportar para Excel em Mais → Exportar.</div>`, (corpo, fechar) => {
    corpo.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => { fechar(); sincronizar(true, b.dataset.r); }));
  });
}

export async function conectarDrive() {
  const id = store.get().config.googleClientId;
  if (!id) { toast('Informe o Client ID em Configurações'); navegar('config'); return; }
  if (!window.google?.accounts?.oauth2) {
    await drive.preparar();
    if (!window.google?.accounts?.oauth2) { toast('Não foi possível carregar o login do Google'); return; }
  }
  try {
    await drive.conectarPopup(id);
    drive.marcarAutorizado();
    toast('Conectado ao Google Drive');
    await sincronizar(true);
  } catch (e) {
    toast(e.message);
    render();
  }
}

// ---------------------------------------------------------------- Migração v1.2.2
/** Marca a cotação histórica já importada como ajustada por proventos (veio do HISTÓRICODEAÇÕES do Excel), exceto SNEL11 (Investing) e IBOV */
function migrarV122() {
  const s = store.get();
  if (s.flags?.v122) return;
  const tickers = Object.keys(s.cotacoesHist || {}).filter((t) => t !== 'IBOV' && t !== 'SNEL11' && !(t in (s.histAjustado || {})));
  store.mutate((x) => {
    x.histAjustado ||= {};
    for (const t of tickers) x.histAjustado[t] = true;
    x.flags = { ...(x.flags || {}), v122: true };
  }, tickers.length ? { acao: 'alteração', entidade: 'Cotação histórica', descricao: `v1.2.2: ${tickers.length} tickers marcados como "ajustados por proventos" (SNEL11 e IBOV mantidos como preço real)` } : null, { silencioso: !tickers.length });
}

// ---------------------------------------------------------------- Base de dividendos
export async function importarBase(forcar = false) {
  const s = store.get();
  const temBase = s.baseDividendos.length > 0;
  if (temBase && !forcar && s.flags?.baseV12) return;
  try {
    const r = await fetch('data/base_dividendos.json', { cache: 'no-cache' });
    const base = (await r.json()).map((b) => ({ id: uid(), ...b }));
    if (!temBase || forcar) {
      store.mutate((x) => { x.baseDividendos = base; x.flags = { ...(x.flags || {}), baseV12: true }; },
        { acao: 'inclusão', entidade: 'Base de dividendos', descricao: `Base de dividendos carregada da planilha PROVENTOS (${base.length} registros)` });
      if (forcar) toast('Base reimportada');
      return;
    }
    // v1.2: acrescenta a nova planilha à base existente, sem duplicar nem perder edições
    const m = mesclarBase(s.baseDividendos, base);
    const tipos = new Map(m.atualizarTipo.map((u) => [u.id, u.tipo]));
    store.mutate((x) => {
      x.baseDividendos.push(...m.novas);
      x.baseDividendos.forEach((b) => { if (tipos.has(b.id)) b.tipo = tipos.get(b.id); if (!b.tipo) b.tipo = x.ativos[b.ticker]?.tipo === 'fii' ? 'rendimento' : 'dividendo'; });
      x.flags = { ...(x.flags || {}), baseV12: true };
    }, { acao: 'inclusão', entidade: 'Base de dividendos', descricao: `Atualização v1.2: ${m.novas.length} registros da planilha PROVENTOS adicionados, ${m.atualizarTipo.length} registros receberam o tipo` });
  } catch (e) {
    console.error('Base de dividendos', e);
  }
}

// ---------------------------------------------------------------- Ações (cliques)
const acoes = {
  nav: (el) => navegar(el.dataset.rota),
  filtro: (el) => { ui.filtroCarteira = el.dataset.f; render(); },
  provTab: (el) => { ui.abaProventos = el.dataset.v; render(); },
  ativo: (el) => abrirTicker(el.dataset.t),
  tickerDet: (el) => abrirTicker(el.dataset.t),
  valTipo: (el) => { ui.valTipo = el.dataset.v; render(); },
  valFiltro: (el) => { ui.valFiltro = el.dataset.v; render(); },
  valAbrir: (el) => abrirValuation(el.dataset.t, el.dataset.tp),
  valEditar: (el, e) => { e?.stopPropagation?.(); formValuation(el.dataset.t, el.dataset.tp, el.dataset.foco || null); },
  valNovo: (el) => formValuation(null, el.dataset.tp),
  valPreco: (el, e) => { e?.stopPropagation?.(); formPreco(el.dataset.t, el.dataset.tp); },
  anoAno: (el) => folhaAnoAno(el.dataset.f, el.dataset.tipo),
  ranking: (el) => folhaRanking(el.dataset.f),
  anoProv: (el) => {
    const a = el.dataset.ano;
    const atual = ui.anosProv && ui.anosProv.length ? ui.anosProv : [hojeISO().slice(0, 4)];
    ui.anosProv = atual.includes(a) ? atual.filter((x) => x !== a) : [...atual, a];
    if (!ui.anosProv.length) ui.anosProv = [a];
    render();
  },
  anoHome: (el) => {
    const a = el.dataset.ano;
    if (a === 'tudo') { ui.anosHome = ui.anosHome === 'tudo' ? null : 'tudo'; render(); return; }
    const atual = Array.isArray(ui.anosHome) && ui.anosHome.length ? ui.anosHome : [hojeISO().slice(0, 4)];
    ui.anosHome = atual.includes(a) ? atual.filter((x) => x !== a) : [...atual, a];
    if (!ui.anosHome.length) ui.anosHome = [a];
    render();
  },
  rf: (el) => detalheRF(el.dataset.id),
  provento: (el) => formProvento(el.dataset.id),
  operacao: (el) => formOperacao(el.dataset.id),
  baseItem: (el) => formBase(el.dataset.id || null),
  filtroLanc: (el) => { ui.filtroLanc = el.dataset.f; render(); },
  irMes: (el) => detalheIRMes(el.dataset.ym),
  novo: () => menuNovo(),
  atualizar: () => atualizar(true),
  sync: () => (drive.tokenValido() ? sincronizar(true) : conectarDrive()),
  conectar: () => conectarDrive(),
  irConfig: () => navegar('config'),
  olho: () => {
    document.body.classList.toggle('oculto-valor');
    localStorage.setItem('carteira.oculto', document.body.classList.contains('oculto-valor') ? '1' : '');
  },
  simular: () => {
    ui.aporte = parseNum(document.getElementById('aporte')?.value) || 0;
    render();
  },
  exportar: () => {
    if (!window.XLSX) return toast('Biblioteca de Excel não carregada');
    exportarCarteira(store.get(), calcularResumo());
    toast('Arquivo Excel gerado');
  },
  irAnual: (el) => {
    if (!window.XLSX) return toast('Biblioteca de Excel não carregada');
    exportarIRAnual(store.get(), Number(el.dataset.ano));
    toast(`Relatório IR ${el.dataset.ano} gerado`);
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  e.preventDefault();
  acoes[el.dataset.action]?.(el, e);
});

document.addEventListener('change', (e) => {
  if (e.target.id === 'provIni' || e.target.id === 'provFim') {
    ui[e.target.id] = e.target.value || null;
    if (ui.provIni && ui.provFim && ui.provIni > ui.provFim) { if (e.target.id === 'provIni') ui.provFim = ui.provIni; else ui.provIni = ui.provFim; }
    render();
  }
});

let timerBusca = null;
document.addEventListener('input', (e) => {
  if (e.target.id === 'buscaBase' || e.target.id === 'buscaLanc') {
    const id = e.target.id;
    clearTimeout(timerBusca);
    timerBusca = setTimeout(() => {
      ui[id] = e.target.value;
      render();
      const inp = document.getElementById(id);
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    }, 350);
  }
});

// ---------------------------------------------------------------- Inicialização
function iniciar() {
  store.load();
  if (localStorage.getItem('carteira.oculto')) document.body.classList.add('oculto-valor');
  if (drive.capturarRetornoRedirect()) { drive.marcarAutorizado(); setTimeout(() => toast('Conectado ao Google Drive'), 300); }
  const appCtx = { abrirTicker, forms: formsMod, garantirIndices, resumoUsoBrapi, buscarCotacao, resumo: calcularResumo, atualizar, atualizarIndices, sincronizar, conectarDrive, importarBase, render };
  initForms(appCtx);
  initConfig(appCtx);
  initImportar(appCtx);
  initDetalhes(appCtx);
  initValuation(appCtx);

  store.subscribe((s, info) => {
    // não redesenha Configurações em mudanças automáticas (não perder o que está sendo digitado)
    if (!(info.silencioso && ui.rota === 'config')) render();
    else renderTopo();
    if (!info.substituido) agendarSync();
  });

  document.getElementById('fab').innerHTML = ICONES.mais_add;
  document.getElementById('fab').addEventListener('click', () => menuNovo());
  render();
  if (store.get().config.googleClientId) drive.preparar();

  (async () => {
    await importarBase(false);
    migrarV122();
    await sincronizar(false);
    if (!store.get().snapshots[hojeISO()]) gravarSnapshot();
    verificarAtualizacao();
  })();

  setInterval(() => { if (document.visibilityState === 'visible') verificarAtualizacao(); renderTopo(); }, 60000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { verificarAtualizacao(); sincronizar(false); renderTopo(); }
  });
  window.addEventListener('online', () => { renderTopo(); sincronizar(false); verificarAtualizacao(); });
  window.addEventListener('offline', () => renderTopo());

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    const tinhaControle = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (tinhaControle && !folhaAberta()) location.reload();
    });
  }
}

iniciar();
