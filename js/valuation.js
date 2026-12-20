// Valuation (v1.3): métodos da planilha ANALISEDEMERCADO — Graham, Damodaran, Peter Lynch, Barsi, Preço projetivo,
// crescimento esperado, indicadores fundamentalistas, rentabilidade esperada (ações), Preço teto (FIIs) e Magic Number.
import * as store from './store.js';
import { fmtBRL, fmtPct, fmtNum, fmtData, esc, parseNum, hojeISO, addDias } from './util.js';
import { abrirFolha, toast, confirmar } from './ui.js';

let app = null;
export const initValuation = (a) => { app = a; };

export const paramsPadrao = () => ({
  taxaDesconto: 0.15,  // Damodaran
  cagr: 0.01,          // Damodaran: crescimento do FCF nos 6 anos
  perpetuidade: 0.02,  // Damodaran: crescimento na perpetuidade
  graham: 22.5,        // Graham: √(22,5 × LPA × VPA)
  ret1: 0.06,          // Barsi e Projetivo: retorno desejado 1
  ret2: 0.10,          // Barsi e Projetivo: retorno desejado 2
  ipcaMais: 0.0784,    // FIIs: taxa IPCA+ (NTN-B)
});

/** Campos de cada ação (mesmas unidades da aba BD_VALUATION) */
export const CAMPOS_ACAO = [
  ['lpa', 'LPA (R$)'], ['vpa', 'VPA (R$)'], ['dy5Pct', 'DY 5 anos (%)'], ['dy5Rs', 'DY 5 anos (R$)'],
  ['pl', 'P/L'], ['payout', 'Payout (%)'], ['roe', 'ROE (%)'], ['margem', 'Margem líquida (%)'],
  ['crescRec', 'Cresc. receita 5 anos (%)'], ['divPatr', 'Dív. bruta / patrimônio'], ['nAcoes', 'Número de ações'], ['fcf', 'FCF ano anterior (R$)'],
];

const num = (v) => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v));
export const getVal = (state) => {
  const v = state.valuation || {};
  return { params: { ...paramsPadrao(), ...(v.params || {}) }, acoes: v.acoes || {}, fiis: v.fiis || {} };
};
export const anosJanela = (hoje) => { const y = Number(hoje.slice(0, 4)); return [y - 3, y - 2, y - 1]; };
const naCarteira = (res, t) => (res.posicoes[t]?.qtd || 0) > 0;

/** Soma dos proventos brutos por cota, por ano de pagamento, a partir da base de dividendos */
function divAnosBase(state, t, anos) {
  const out = {};
  for (const b of state.baseDividendos) {
    if (b.ticker !== t || b.tipo === 'bonificacao' || !b.dataPag) continue;
    const y = Number(b.dataPag.slice(0, 4));
    if (anos.includes(y)) out[y] = (out[y] || 0) + Number(b.valor || 0);
  }
  return out;
}
/** Média anual = média dos anos informados (como MÉDIA() do Excel, que ignora vazios) */
function mediaAnos(mapa, anos) {
  const vs = anos.map((a) => num(mapa?.[a])).filter((x) => x != null && x > 0);
  return vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null;
}
const div12mBase = (state, t, hoje) => {
  const ini = addDias(hoje, -365);
  return state.baseDividendos.filter((b) => b.ticker === t && b.tipo !== 'bonificacao' && b.dataPag && b.dataPag > ini && b.dataPag <= hoje)
    .reduce((x, b) => x + Number(b.valor || 0), 0);
};

function precoDe(state, res, t, cad) {
  if (naCarteira(res, t)) return { preco: state.cotacoes[t]?.preco ?? res.posicoes[t]?.pm ?? null, manual: false };
  return { preco: num(cad?.preco), manual: true, data: cad?.precoData || null };
}

function magic(state, res, t, cad, preco, hoje, usarBase) {
  const anos = anosJanela(hoje);
  let fonte = null, mapa = null;
  if (usarBase) { const b = divAnosBase(state, t, anos); if (mediaAnos(b, anos) != null) { mapa = b; fonte = 'base'; } }
  if (!fonte && mediaAnos(cad?.divAnos, anos) != null) { mapa = cad.divAnos; fonte = 'manual'; }
  const media = mapa ? mediaAnos(mapa, anos) : null;
  const mensal = media != null ? media / 12 : null;
  const mn = mensal && preco ? Math.ceil(preco / mensal - 1e-9) : null;
  const qtd = res.posicoes[t]?.qtd || 0;
  const faltam = mn != null ? Math.max(0, mn - qtd) : null;
  return { anos, fonte, mapa, media, mensal, mn, qtd, faltam, custoFalta: faltam != null && preco ? faltam * preco : null };
}

