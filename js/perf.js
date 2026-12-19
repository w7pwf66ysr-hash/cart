// Rentabilidade mensal ponderada (Modified Dietz encadeado = TWR), ano a ano e benchmarks
import { mesOf, mesesEntre, ultimoDiaMes, addDias, diasCorridos, toDate } from './util.js';
import { calcularProventos, avaliarRF, cdiMes } from './calc.js';

let cache = { chave: null, valor: null };

// ---------------------------------------------------------------- Preços
function indicePrecos(state) {
  const idx = {};
  for (const [t, pts] of Object.entries(state.cotacoesHist || {})) {
    const ds = Object.keys(pts).sort();
    idx[t] = { ds, pts };
  }
  return idx;
}
function busca(ds, iso) { // último índice com ds[i] <= iso
  let lo = 0, hi = ds.length - 1, r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (ds[m] <= iso) { r = m; lo = m + 1; } else hi = m - 1; }
  return r;
}

/** Cria a função de preço: histórico importado → cotação atual (para hoje) → último preço de operação (estimado) */
function criarPrecoEm(state, hoje, idx) {
  const opsPorTicker = {};
  for (const o of state.operacoes) if (o.tipo !== 'bonificacao') (opsPorTicker[o.ticker] ||= []).push(o);
  Object.values(opsPorTicker).forEach((l) => l.sort((a, b) => (a.data < b.data ? -1 : 1)));
  return (t, iso) => {
    if (iso >= hoje && state.cotacoes[t]?.preco) return { p: state.cotacoes[t].preco, est: false };
    const h = idx[t];
    if (h) {
      const i = busca(h.ds, iso);
      if (i >= 0 && diasCorridos(h.ds[i], iso) <= 31) return { p: h.pts[h.ds[i]], est: false };
    }
    if (state.cotacoes[t]?.preco && diasCorridos(iso, hoje) <= 5) return { p: state.cotacoes[t].preco, est: false };
    const ops = opsPorTicker[t] || [];
    let ult = null;
    for (const o of ops) { if (o.data <= iso) ult = o; else break; }
    if (ult) return { p: ult.preco, est: true };
    return { p: 0, est: true };
  };
}

export function serieIbov(state, hoje) {
  const idx = indicePrecos(state);
  const h = idx.IBOV;
  return (iso) => {
    if (h) {
      const i = busca(h.ds, iso);
      if (i >= 0 && diasCorridos(h.ds[i], iso) <= 31) return h.pts[h.ds[i]];
    }
    if (iso >= hoje && state.cotacoes['^BVSP']?.preco) return state.cotacoes['^BVSP'].preco;
    const snaps = Object.keys(state.snapshots || {}).sort();
    const j = busca(snaps, iso);
    if (j >= 0 && diasCorridos(snaps[j], iso) <= 10 && state.snapshots[snaps[j]].ibov) return state.snapshots[snaps[j]].ibov;
    return null;
  };
}

// ---------------------------------------------------------------- Painel mensal
/**
 * Para cada ativo e cada título de renda fixa, por mês:
 * vIni (valor no fim do mês anterior), vFim, fluxo (aportes − retiradas), fluxoW (fluxo ponderado pelos dias), renda (proventos líquidos), est (preço estimado)
 */
