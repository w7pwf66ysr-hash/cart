// Rentabilidade ponderada no tempo (TWR) calculada em cada fluxo de caixa, séries por cota e simulador
//
// Preços: a cotação histórica importada pode ser "ajustada por proventos" (Excel HISTÓRICODEAÇÕES, Yahoo Adj Close)
// ou "real" (preço negociado no dia). Para cada ativo o app monta três séries:
//   real    → preço negociado no dia (usado para valorizar a posição: quantidade × preço)
//   porCota → preço ajustado só por desdobramentos (variação da cotação)
//   total   → índice de retorno total (preço + proventos reinvestidos), usado no simulador e na rentabilidade por cota
import { mesOf, mesesEntre, ultimoDiaMes, addDias, diasCorridos, toDate } from './util.js';
import { calcularProventos, avaliarRF, cdiMes } from './calc.js';

const busca = (ds, iso) => { // último índice com ds[i] <= iso
  let lo = 0, hi = ds.length - 1, r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (ds[m] <= iso) { r = m; lo = m + 1; } else hi = m - 1; }
  return r;
};

// ---------------------------------------------------------------- Séries por ativo
const splitsDe = (state, t) => state.operacoes.filter((o) => o.ticker === t && o.tipo === 'desdobramento' && Number(o.fator) > 0)
  .map((o) => ({ data: o.data, fator: Number(o.fator) })).sort((a, b) => (a.data < b.data ? -1 : 1));
// produto dos fatores dos desdobramentos que acontecem DEPOIS da data (o desdobramento vale a partir da sua data)
const fatorDepois = (splits, iso) => splits.reduce((f, s) => (s.data > iso ? f * s.fator : f), 1);

function eventosPorCota(state, t) {
  const vistos = new Set();
  const ev = [];
  const add = (dataCom, dataPag, valor, tipo) => {
    if (!(valor > 0)) return;
    const ref = dataCom || dataPag;
    if (!ref) return;
    const k = `${ref}|${Math.round(valor * 1e6)}|${tipo === 'bonificacao' ? 'b' : 'd'}`;
    if (vistos.has(k)) return;
    vistos.add(k);
    ev.push({ dataCom: ref, valor, bonif: tipo === 'bonificacao' });
  };
  for (const b of state.baseDividendos) if (b.ticker === t) add(b.dataCom, b.dataPag, b.valor, b.tipo);
  for (const p of state.proventos) if (p.ticker === t && p.modo === 'porCota') add(p.dataCom, p.dataPag, Number(p.valorPorCota), p.tipo);
  return ev.sort((a, b) => (a.dataCom < b.dataCom ? -1 : 1));
}