/** Cálculo de uma ação (fórmulas da aba "Valuation") */
export function calcAcao(state, res, t, hoje = hojeISO()) {
  const V = getVal(state);
  const p = V.params;
  const c = V.acoes[t] || null;
  const pr = precoDe(state, res, t, c);
  const P = pr.preco;
  const r = { t, tipo: 'acao', cad: c, temDados: !!c, carteira: naCarteira(res, t), ...pr };
  if (!c) { r.magic = magic(state, res, t, null, P, hoje, true); return r; }
  const g = (k) => num(c[k]);
  const lpa = g('lpa'), vpa = g('vpa'), dyP = g('dy5Pct'), dyR = g('dy5Rs'), pl = g('pl'), payout = g('payout'), roe = g('roe');
  const O = num(c.taxa) ?? p.taxaDesconto, C = num(c.cagr) ?? p.cagr, perp = p.perpetuidade;
  // Graham
  r.graham = lpa > 0 && vpa > 0 ? Math.sqrt(p.graham * vpa * lpa) : null;
  r.margGraham = r.graham != null && P ? r.graham / P - 1 : null;
  // Damodaran: FCF projetado 6 anos + perpetuidade, trazido a valor presente, ÷ nº de ações
  const M = g('fcf'), N = g('nAcoes');
  if (M != null && N && O > perp) {
    let soma = 0;
    for (let k = 1; k <= 6; k++) soma += (M * (1 + C) ** k) / (1 + O) ** k;
    soma += (M * (1 + C) ** 6 * (1 + perp)) / (O - perp) / (1 + O) ** 7;
    r.damodaran = soma / N;
  } else r.damodaran = null;
  r.margDamodaran = r.damodaran != null && P ? (r.damodaran - P) / P : null;
  // Peter Lynch (fórmula da planilha): (DY 5 anos % + LPA) ÷ P/L
  r.lynchV = pl ? ((dyP || 0) + (lpa || 0)) / pl : 0;
  r.lynch = r.lynchV === 0 ? '-' : r.lynchV < 1 ? 'CARO' : r.lynchV < 1.5 ? 'JUSTO' : r.lynchV < 2 ? 'BAIXO' : 'BARATO';
  // Barsi: DY médio (R$) ÷ retorno desejado
  r.barsi1 = dyR != null ? dyR / p.ret1 : null;
  r.barsi2 = dyR != null ? dyR / p.ret2 : null;
  // Preço projetivo: DPA = LPA × payout
  r.dpa = lpa != null && payout != null ? lpa * (payout / 100) : null;
  r.proj1 = r.dpa != null ? r.dpa / p.ret1 : null;
  r.proj2 = r.dpa != null ? r.dpa / p.ret2 : null;
  // Crescimento esperado = ROE × lucro retido
  let ret = null;
  if (payout != null) { ret = (100 - payout) / 100; if (ret < 0) ret = -ret + 1; }
  const cr = roe != null && ret != null ? (roe / 100) * ret : null;
  r.cresc = cr != null && cr > 0 ? cr : null;
  r.crescMes = r.cresc != null ? r.cresc / 12 : null;
  // Rentabilidade esperada = crescimento + DPA ÷ preço
  r.rentab = r.cresc != null && P && r.dpa != null ? (P * (1 + r.cresc) - P + r.dpa) / P : null;
  r.rentabMes = r.rentab != null ? r.rentab / 12 : null;
  // Indicadores fundamentalistas (null = sem informação)
  const ind = (v, f) => (v == null ? null : f(v));
  const marg = g('margem'), dv = g('divPatr'), crec = g('crescRec');
  r.ind = {
    pl: ind(pl, (v) => v > 3 && v < 10), dy: ind(dyP, (v) => v > 7 && v < 15), roe: ind(roe, (v) => v > 10),
    margem: ind(marg, (v) => v > 10), div: ind(dv, (v) => v > 0 && v < 1.5), rec: ind(crec, (v) => v > 15), payout: ind(payout, (v) => v > 30),
  };
  // Semáforo (coluna "S"): 12 critérios
  const crit = [
    r.graham != null && r.graham > P, r.lynch === 'BARATO' ? 1 : r.lynch === 'JUSTO' ? 0.5 : 0, r.barsi1 != null && r.barsi1 > P, r.proj1 != null && r.proj1 > P,
    r.cresc != null && r.cresc > 0.1, r.ind.pl, r.ind.dy, r.ind.roe, r.ind.margem, r.ind.div, r.ind.rec, r.ind.payout,
  ];
  r.pontos = crit.reduce((x, v) => x + (v === true ? 1 : typeof v === 'number' ? v : 0), 0);
  r.semaforo = !P ? 0 : r.pontos === 0 ? 1 : 12 / r.pontos <= 1.2 ? 3 : 12 / r.pontos <= 1.5 ? 2 : 1;
  r.magic = magic(state, res, t, c, P, hoje, true);
  return r;
}

/** Cálculo de um FII (aba "Preço Teto FIIS") */
export function calcFii(state, res, t, hoje = hojeISO()) {
  const V = getVal(state);
  const c = V.fiis[t] || null;
  const pr = precoDe(state, res, t, c);
  const P = pr.preco;
  const cart = naCarteira(res, t);
  const r = { t, tipo: 'fii', cad: c, temDados: !!c, carteira: cart, ...pr };
  const d12Base = cart ? div12mBase(state, t, hoje) : 0;
  r.div12m = cart && d12Base > 0 ? d12Base : num(c?.div12m);
  r.fonteDiv12 = cart && d12Base > 0 ? 'base' : r.div12m != null ? 'manual' : null;
  r.premio = num(c?.premio);
  r.ipcaMais = V.params.ipcaMais;
  r.teto = r.div12m != null && r.premio != null && r.ipcaMais + r.premio > 0 ? r.div12m / (r.ipcaMais + r.premio) : null;
  r.margem = r.teto != null && P ? r.teto / P - 1 : null;
  r.pvp = num(c?.cotaPatr) && P ? P / num(c.cotaPatr) : null;
  r.dy12 = r.div12m != null && P ? r.div12m / P : null;
  r.magic = magic(state, res, t, c, P, hoje, cart);
  return r;
}

function listaTickers(state, res, tipo) {
  const V = getVal(state);
  const cad = Object.keys(tipo === 'acao' ? V.acoes : V.fiis);
  const cart = Object.values(res.ativos).filter((a) => a.tipo === tipo && a.qtd > 0).map((a) => a.ticker);
  return [...new Set([...cad, ...cart])];
}
export const linhasValuation = (state, res, tipo, hoje = hojeISO()) =>
  listaTickers(state, res, tipo).map((t) => (tipo === 'acao' ? calcAcao(state, res, t, hoje) : calcFii(state, res, t, hoje)));