export function painel(state, hoje) {
  const chave = `${state.rev}|${hoje}|${state.updatedAt}`;
  if (cache.chave === chave) return cache.valor;
  const datas = [...state.operacoes.map((o) => o.data), ...state.rendaFixa.map((r) => r.dataAplicacao)].sort();
  if (!datas.length) { cache = { chave, valor: null }; return null; }
  const meses = mesesEntre(mesOf(datas[0]), mesOf(hoje));
  const fimMes = (ym) => { const f = ultimoDiaMes(ym); return f > hoje ? hoje : f; };
  const idx = indicePrecos(state);
  const precoEm = criarPrecoEm(state, hoje, idx);
  const provs = calcularProventos(state).filter((p) => (p.dataPag || p.dataCom) <= hoje);

  const itens = {};
  // ---- renda variável
  const ops = state.operacoes.slice().sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : (a.criadoEm || '') < (b.criadoEm || '') ? -1 : 1));
  const tickers = [...new Set(ops.map((o) => o.ticker))];
  for (const t of tickers) {
    const lista = ops.filter((o) => o.ticker === t);
    const rend = provs.filter((p) => p.ticker === t);
    let qtd = 0, k = 0, vAnt = 0;
    const porMes = {};
    let iniMes = addDias(`${meses[0]}-01`, -1);
    for (const ym of meses) {
      const fim = fimMes(ym);
      const dias = Math.max(1, diasCorridos(iniMes, fim));
      let fluxo = 0, fluxoW = 0;
      while (k < lista.length && lista[k].data <= fim) {
        const o = lista[k++];
        const taxas = Number(o.taxas) || 0;
        let f = 0;
        if (o.tipo === 'compra') { qtd += o.qtd; f = o.qtd * o.preco + taxas; }
        else if (o.tipo === 'venda') { qtd -= o.qtd; f = -(o.qtd * o.preco - taxas); }
        else qtd += o.qtd; // bonificação: sem fluxo de caixa
        if (qtd < 1e-9) qtd = 0;
        fluxo += f;
        fluxoW += f * (diasCorridos(o.data, fim) / dias);
      }
      const renda = rend.filter((p) => mesOf(p.dataPag || p.dataCom) === ym).reduce((s, p) => s + p.liquido, 0);
      const pr = qtd > 0 ? precoEm(t, fim) : { p: 0, est: false };
      const vFim = qtd * pr.p;
      if (vAnt || vFim || fluxo || renda) porMes[ym] = { vIni: vAnt, vFim, fluxo, fluxoW, renda, est: pr.est };
      vAnt = vFim;
      iniMes = fim;
    }
    itens[`t:${t}`] = { chave: `t:${t}`, ticker: t, porMes };
  }
  // ---- renda fixa (valores líquidos de IR)
  for (const rf of state.rendaFixa) {
    const porMes = {};
    let vAnt = 0;
    let iniMes = addDias(`${meses[0]}-01`, -1);
    for (const ym of meses) {
      const fim = fimMes(ym);
      const dias = Math.max(1, diasCorridos(iniMes, fim));
      let fluxo = 0, fluxoW = 0, vFim = 0;
      if (rf.dataAplicacao <= fim) {
        const av = avaliarRF(state, rf, fim);
        vFim = av.valorLiquido;
        if (mesOf(rf.dataAplicacao) === ym) { fluxo += rf.valorAplicado; fluxoW += rf.valorAplicado * (diasCorridos(rf.dataAplicacao, fim) / dias); }
        for (const r of av.resgates.filter((x) => mesOf(x.data) === ym)) { fluxo -= r.liquido; fluxoW -= r.liquido * (diasCorridos(r.data, fim) / dias); }
      }
      if (vAnt || vFim || fluxo) porMes[ym] = { vIni: vAnt, vFim, fluxo, fluxoW, renda: 0, est: false };
      vAnt = vFim;
      iniMes = fim;
    }
    itens[`rf:${rf.id}`] = { chave: `rf:${rf.id}`, rfId: rf.id, porMes };
  }
  const valor = { meses, itens, precoEm, ibov: serieIbov(state, hoje), fimMes };
  cache = { chave, valor };
  return valor;
}

// ---------------------------------------------------------------- Séries agregadas
/** Soma os itens escolhidos mês a mês e calcula os retornos (variação = sem proventos; total = com proventos) */
export function serie(pn, chaves) {
  if (!pn) return [];
  const out = [];
  for (const ym of pn.meses) {
    let vIni = 0, vFim = 0, fluxo = 0, fluxoW = 0, renda = 0, est = false, tem = false;
    for (const c of chaves) {
      const m = pn.itens[c]?.porMes[ym];
      if (!m) continue;
      tem = true;
      vIni += m.vIni; vFim += m.vFim; fluxo += m.fluxo; fluxoW += m.fluxoW; renda += m.renda; est = est || m.est;
    }
    if (!tem) continue;
    const base = vIni + fluxoW;
    const ganhoVar = vFim - vIni - fluxo;
    const ganhoTot = ganhoVar + renda;
    out.push({ ym, vIni, vFim, fluxo, renda, ganhoVar, ganhoTot, retVar: base > 0.01 ? ganhoVar / base : 0, retTot: base > 0.01 ? ganhoTot / base : 0, est });
  }
  return out;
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
    const ini = addDias(`${ms[0].ym}-01`, -1);
    const fim = pn.fimMes(ms[ms.length - 1].ym);
    const i0 = pn.ibov(ini), i1 = pn.ibov(fim);
    return { ano, ...a, cdi: temCdi ? cdi - 1 : null, ibov: i0 && i1 ? i1 / i0 - 1 : null, meses: ms.length };
  }).sort((a, b) => (a.ano < b.ano ? 1 : -1));
}