let cacheSeries = { chave: null, mapa: {} };
export function seriesAtivo(state, t, hoje) {
  const chave = `${state.rev}|${state.updatedAt}|${hoje}`;
  if (cacheSeries.chave !== chave) cacheSeries = { chave, mapa: {} };
  if (t in cacheSeries.mapa) return cacheSeries.mapa[t];
  const pts = (state.cotacoesHist || {})[t];
  const cot = state.cotacoes[t]?.preco;
  if (!pts || !Object.keys(pts).length) { cacheSeries.mapa[t] = null; return null; }
  const ds = Object.keys(pts).sort();
  const v = ds.map((d) => pts[d]);
  const ajustado = !!state.histAjustado?.[t];
  const splits = splitsDe(state, t);
  const ev = eventosPorCota(state, t);
  const n = ds.length;
  const real = new Array(n), porCota = new Array(n), total = new Array(n);
  if (ajustado) {
    // reconstrói o preço real: real = ajustado ÷ Π(1 − D/P) dos proventos com data COM em ou depois do dia
    const divs = ev.filter((e) => !e.bonif && e.dataCom < ds[n - 1]).slice().sort((a, b) => (a.dataCom < b.dataCom ? 1 : -1));
    let C = 1, j = 0;
    for (let i = n - 1; i >= 0; i--) {
      while (j < divs.length && divs[j].dataCom >= ds[i]) {
        const pReal = (v[i] / C) * fatorDepois(splits, ds[i]);
        const f = 1 - divs[j].valor / pReal;
        if (f > 0.5 && f < 1) C *= f;
        j++;
      }
      porCota[i] = v[i] / C;
      real[i] = porCota[i] * fatorDepois(splits, ds[i]);
      total[i] = v[i];
    }
  } else {
    for (let i = 0; i < n; i++) { real[i] = v[i]; porCota[i] = v[i] / fatorDepois(splits, ds[i]); }
    // índice de retorno total: proventos reinvestidos no dia "ex" (dia seguinte à data COM)
    total[0] = porCota[0];
    let k = 0;
    while (k < ev.length && ev[k].dataCom < ds[0]) k++;
    for (let i = 1; i < n; i++) {
      let div = 0, bon = 0;
      while (k < ev.length && ev[k].dataCom < ds[i]) {
        const esc = fatorDepois(splits, ev[k].dataCom);
        if (ev[k].bonif) bon += ev[k].valor; else div += ev[k].valor / esc;
        k++;
      }
      total[i] = total[i - 1] * ((porCota[i] * (1 + bon) + div) / porCota[i - 1]);
    }
  }
  // completa com a cotação atual
  if (cot && hoje > ds[n - 1]) {
    ds.push(hoje);
    real.push(cot);
    porCota.push(cot);
    total.push(total[n - 1] * (cot / porCota[n - 1]));
  } else if (cot && hoje === ds[n - 1]) {
    total[n - 1] = total[n - 1] * (cot / porCota[n - 1]);
    real[n - 1] = cot; porCota[n - 1] = cot;
  }
  const s = { ds, real, porCota, total, ajustado };
  cacheSeries.mapa[t] = s;
  return s;
}

export function serieIbov(state, hoje) {
  const pts = (state.cotacoesHist || {}).IBOV;
  const ds = pts ? Object.keys(pts).sort() : [];
  return (iso) => {
    if (ds.length) {
      const i = busca(ds, iso);
      if (i >= 0 && diasCorridos(ds[i], iso) <= 31) return pts[ds[i]];
    }
    if (iso >= hoje && state.cotacoes['^BVSP']?.preco) return state.cotacoes['^BVSP'].preco;
    const snaps = Object.keys(state.snapshots || {}).sort();
    const j = busca(snaps, iso);
    if (j >= 0 && diasCorridos(snaps[j], iso) <= 10 && state.snapshots[snaps[j]].ibov) return state.snapshots[snaps[j]].ibov;
    return null;
  };
}

/** Preço real do ativo numa data: série real → cotação atual → última operação (estimado) */
function criarPrecoEm(state, hoje) {
  const opsPorTicker = {};
  for (const o of state.operacoes) if (o.tipo === 'compra' || o.tipo === 'venda') (opsPorTicker[o.ticker] ||= []).push(o);
  Object.values(opsPorTicker).forEach((l) => l.sort((a, b) => (a.data < b.data ? -1 : 1)));
  return (t, iso) => {
    if (iso >= hoje && state.cotacoes[t]?.preco) return { p: state.cotacoes[t].preco, est: false };
    const s = seriesAtivo(state, t, hoje);
    if (s) {
      const i = busca(s.ds, iso);
      if (i >= 0 && diasCorridos(s.ds[i], iso) <= 31) return { p: s.real[i], est: false };
    }
    if (state.cotacoes[t]?.preco && diasCorridos(iso, hoje) <= 5) return { p: state.cotacoes[t].preco, est: false };
    const ops = opsPorTicker[t] || [];
    let ult = null;
    for (const o of ops) { if (o.data <= iso) ult = o; else break; }
    // ajusta o preço da operação por desdobramentos ocorridos entre a operação e a data
    if (ult) return { p: ult.preco / fatorDepois(splitsDe(state, t).filter((x) => x.data <= iso), ult.data), est: true };
    return { p: 0, est: true };
  };
}

// ---------------------------------------------------------------- Painel: valor, fluxo e renda em cada data de avaliação
let cache = { chave: null, valor: null };