// ------------------------------------------------------------------ helpers de exibição
const brl = (v) => (v == null || isNaN(v) ? '—' : fmtBRL(v));
const pc = (v, d = 1) => (v == null || isNaN(v) ? '—' : `${v > 0 ? '+' : ''}${fmtPct(v, d)}`);
const corVs = (v, P) => (v == null || !P ? '' : v > P ? 'pos' : 'neg');
const corSin = (v) => (v == null ? '' : v > 0 ? 'pos' : 'neg');
const LYNCH = { BARATO: ['Barato', 'p-pos'], BAIXO: ['Baixo', 'p-amar'], JUSTO: ['Justo', 'p-amar'], CARO: ['Caro', 'p-neg'], '-': ['—', ''] };
const lynchPill = (l) => `<span class="pill ${LYNCH[l]?.[1] || ''}">${LYNCH[l]?.[0] || '—'}</span>`;
const semDot = (s) => `<span class="sem sem${s}" title="${['sem cotação', 'fraco', 'médio', 'forte'][s]}"></span>`;
const indDot = (v) => (v == null ? '<span class="ind"></span>' : `<span class="ind ${v ? 'ok' : 'nok'}"></span>`);
const IND_ROT = [['pl', 'P/L'], ['dy', 'DY'], ['roe', 'ROE'], ['margem', 'Marg.'], ['div', 'Dív.'], ['rec', 'Rec.'], ['payout', 'Payout']];
const pctP = (v) => fmtNum(v * 100, 0) + '%';

function celPreco(r) {
  if (r.preco) return `${fmtBRL(r.preco)}${r.manual ? `<small class="muted" title="cotação informada">${r.data ? fmtData(r.data).slice(0, 5) : 'manual'}</small>` : ''}`;
  return r.manual ? `<button class="link-btn" data-action="valPreco" data-t="${esc(r.t)}" data-tp="${r.tipo}">informar</button>` : '—';
}
function celMagic(r) {
  const m = r.magic;
  if (m.mn != null) return `${m.mn}`;
  if (!r.preco) return '—';
  return `<button class="link-btn" data-action="valEditar" data-t="${esc(r.t)}" data-tp="${r.tipo}" data-foco="div">informar DY</button>`;
}