/** Rentabilidade acumulada (TWR com proventos) de cada ativo desde a 1ª compra */
export function rentabilidadePorAtivo(pn) {
  const r = {};
  if (!pn) return r;
  for (const it of Object.values(pn.itens)) r[it.chave] = acumulado(serie(pn, [it.chave]));
  return r;
}

// ---------------------------------------------------------------- Por cota (detalhe do ativo e simulador)
function divPorCotaMes(state, ticker) {
  const m = {};
  const vistos = new Set();
  const add = (data, valor, tipo) => {
    if (!data || !(valor > 0)) return;
    const k = `${data}|${Math.round(valor * 1e6)}|${tipo}`;
    if (vistos.has(k)) return;
    vistos.add(k);
    const ym = mesOf(data);
    const o = (m[ym] ||= { div: 0, bonif: 0 });
    if (tipo === 'bonificacao') o.bonif += valor; else o.div += valor;
  };
  for (const b of state.baseDividendos) if (b.ticker === ticker) add(b.dataPag || b.dataCom, b.valor, b.tipo || 'dividendo');
  for (const p of state.proventos) if (p.ticker === ticker && p.modo === 'porCota') add(p.dataPag || p.dataCom, Number(p.valorPorCota), p.tipo);
  return m;
}

/** Fechamentos mensais do ativo (histórico importado + cotação atual) */
export function fechamentosMensais(state, ticker, hoje) {
  const h = (state.cotacoesHist || {})[ticker];
  const out = {};
  if (h) for (const d of Object.keys(h).sort()) out[mesOf(d)] = h[d];
  if (state.cotacoes[ticker]?.preco) out[mesOf(hoje)] = state.cotacoes[ticker].preco;
  return out;
}

/** Retorno mensal por cota: variação de preço e retorno total (preço + proventos por cota) */
export function retornosPorCota(state, ticker, hoje) {
  const f = fechamentosMensais(state, ticker, hoje);
  const div = divPorCotaMes(state, ticker);
  const ms = Object.keys(f).sort();
  const out = [];
  for (let i = 1; i < ms.length; i++) {
    const p0 = f[ms[i - 1]], p1 = f[ms[i]];
    const d = div[ms[i]] || { div: 0, bonif: 0 };
    out.push({ ym: ms[i], preco: p1, var: p1 / p0 - 1, tot: (p1 * (1 + d.bonif) + d.div) / p0 - 1, div: d.div });
  }
  return out;
}

/**
 * Simulador: valor investido há N meses no ativo (reinvestindo proventos e bonificações), no CDI e no Ibovespa.
 */
export function simular(state, ticker, valor, meses, hoje) {
  const f = fechamentosMensais(state, ticker, hoje);
  const div = divPorCotaMes(state, ticker);
  const todos = Object.keys(f).sort();
  if (todos.length < 2) return { erro: `Sem cotação histórica de ${ticker}. Importe em Mais → Importar dados → Cotação histórica.` };
  const fimYm = mesOf(hoje);
  const iniDesejado = (() => { const d = toDate(`${fimYm}-01`); d.setMonth(d.getMonth() - meses); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })();
  const ini = todos.find((m) => m >= iniDesejado) || todos[0];
  const aviso = ini > iniDesejado ? `O histórico de ${ticker} começa em ${ini.split('-').reverse().join('/')}; a simulação parte daí.` : null;
  const ibov = serieIbov(state, hoje);
  const ibIni = ibov(ultimoDiaMes(ini));
  let cotas = valor / f[ini];
  let vCdi = valor;
  let ultimoPreco = f[ini];
  const pontos = [{ ym: ini, ativo: valor, cdi: valor, ibov: ibIni ? valor : null }];
  for (const ym of mesesEntre(ini, fimYm).slice(1)) {
    const p = f[ym] ?? ultimoPreco;
    ultimoPreco = p;
    const d = div[ym];
    if (d) { cotas *= 1 + d.bonif; cotas += (cotas * d.div) / p; }
    const c = cdiMes(state, ym, hoje);
    vCdi *= 1 + (c || 0);
    const fimM = ultimoDiaMes(ym) > hoje ? hoje : ultimoDiaMes(ym);
    const ib = ibov(fimM);
    pontos.push({ ym, ativo: cotas * p, cdi: vCdi, ibov: ibIni && ib ? valor * (ib / ibIni) : null });
  }
  const ult = pontos[pontos.length - 1];
  const semCdi = !Object.keys(state.indices.cdi).some((d) => d <= `${ini}-28`);
  return { ini, pontos, final: { ativo: ult.ativo, cdi: ult.cdi, ibov: ult.ibov }, aviso, semCdi, semIbov: !ibIni };
}