/**
 * Datas de avaliação = todos os dias com compra, venda, aplicação, resgate ou provento + fim de cada mês + hoje.
 * Para cada item (ativo ou título de renda fixa), em cada data e: V (valor após os fluxos do dia), F (aportes − retiradas no dia),
 * I (proventos líquidos pagos no dia). O retorno do trecho (e−1, e] é (V[e] − F[e] + I[e]) / V[e−1] − 1 — TWR exato.
 */
export function painel(state, hoje) {
  const chave = `${state.rev}|${hoje}|${state.updatedAt}`;
  if (cache.chave === chave) return cache.valor;
  const datas = [...state.operacoes.map((o) => o.data), ...state.rendaFixa.map((r) => r.dataAplicacao)].filter((d) => d <= hoje).sort();
  if (!datas.length) { cache = { chave, valor: null }; return null; }
  const meses = mesesEntre(mesOf(datas[0]), mesOf(hoje));
  const fimMes = (ym) => { const f = ultimoDiaMes(ym); return f > hoje ? hoje : f; };
  const precoEm = criarPrecoEm(state, hoje);
  const provs = calcularProventos(state).filter((p) => (p.dataPag || p.dataCom) <= hoje);

  const setDatas = new Set(meses.map(fimMes));
  state.operacoes.forEach((o) => { if (o.data <= hoje) setDatas.add(o.data); });
  provs.forEach((p) => setDatas.add(p.dataPag || p.dataCom));
  const rfAval = {};
  for (const rf of state.rendaFixa) {
    if (rf.dataAplicacao > hoje) continue;
    setDatas.add(rf.dataAplicacao);
    (rf.resgates || []).forEach((r) => { if (r.data <= hoje) setDatas.add(r.data); });
  }
  const E = [...setDatas].filter((d) => d >= datas[0]).sort();
  const nE = E.length;
  const idx = new Map(E.map((d, i) => [d, i]));
  const itens = {};

  // ---- renda variável
  const ops = state.operacoes.filter((o) => o.data <= hoje).slice()
    .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : (a.criadoEm || '') < (b.criadoEm || '') ? -1 : 1));
  for (const t of [...new Set(ops.map((o) => o.ticker))]) {
    const lista = ops.filter((o) => o.ticker === t);
    const V = new Float64Array(nE), F = new Float64Array(nE), I = new Float64Array(nE), EST = new Uint8Array(nE);
    for (const p of provs) if (p.ticker === t) { const i = idx.get(p.dataPag || p.dataCom); if (i != null) I[i] += p.liquido; }
    const RT = new Float64Array(nE), RP = new Float64Array(nE), TEM = new Uint8Array(nE);
    const se = seriesAtivo(state, t, hoje);
    const idxSerie = (iso) => { if (!se) return -1; const i = busca(se.ds, iso); return i >= 0 && diasCorridos(se.ds[i], iso) <= 31 ? i : -1; };
    let qtd = 0, k = 0;
    for (let e = 0; e < nE; e++) {
      // retorno do trecho (e−1, e] pela série do ativo (preço e retorno total, já com proventos)
      if (e > 0 && se) {
        const a = idxSerie(E[e - 1]), b = idxSerie(E[e]);
        if (a >= 0 && b >= 0) { RT[e] = se.total[b] / se.total[a] - 1; RP[e] = se.porCota[b] / se.porCota[a] - 1; TEM[e] = 1; }
      }
      while (k < lista.length && lista[k].data <= E[e]) {
        const o = lista[k++];
        const taxas = Number(o.taxas) || 0;
        if (o.tipo === 'compra') { qtd += o.qtd; F[e] += o.qtd * o.preco + taxas; }
        else if (o.tipo === 'venda') { qtd -= o.qtd; F[e] -= o.qtd * o.preco - taxas; }
        else if (o.tipo === 'desdobramento') qtd *= Number(o.fator) || 1;
        else { qtd += o.qtd; TEM[e] = 0; } // bonificação: ações sem desembolso (trecho avaliado pelo valor da posição)
        if (qtd < 1e-9) qtd = 0;
      }
      if (qtd > 0) { const pr = precoEm(t, E[e]); V[e] = qtd * pr.p; EST[e] = pr.est ? 1 : 0; }
    }
    itens[`t:${t}`] = { chave: `t:${t}`, ticker: t, V, F, I, EST, RT, RP, TEM };
  }
  // ---- renda fixa (valor líquido de IR)
  for (const rf of state.rendaFixa) {
    if (rf.dataAplicacao > hoje) continue;
    const V = new Float64Array(nE), F = new Float64Array(nE), I = new Float64Array(nE), EST = new Uint8Array(nE);
    const avFinal = avaliarRF(state, rf, hoje);
    const iA = idx.get(rf.dataAplicacao);
    if (iA != null) F[iA] += Number(rf.valorAplicado) || 0;
    for (const r of avFinal.resgates) { const i = idx.get(r.data); if (i != null) F[i] -= r.liquido; }
    for (let e = 0; e < nE; e++) if (E[e] >= rf.dataAplicacao) V[e] = avaliarRF(state, rf, E[e]).valorLiquido;
    itens[`rf:${rf.id}`] = { chave: `rf:${rf.id}`, rfId: rf.id, V, F, I, EST };
  }
  const valor = { E, meses, itens, precoEm, ibov: serieIbov(state, hoje), fimMes };
  cache = { chave, valor };
  return valor;
}