// ------------------------------------------------------------------ Tela
export function telaValuation(ctx) {
  const { state, res, ui, hoje } = ctx;
  const tipo = ui.valTipo || 'acao';
  const filtro = ui.valFiltro || 'todos';
  const p = getVal(state).params;
  let linhas = linhasValuation(state, res, tipo, hoje);
  if (filtro === 'carteira') linhas = linhas.filter((r) => r.carteira);
  const V = getVal(state);
  const vazio = !Object.keys(V.acoes).length && !Object.keys(V.fiis).length;

  let h = `<div class="seg"><button class="${tipo === 'acao' ? 'ativo' : ''}" data-action="valTipo" data-v="acao">Ações</button><button class="${tipo === 'fii' ? 'ativo' : ''}" data-action="valTipo" data-v="fii">FIIs</button></div>
  <div class="chips" style="margin-bottom:10px"><button class="chip ${filtro === 'todos' ? 'ativo' : ''}" data-action="valFiltro" data-v="todos">Todos</button><button class="chip ${filtro === 'carteira' ? 'ativo' : ''}" data-action="valFiltro" data-v="carteira">Na carteira</button>
  <button class="chip" data-action="valNovo" data-tp="${tipo}">+ ${tipo === 'acao' ? 'Ação' : 'FII'}</button></div>`;
  if (vazio) h += `<div class="card vazio"><div>Nenhum dado de valuation cadastrado.</div><div class="pequeno" style="margin-top:6px">Importe a planilha ANALISEDEMERCADO em Mais › Configurações › Valuation, ou cadastre manualmente.</div><button class="btn" style="margin-top:12px" data-action="nav" data-rota="config">Abrir Configurações</button></div>`;
  if (!linhas.length) return { html: h + (vazio ? '' : '<div class="card vazio">Nenhum ativo neste filtro.</div>') };

  if (tipo === 'acao') {
    const r1 = pctP(p.ret1), r2 = pctP(p.ret2);
    h += `<div class="card tabela-wrap"><table class="tabela tab-ativos tab-val"><thead><tr>
      <th>Ativo</th><th class="n">Preço</th><th class="n">Graham</th><th class="n">M. seg.</th><th class="n">Damodaran</th><th class="n">M. seg.</th><th>Lynch</th>
      <th class="n">Barsi ${r1}</th><th class="n">Barsi ${r2}</th><th class="n">Proj. ${r1}</th><th class="n">Proj. ${r2}</th><th class="n">Cresc. a.a.</th>
      ${IND_ROT.map(([, n]) => `<th class="c">${n}</th>`).join('')}<th class="n">Rentab. a.a.</th><th class="n">a.m.</th><th class="n">Magic N.</th></tr></thead><tbody>
      ${linhas.map((r) => !r.temDados ? `<tr><td><div class="tk">${semDot(0)}<span class="tk-nome"><b>${esc(r.t)}</b><small>sem dados</small></span></div></td><td class="n">${celPreco(r)}</td><td colspan="19"><button class="link-btn" data-action="valEditar" data-t="${esc(r.t)}" data-tp="acao">cadastrar indicadores</button></td><td class="n">${celMagic(r)}</td></tr>` : `
        <tr data-action="valAbrir" data-t="${esc(r.t)}" data-tp="acao"><td><div class="tk">${semDot(r.semaforo)}<span class="tk-nome"><b>${esc(r.t)}</b><small>${r.carteira ? 'na carteira' : 'fora da cart.'}</small></span></div></td>
        <td class="n">${celPreco(r)}</td>
        <td class="n ${corVs(r.graham, r.preco)}">${brl(r.graham)}</td><td class="n ${corSin(r.margGraham)}">${pc(r.margGraham)}</td>
        <td class="n">${brl(r.damodaran)}</td><td class="n ${corSin(r.margDamodaran)}">${pc(r.margDamodaran)}</td>
        <td>${lynchPill(r.lynch)}</td>
        <td class="n ${corVs(r.barsi1, r.preco)}">${brl(r.barsi1)}</td><td class="n ${corVs(r.barsi2, r.preco)}">${brl(r.barsi2)}</td>
        <td class="n ${corVs(r.proj1, r.preco)}">${brl(r.proj1)}</td><td class="n ${corVs(r.proj2, r.preco)}">${brl(r.proj2)}</td>
        <td class="n ${r.cresc == null ? '' : r.cresc > 0.1 ? 'pos' : 'neg'}">${r.cresc == null ? '—' : fmtPct(r.cresc, 1)}</td>
        ${IND_ROT.map(([k]) => `<td class="c">${indDot(r.ind[k])}</td>`).join('')}
        <td class="n">${r.rentab == null ? '—' : fmtPct(r.rentab, 1)}</td><td class="n">${r.rentabMes == null ? '—' : fmtPct(r.rentabMes, 1)}</td>
        <td class="n">${celMagic(r)}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="pequeno muted" style="margin:4px 2px 14px">Bolinha do ativo: <span class="sem sem3"></span> forte · <span class="sem sem2"></span> médio · <span class="sem sem1"></span> fraco (critérios atendidos de 12). Verde = preço calculado acima da cotação. Ativos fora da carteira usam a cotação informada por você (toque em "informar" ou no ativo). Magic Number pela média dos proventos brutos de ${anosJanela(hoje).join(', ')}.</div>`;
  } else {
    h += `<div class="card tabela-wrap"><table class="tabela tab-ativos tab-val"><thead><tr>
      <th>Fundo</th><th class="n">Preço</th><th class="n">Preço teto</th><th class="n">M. seg.</th><th class="n">P/VP</th><th class="n">DY 12m</th><th class="n">Div. 12m</th><th class="n">Prêmio</th><th>Categoria</th><th class="n">Magic N.</th></tr></thead><tbody>
      ${linhas.map((r) => `<tr data-action="valAbrir" data-t="${esc(r.t)}" data-tp="fii"><td><div class="tk"><span class="tk-nome"><b>${esc(r.t)}</b><small>${r.carteira ? 'na carteira' : 'fora da cart.'}</small></span></div></td>
        <td class="n">${celPreco(r)}</td><td class="n ${corVs(r.teto, r.preco)}">${brl(r.teto)}</td><td class="n ${corSin(r.margem)}">${pc(r.margem)}</td>
        <td class="n">${r.pvp == null ? '—' : fmtNum(r.pvp, 2)}</td><td class="n">${r.dy12 == null ? '—' : fmtPct(r.dy12, 1)}</td>
        <td class="n">${r.div12m == null ? `<button class="link-btn" data-action="valEditar" data-t="${esc(r.t)}" data-tp="fii">informar</button>` : fmtBRL(r.div12m)}</td>
        <td class="n">${r.premio == null ? '—' : fmtPct(r.premio, 1)}</td><td>${esc(r.cad?.categoria || '—')}</td><td class="n">${celMagic(r)}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="pequeno muted" style="margin:4px 2px 14px">Preço teto = dividendos 12m ÷ (IPCA+ ${fmtPct(p.ipcaMais, 2)} + prêmio do fundo). Fundos da carteira usam os dividendos da base; os demais, os valores informados. Magic Number pela média dos proventos brutos de ${anosJanela(hoje).join(', ')}.</div>`;
  }
  return { html: h };
}

// ------------------------------------------------------------------ Card do detalhe do ativo
export function cardValuation(state, res, t, hoje = hojeISO()) {
  const tipo = state.ativos[t]?.tipo || (getVal(state).fiis[t] ? 'fii' : getVal(state).acoes[t] ? 'acao' : null);
  if (tipo !== 'acao' && tipo !== 'fii') return '';
  const r = tipo === 'acao' ? calcAcao(state, res, t, hoje) : calcFii(state, res, t, hoje);
  return htmlResultado(r, getVal(state).params);
}

function htmlMagic(r) {
  const m = r.magic;
  if (m.mn == null) return `<div class="card"><div class="classe-cab"><b>Magic Number</b><button class="btn sec peq" data-action="valEditar" data-t="${esc(r.t)}" data-tp="${r.tipo}" data-foco="div">Informar dividendos</button></div><div class="pequeno muted" style="margin-top:6px">${r.preco ? `Sem proventos de ${m.anos.join(', ')} ${r.tipo === 'fii' && !r.carteira ? 'informados' : 'na base'}. Informe o valor pago por cota em cada ano.` : 'Informe a cotação para calcular.'}</div></div>`;
  return `<div class="card"><div class="classe-cab"><b>Magic Number</b><b>${m.mn} cotas</b></div>
    <div class="kv"><span>Você tem</span><span>${fmtNum(m.qtd, m.qtd % 1 ? 4 : 0)} cotas</span></div>
    <div class="kv"><span>Faltam</span><span>${m.faltam ? `${m.faltam} cotas · ${fmtBRL(m.custoFalta)}` : '<span class="pos">atingido</span>'}</span></div>
    <div class="kv"><span>Média de proventos (${m.anos[0]}–${m.anos[2]})</span><span>${fmtBRL(m.media)}/ano · ${fmtBRL(m.mensal)}/mês</span></div>
    <div class="pequeno muted" style="margin-top:6px">Proventos brutos ${m.fonte === 'base' ? 'da base de dividendos' : 'informados por você'}. Com essa quantidade, os proventos de um mês compram uma nova cota.</div></div>`;
}

function htmlResultado(r, p) {
  const editar = `<button class="btn sec peq" data-action="valEditar" data-t="${esc(r.t)}" data-tp="${r.tipo}">Editar dados</button>`;
  const cot = r.manual ? `<div class="kv"><span>Cotação informada</span><span>${r.preco ? `${fmtBRL(r.preco)}${r.data ? ` em ${fmtData(r.data)}` : ''}` : '—'} <button class="link-btn" data-action="valPreco" data-t="${esc(r.t)}" data-tp="${r.tipo}">alterar</button></span></div>` : '';
  if (!r.temDados && r.tipo === 'acao') return `<div class="secao-titulo">Valuation</div><div class="card"><div class="classe-cab"><span class="muted">Sem indicadores cadastrados.</span>${editar}</div>${cot}</div>${htmlMagic(r)}`;
  if (r.tipo === 'fii') {
    return `<div class="secao-titulo">Preço teto</div><div class="card">
      <div class="classe-cab"><b class="${corVs(r.teto, r.preco)}" style="font-size:18px">${brl(r.teto)}</b>${editar}</div>
      ${cot}
      <div class="kv"><span>Margem de segurança</span><span class="${corSin(r.margem)}">${pc(r.margem)}</span></div>
      <div class="kv"><span>P/VP</span><span>${r.pvp == null ? '—' : fmtNum(r.pvp, 2)}</span></div>
      <div class="kv"><span>DY 12 meses</span><span>${r.dy12 == null ? '—' : fmtPct(r.dy12, 1)}</span></div>
      <div class="kv"><span>Dividendos 12m (por cota)</span><span>${brl(r.div12m)} <small class="muted">${r.fonteDiv12 === 'base' ? 'base' : r.fonteDiv12 ? 'informado' : ''}</small></span></div>
      <div class="kv"><span>IPCA+ e prêmio</span><span>${fmtPct(r.ipcaMais, 2)} + ${r.premio == null ? '—' : fmtPct(r.premio, 2)}</span></div>
      <div class="kv"><span>Categoria</span><span>${esc(r.cad?.categoria || '—')}</span></div></div>${htmlMagic(r)}`;
  }
  const r1 = pctP(p.ret1), r2 = pctP(p.ret2);
  return `<div class="secao-titulo">Valuation</div><div class="card">
    <div class="classe-cab"><span>${semDot(r.semaforo)} <b>${fmtNum(r.pontos, r.pontos % 1 ? 1 : 0)} de 12 critérios</b></span>${editar}</div>
    ${cot}
    <div class="kv"><span>Graham</span><span class="${corVs(r.graham, r.preco)}">${brl(r.graham)} · ${pc(r.margGraham)}</span></div>
    <div class="kv"><span>Damodaran</span><span class="${corSin(r.margDamodaran)}">${brl(r.damodaran)} · ${pc(r.margDamodaran)}</span></div>
    <div class="kv"><span>Peter Lynch</span><span>${lynchPill(r.lynch)}</span></div>
    <div class="kv"><span>Barsi ${r1} / ${r2}</span><span><span class="${corVs(r.barsi1, r.preco)}">${brl(r.barsi1)}</span> / <span class="${corVs(r.barsi2, r.preco)}">${brl(r.barsi2)}</span></span></div>
    <div class="kv"><span>Projetivo ${r1} / ${r2}</span><span><span class="${corVs(r.proj1, r.preco)}">${brl(r.proj1)}</span> / <span class="${corVs(r.proj2, r.preco)}">${brl(r.proj2)}</span></span></div>
    <div class="kv"><span>Crescimento esperado</span><span>${r.cresc == null ? '—' : `${fmtPct(r.cresc, 1)} a.a. · ${fmtPct(r.crescMes, 2)} a.m.`}</span></div>
    <div class="kv"><span>Rentabilidade esperada</span><span>${r.rentab == null ? '—' : `${fmtPct(r.rentab, 1)} a.a. · ${fmtPct(r.rentabMes, 2)} a.m.`}</span></div>
    <div class="ind-linha">${IND_ROT.map(([k, n]) => `<span>${indDot(r.ind[k])}${n}</span>`).join('')}</div></div>${htmlMagic(r)}`;
}

/** Folha com o resultado de um ativo fora da carteira (os da carteira abrem o detalhe completo) */
export function abrirValuation(t, tipo) {
  const state = store.get();
  const res = app.resumo();
  if (naCarteira(res, t)) { app.abrirTicker(t); return; }
  const r = tipo === 'fii' ? calcFii(state, res, t) : calcAcao(state, res, t);
  abrirFolha(t, htmlResultado(r, getVal(state).params) + `<button class="btn perigo" style="margin-top:12px" data-del="1">Remover do acompanhamento</button>`, (corpo, fechar) => {
    corpo.querySelector('[data-del]').addEventListener('click', async () => {
      fechar();
      if (!(await confirmar('Remover', `Remover ${t} da lista de valuation? Os dados cadastrados serão apagados.`, 'Remover', true))) return;
      store.mutate((x) => { delete x.valuation[tipo === 'fii' ? 'fiis' : 'acoes'][t]; }, { acao: 'exclusão', entidade: 'Valuation', ref: t, descricao: `${t} removido do valuation` });
    });
  });
}

// ------------------------------------------------------------------ Formulários
const vIn = (v, dec = 4) => (v == null || v === '' ? '' : fmtNum(Number(v), dec).replace(/(,\d*?)0+$/, '$1').replace(/,$/, ''));
const lerNum = (corpo, nome) => { const t = corpo.querySelector(`[name="${nome}"]`)?.value.trim(); if (!t) return null; const n = parseNum(t); return isNaN(n) ? null : n; };

export function formPreco(t, tipo) {
  const st = store.get();
  const chave = tipo === 'fii' ? 'fiis' : 'acoes';
  const c = getVal(st)[chave][t] || {};
  abrirFolha(`Cotação de ${t}`, `<p class="muted pequeno" style="margin-top:0">Ativos fora da carteira não são atualizados pela API. Informe a cotação atual.</p>
    <div class="duas"><div class="campo"><label>Cotação (R$)</label><input name="preco" inputmode="decimal" value="${vIn(c.preco, 2)}"></div><div class="campo"><label>Data</label><input name="data" type="date" value="${c.precoData || hojeISO()}"></div></div>
    <div class="erro"></div><button class="btn" data-ok="1">Salvar</button>`, (corpo, fechar) => {
    corpo.querySelector('[data-ok]').addEventListener('click', () => {
      const p = lerNum(corpo, 'preco');
      if (!(p > 0)) { corpo.querySelector('.erro').textContent = 'Informe uma cotação válida.'; return; }
      const data = corpo.querySelector('[name="data"]').value || hojeISO();
      store.mutate((x) => { x.valuation ||= { params: {}, acoes: {}, fiis: {} }; x.valuation[chave] ||= {}; x.valuation[chave][t] = { ...(x.valuation[chave][t] || {}), preco: p, precoData: data }; },
        { acao: 'alteração', entidade: 'Valuation', ref: t, descricao: `Cotação de ${t} informada: ${fmtBRL(p)} em ${fmtData(data)}` });
      fechar(); toast('Cotação salva');
    });
  });
}

export function formValuation(t, tipo, foco = null) {
  const st = store.get();
  const res = app.resumo();
  const hoje = hojeISO();
  const novo = !t;
  const chave = tipo === 'fii' ? 'fiis' : 'acoes';
  const c = (t && getVal(st)[chave][t]) || {};
  const anos = anosJanela(hoje);
  const cart = t ? naCarteira(res, t) : false;
  const campos = tipo === 'acao'
    ? `<div class="duas">${CAMPOS_ACAO.map(([k, n]) => `<div class="campo"><label>${n}</label><input name="${k}" inputmode="decimal" value="${vIn(c[k], k === 'nAcoes' || k === 'fcf' ? 0 : 4)}"></div>`).join('')}</div>
       <div class="duas"><div class="campo"><label>Taxa de desconto (%)</label><input name="taxa" inputmode="decimal" value="${c.taxa != null ? vIn(c.taxa * 100) : ''}" placeholder="padrão ${fmtNum(getVal(st).params.taxaDesconto * 100, 1)}"></div><div class="campo"><label>CAGR (%)</label><input name="cagr" inputmode="decimal" value="${c.cagr != null ? vIn(c.cagr * 100) : ''}" placeholder="padrão ${fmtNum(getVal(st).params.cagr * 100, 1)}"></div></div>`
    : `<div class="duas"><div class="campo"><label>Categoria</label><input name="categoria" value="${esc(c.categoria || '')}"></div><div class="campo"><label>Cota patrimonial (R$)</label><input name="cotaPatr" inputmode="decimal" value="${vIn(c.cotaPatr, 2)}"></div></div>
       <div class="duas"><div class="campo"><label>Dividendos 12m por cota (R$)</label><input name="div12m" inputmode="decimal" value="${vIn(c.div12m)}">${cart ? '<div class="ajuda">Na carteira: o app usa a base de dividendos; este valor só vale se a base estiver vazia.</div>' : ''}</div><div class="campo"><label>Prêmio (%)</label><input name="premio" inputmode="decimal" value="${c.premio != null ? vIn(c.premio * 100) : ''}"></div></div>`;
  const precoCampo = novo || !cart ? `<div class="duas"><div class="campo"><label>Cotação (R$)</label><input name="preco" inputmode="decimal" value="${vIn(c.preco, 2)}"></div><div class="campo"><label>Data da cotação</label><input name="precoData" type="date" value="${c.precoData || hoje}"></div></div>` : '';
  const html = `${novo ? `<div class="campo"><label>Ticker</label><input name="ticker" autocapitalize="characters" placeholder="${tipo === 'fii' ? 'Ex.: HGLG11' : 'Ex.: BBAS3'}"></div>` : ''}
    ${precoCampo}${campos}
    <label class="pequeno muted" style="font-weight:600;display:block" id="lblDiv">Proventos brutos por cota (Magic Number)</label>
    <div class="ajuda" style="margin-bottom:6px">${tipo === 'fii' && !cart ? 'Fundos fora da carteira usam estes valores.' : 'Usados só quando a base de dividendos não tem proventos deste ativo nesses anos.'}</div>
    <div class="tres">${anos.map((a) => `<div class="campo"><label>${a} (R$)</label><input name="div${a}" inputmode="decimal" value="${vIn(c.divAnos?.[a])}"></div>`).join('')}</div>
    <div class="erro"></div><button class="btn" data-ok="1">Salvar</button>`;
  abrirFolha(novo ? (tipo === 'fii' ? 'Novo FII' : 'Nova ação') : `${t} · dados de valuation`, html, (corpo, fechar) => {
    if (foco === 'div') setTimeout(() => corpo.querySelector(`[name="div${anos[0]}"]`)?.focus(), 350);
    corpo.querySelector('[data-ok]').addEventListener('click', () => {
      const erro = corpo.querySelector('.erro');
      const tk = novo ? corpo.querySelector('[name="ticker"]').value.trim().toUpperCase() : t;
      if (!/^[A-Z0-9]{4,7}$/.test(tk)) { erro.textContent = 'Ticker inválido.'; return; }
      if (novo && getVal(store.get())[chave][tk]) { erro.textContent = 'Este ticker já está cadastrado.'; return; }
      const d = { ...c };
      if (tipo === 'acao') {
        for (const [k] of CAMPOS_ACAO) d[k] = lerNum(corpo, k);
        const tx = lerNum(corpo, 'taxa'), cg = lerNum(corpo, 'cagr');
        d.taxa = tx == null ? null : tx / 100; d.cagr = cg == null ? null : cg / 100;
      } else {
        d.categoria = corpo.querySelector('[name="categoria"]').value.trim();
        d.cotaPatr = lerNum(corpo, 'cotaPatr'); d.div12m = lerNum(corpo, 'div12m');
        const pm = lerNum(corpo, 'premio'); d.premio = pm == null ? null : pm / 100;
      }
      if (corpo.querySelector('[name="preco"]')) { d.preco = lerNum(corpo, 'preco'); d.precoData = d.preco ? corpo.querySelector('[name="precoData"]').value || hoje : null; }
      d.divAnos = { ...(c.divAnos || {}) };
      for (const a of anos) { const v = lerNum(corpo, `div${a}`); if (v == null) delete d.divAnos[a]; else d.divAnos[a] = v; }
      store.mutate((x) => { x.valuation ||= { params: {}, acoes: {}, fiis: {} }; x.valuation[chave] ||= {}; x.valuation[chave][tk] = d; },
        { acao: novo ? 'inclusão' : 'alteração', entidade: 'Valuation', ref: tk, descricao: `${tk}: dados de valuation ${novo ? 'cadastrados' : 'atualizados'}`, depois: d, antes: novo ? null : c });
      fechar(); toast('Dados salvos');
    });
  });
}

// ------------------------------------------------------------------ Importação da planilha ANALISEDEMERCADO
const normH = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9%$]/g, '');
const nCel = (v) => { if (v == null || v === '') return null; if (typeof v === 'number') return isFinite(v) ? v : null; const n = parseNum(String(v)); return isNaN(n) ? null : n; };
const MAPA_BD = { TIKER: 'ticker', TICKER: 'ticker', LPA: 'lpa', VPA: 'vpa', 'DY5ANOS%': 'dy5Pct', 'DY5ANOS$': 'dy5Rs', PL: 'pl', PAYOUT: 'payout', ROE: 'roe', MARGEMLIQUIDA: 'margem', CRESREC5ANOS: 'crescRec', DIVBRUTAPATRIMONIO: 'divPatr', NUMERODEACOES: 'nAcoes', FCFANOANTERIOR: 'fcf' };

export async function lerPlanilhaValuation(arquivo) {
  const buf = await arquivo.arrayBuffer();
  const alvo = ['BD_VALUATION', 'Valuation', 'Preço Teto FIIS', 'Magic Number'];
  const wb = XLSX.read(buf, { type: 'array', sheets: alvo });
  const achar = (n) => wb.SheetNames.find((x) => normH(x) === normH(n));
  const linhasDe = (n) => { const nm = achar(n); return nm ? XLSX.utils.sheet_to_json(wb.Sheets[nm], { header: 1, raw: true, defval: null }) : null; };
  const out = { acoes: {}, fiis: {}, divAnos: {}, ipcaMais: null, avisos: [] };
  // BD_VALUATION: indicadores das ações
  const bd = linhasDe('BD_VALUATION');
  if (bd) {
    const hi = bd.findIndex((l) => l.some((c) => normH(c) === 'TIKER' || normH(c) === 'TICKER'));
    const cab = bd[hi].map((c) => MAPA_BD[normH(c)] || null);
    for (const l of bd.slice(hi + 1)) {
      const o = {}; cab.forEach((k, i) => { if (k) o[k] = k === 'ticker' ? String(l[i] ?? '').trim().toUpperCase() : nCel(l[i]); });
      if (o.ticker && /^[A-Z0-9]{4,7}$/.test(o.ticker)) { const { ticker, ...resto } = o; out.acoes[ticker] = resto; }
    }
  } else out.avisos.push('Aba BD_VALUATION não encontrada.');
  // Valuation: taxa de desconto e CAGR por ação (colunas TIKER, TAXA DE DESCONTO, CAGR)
  const va = linhasDe('Valuation');
  if (va) {
    const hi = va.findIndex((l) => l.some((c) => normH(c) === 'TIKER'));
    if (hi >= 0) {
      const iT = va[hi].findIndex((c) => normH(c) === 'TIKER'), iO = va[hi].findIndex((c) => normH(c) === 'TAXADEDESCONTO'), iP = va[hi].findIndex((c) => normH(c) === 'CAGR');
      for (const l of va.slice(hi + 1)) {
        const t = String(l[iT] ?? '').trim().toUpperCase();
        if (out.acoes[t]) { if (iO >= 0) out.acoes[t].taxa = nCel(l[iO]); if (iP >= 0) out.acoes[t].cagr = nCel(l[iP]); }
      }
    }
  }
  // Preço Teto FIIS
  const ft = linhasDe('Preço Teto FIIS');
  if (ft) {
    const hi = ft.findIndex((l) => l.some((c) => normH(c) === 'FUNDO'));
    const cab = ft[hi].map(normH);
    const ix = (n) => cab.indexOf(n);
    const iF = ix('FUNDO'), iC = ix('CATEGORIA'), iCP = ix('COTAPATRIMONIAL'), iD = ix('DIVIDENDO12M'), iI = ix('IPCA'), iPr = ix('PREMIO');
    for (const l of ft.slice(hi + 1)) {
      const t = String(l[iF] ?? '').trim().toUpperCase();
      if (!/^[A-Z]{4}11[A-Z]?$/.test(t)) continue;
      out.fiis[t] = { categoria: l[iC] ? String(l[iC]).trim() : '', cotaPatr: nCel(l[iCP]), div12m: nCel(l[iD]), premio: nCel(l[iPr]) };
      if (out.ipcaMais == null && iI >= 0 && nCel(l[iI]) != null) out.ipcaMais = nCel(l[iI]);
    }
  } else out.avisos.push('Aba Preço Teto FIIS não encontrada.');
  // Magic Number: bloco "Dividendos históricos" (Tiker + anos)
  const mn = linhasDe('Magic Number');
  if (mn) {
    const hi = mn.findIndex((l) => normH(l[0]) === 'TIKER' && l.some((c) => /^20\d\d$/.test(String(c ?? '').trim())));
    if (hi >= 0) {
      const anos = mn[hi].map((c) => (/^20\d\d$/.test(String(c ?? '').trim()) ? String(c).trim() : null));
      for (const l of mn.slice(hi + 1)) {
        const t = String(l[0] ?? '').trim().toUpperCase();
        if (!/^[A-Z0-9]{4,7}$/.test(t)) continue;
        const d = {}; anos.forEach((a, i) => { if (a && nCel(l[i]) != null) d[a] = nCel(l[i]); });
        if (Object.keys(d).length) out.divAnos[t] = d;
      }
    }
  }
  return out;
}