// ---------------------------------------------------------------- Séries mensais de um conjunto de itens
export function serie(pn, chaves) {
  if (!pn) return [];
  const its = chaves.map((c) => pn.itens[c]).filter(Boolean);
  if (!its.length) return [];
  const { E } = pn;
  const n = E.length;
  const porMes = new Map();
  let fluxoAcum = 0;
  for (let e = 0; e < n; e++) {
    const ym = mesOf(E[e]);
    let base = 0, gT = 0, gV = 0, vFim = 0, F = 0, I = 0, est = false, vIni = 0;
    for (const it of its) {
      const v0 = e > 0 ? it.V[e - 1] : 0;
      vIni += v0;
      vFim += it.V[e]; F += it.F[e]; I += it.I[e]; est = est || !!it.EST[e];
      if (v0 > 0.01) {
        base += v0;
        if (it.TEM && it.TEM[e]) { gT += v0 * it.RT[e]; gV += v0 * it.RP[e]; }
        else { gV += it.V[e] - it.F[e] - v0; gT += it.V[e] - it.F[e] - v0 + it.I[e]; }
      }
    }
    let m = porMes.get(ym);
    if (!m) { m = { ym, vIni, vFim: 0, fluxo: 0, renda: 0, ganhoVar: 0, ganhoTot: 0, fV: 1, fT: 1, est: false, ativo: false }; porMes.set(ym, m); }
    if (base > 0.01) { m.fV *= 1 + gV / base; m.fT *= 1 + gT / base; }
    m.ganhoVar += gV; m.ganhoTot += gT; m.fluxo += F; m.renda += I;
    if (vFim > 0.01 || F || I || vIni > 0.01) m.ativo = true;
    if (est) m.est = true;
    fluxoAcum += F;
    m.vFim = vFim;
    m.aplicado = fluxoAcum;
  }
  return [...porMes.values()].filter((m) => m.ativo).map((m) => ({ ...m, retVar: m.fV - 1, retTot: m.fT - 1 }));
}

export function acumulado(s) {
  let fV = 1, fT = 1, gV = 0, gT = 0, est = false;
  for (const m of s) { fV *= 1 + m.retVar; fT *= 1 + m.retTot; gV += m.ganhoVar; gT += m.ganhoTot; est = est || m.est; }
  return { twrVar: fV - 1, twrTot: fT - 1, ganhoVar: gV, ganhoTot: gT, est, desde: s[0]?.ym || null };
}

export function anoAno(state, pn, s, hoje) {
  const anos = {};
  for (const m of s) (anos[m.ym.slice(0, 4)] ||= []).push(m);
  return Object.entries(anos).map(([ano, ms]) => {
    const a = acumulado(ms);
    let cdi = 1, temCdi = false;
    for (const m of ms) { const c = cdiMes(state, m.ym, hoje); if (c != null) { cdi *= 1 + c; temCdi = true; } }
    const i0 = pn.ibov(addDias(`${ms[0].ym}-01`, -1)), i1 = pn.ibov(pn.fimMes(ms[ms.length - 1].ym));
    return { ano, ...a, cdi: temCdi ? cdi - 1 : null, ibov: i0 && i1 ? i1 / i0 - 1 : null, meses: ms.length };
  }).sort((a, b) => (a.ano < b.ano ? 1 : -1));
}