/** Mescla a importação: atualiza indicadores e mantém cotações informadas e proventos já digitados */
export function aplicarImportacao(lido, nomeArquivo) {
  const nA = Object.keys(lido.acoes).length, nF = Object.keys(lido.fiis).length;
  store.mutate((x) => {
    x.valuation ||= { params: {}, acoes: {}, fiis: {} };
    x.valuation.acoes ||= {}; x.valuation.fiis ||= {}; x.valuation.params ||= {};
    const pv = { ...paramsPadrao(), ...x.valuation.params };
    for (const [t, d] of Object.entries(lido.acoes)) {
      const ant = x.valuation.acoes[t] || {};
      // taxa/CAGR iguais ao parâmetro geral não viram exceção da ação (assim seguem o parâmetro se ele mudar)
      if (d.taxa != null && Math.abs(d.taxa - pv.taxaDesconto) < 1e-9) d.taxa = null;
      if (d.cagr != null && Math.abs(d.cagr - pv.cagr) < 1e-9) d.cagr = null;
      x.valuation.acoes[t] = { ...ant, ...d, divAnos: { ...(lido.divAnos[t] || {}), ...(ant.divAnos || {}) } };
    }
    for (const [t, d] of Object.entries(lido.fiis)) {
      const ant = x.valuation.fiis[t] || {};
      x.valuation.fiis[t] = { ...ant, ...d, divAnos: { ...(lido.divAnos[t] || {}), ...(ant.divAnos || {}) } };
    }
    if (lido.ipcaMais != null) x.valuation.params.ipcaMais = lido.ipcaMais;
  }, { acao: 'inclusão', entidade: 'Valuation', descricao: `Importação de ${nomeArquivo}: ${nA} ações e ${nF} FIIs${lido.ipcaMais != null ? `, IPCA+ ${fmtPct(lido.ipcaMais, 2)}` : ''}` });
}