/** TWR acumulado de cada item (usado na tela do ativo como informação complementar) */
export function rentabilidadePorAtivo(pn) {
  const r = {};
  if (!pn) return r;
  for (const it of Object.values(pn.itens)) r[it.chave] = acumulado(serie(pn, [it.chave]));
  return r;
}

// ---------------------------------------------------------------- Por cota (tela do ativo e simulador)
function amostraMensal(s, hoje) {
  const out = {};
  for (let i = 0; i < s.ds.length; i++) out[mesOf(s.ds[i])] = i; // último índice de cada mês
  return out;
}

export function fechamentosMensais(state, ticker, hoje) {
  const s = seriesAtivo(state, ticker, hoje);
  const out = {};
  if (!s) { if (state.cotacoes[ticker]?.preco) out[mesOf(hoje)] = state.cotacoes[ticker].preco; return out; }
  const m = amostraMensal(s, hoje);
  for (const [ym, i] of Object.entries(m)) out[ym] = s.porCota[i];
  return out;
}

/** Retorno mensal por cota: variação do preço (ajustado por desdobramentos) e retorno total (com proventos) */
export function retornosPorCota(state, ticker, hoje) {
  const s = seriesAtivo(state, ticker, hoje);
  if (!s) return [];
  const m = amostraMensal(s, hoje);
  const ms = Object.keys(m).sort();
  const out = [];
  for (let k = 1; k < ms.length; k++) {
    const a = m[ms[k - 1]], b = m[ms[k]];
    out.push({ ym: ms[k], preco: s.porCota[b], var: s.porCota[b] / s.porCota[a] - 1, tot: s.total[b] / s.total[a] - 1 });
  }
  return out;
}

/** Simulador: valor investido há N meses no ativo (com proventos reinvestidos), no CDI e no Ibovespa */
export function simular(state, ticker, valor, meses, hoje) {
  const s = seriesAtivo(state, ticker, hoje);
  if (!s || s.ds.length < 2) return { erro: `Sem cotação histórica de ${ticker}. Importe em Mais → Importar dados → Cotação histórica.` };
  const m = amostraMensal(s, hoje);
  const todos = Object.keys(m).sort();
  const fimYm = mesOf(hoje);
  const iniDesejado = (() => { const d = toDate(`${fimYm}-01`); d.setMonth(d.getMonth() - meses); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })();
  const ini = todos.find((x) => x >= iniDesejado) || todos[0];
  const aviso = ini > iniDesejado ? `O histórico de ${ticker} começa em ${ini.split('-').reverse().join('/')}; a simulação parte daí.` : null;
  const ibov = serieIbov(state, hoje);
  const ibIni = ibov(s.ds[m[ini]]);
  const t0 = s.total[m[ini]];
  let vCdi = valor, iUlt = m[ini];
  const pontos = [{ ym: ini, ativo: valor, cdi: valor, ibov: ibIni ? valor : null }];
  for (const ym of mesesEntre(ini, fimYm).slice(1)) {
    if (m[ym] != null) iUlt = m[ym];
    vCdi *= 1 + (cdiMes(state, ym, hoje) || 0);
    const fimM = ultimoDiaMes(ym) > hoje ? hoje : ultimoDiaMes(ym);
    const ib = ibov(fimM);
    pontos.push({ ym, ativo: valor * (s.total[iUlt] / t0), cdi: vCdi, ibov: ibIni && ib ? valor * (ib / ibIni) : null });
  }
  const ult = pontos[pontos.length - 1];
  const semCdi = !Object.keys(state.indices.cdi).some((d) => d <= `${ini}-28`);
  return { ini, pontos, final: { ativo: ult.ativo, cdi: ult.cdi, ibov: ult.ibov }, aviso, semCdi, semIbov: !ibIni, ajustado: s.ajustado };
}