/** Linhas para a aba "Valuation" da exportação xlsx */
export function linhasExportacao(state, res) {
  const hoje = hojeISO();
  const p = getVal(state).params;
  const r2 = (v) => (v == null || isNaN(v) ? '' : Math.round(v * 100) / 100), r4 = (v) => (v == null || isNaN(v) ? '' : Math.round(v * 1e4) / 1e4);
  const sim = (v) => (v == null ? '' : v ? 'sim' : 'não');
  const A = linhasValuation(state, res, 'acao', hoje).filter((r) => r.temDados);
  const F = linhasValuation(state, res, 'fii', hoje);
  return [
    ['Ação', 'Semáforo (1-3)', 'Critérios (de 12)', 'Preço', 'Graham', 'Margem Graham', 'Damodaran', 'Margem Damodaran', 'Lynch', `Barsi ${pctP(p.ret1)}`, `Barsi ${pctP(p.ret2)}`, `Projetivo ${pctP(p.ret1)}`, `Projetivo ${pctP(p.ret2)}`, 'Cresc. esperado a.a.', 'P/L ok', 'DY ok', 'ROE ok', 'Margem ok', 'Dívida ok', 'Receita ok', 'Payout ok', 'Rentab. a.a.', 'Rentab. a.m.', 'Magic Number'],
    ...A.map((r) => [r.t, r.semaforo, r.pontos, r2(r.preco), r2(r.graham), r4(r.margGraham), r2(r.damodaran), r4(r.margDamodaran), r.lynch, r2(r.barsi1), r2(r.barsi2), r2(r.proj1), r2(r.proj2), r4(r.cresc), ...IND_ROT.map(([k]) => sim(r.ind[k])), r4(r.rentab), r4(r.rentabMes), r.magic.mn ?? '']),
    [],
    ['FII', 'Categoria', 'Preço', 'Preço teto', 'Margem', 'P/VP', 'DY 12m', 'Dividendos 12m', 'Prêmio', 'Magic Number'],
    ...F.map((r) => [r.t, r.cad?.categoria || '', r2(r.preco), r2(r.teto), r4(r.margem), r4(r.pvp), r4(r.dy12), r4(r.div12m), r4(r.premio), r.magic.mn ?? '']),
  ];
}
