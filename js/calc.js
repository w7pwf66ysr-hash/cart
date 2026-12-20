// Cálculos financeiros (funções puras sobre o estado)
import { toDate, isoOf, mesOf, diasCorridos, diasUteisSemana, ultimoDiaMes, mesesEntre, addDias } from './util.js';

export const TIPOS_ATIVO = { acao: 'Ação', fii: 'FII', etf: 'ETF' };
export const TIPOS_PROVENTO = { dividendo: 'Dividendo', jcp: 'JCP', rendimento: 'Rendimento (FII)', rendTrib: 'Rend. tributável', outro: 'Outro' };
export const TIPOS_BASE = { ...TIPOS_PROVENTO, bonificacao: 'Bonificação' };
export const TIPOS_OPERACAO = { compra: 'Compra', venda: 'Venda', bonificacao: 'Bonificação', desdobramento: 'Desdobramento/grupamento' };
/** Converte o texto da coluna "Tipo" da planilha no código interno */
export function mapTipoProvento(txt, tickerTipo = null) {
  const t = String(txt || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (!t) return tickerTipo === 'fii' ? 'rendimento' : 'dividendo';
  if (t.includes('bonif')) return 'bonificacao';
  if (t.includes('jscp') || t.includes('jcp') || t.includes('juros')) return 'jcp';
  if (t.includes('trib')) return 'rendTrib';
  if (t.includes('rend')) return 'rendimento';
  if (t.includes('divid')) return 'dividendo';
  return 'outro';
}
export const INDEXADORES = { pos: 'Pós-fixado (% do CDI)', pre: 'Prefixado', ipca: 'IPCA +' };

const opOrd = (a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : (a.criadoEm || '') < (b.criadoEm || '') ? -1 : 1);

// ---------------------------------------------------------------- Posições
/** Processa as operações (até `ate`, inclusivo) e devolve posição por ticker */
export function posicoes(state, ate = null) {
  const pos = {};
  const ops = state.operacoes.filter((o) => !ate || o.data <= ate).slice().sort(opOrd);
  for (const o of ops) {
    const t = o.ticker;
    const p = (pos[t] ||= { ticker: t, tipo: state.ativos[t]?.tipo || 'acao', qtd: 0, custo: 0, pm: 0, lucroRealizado: 0, vendas: [], compras: 0 });
    const taxas = Number(o.taxas) || 0;
    if (o.tipo === 'desdobramento') { // desdobramento (fator > 1) ou grupamento (fator < 1): muda quantidade, mantém custo
      const f = Number(o.fator) || 1;
      p.qtd = p.qtd * f;
      p.pm = p.qtd > 0 ? p.custo / p.qtd : 0;
      continue;
    }
    if (o.tipo === 'compra' || o.tipo === 'bonificacao') {
      if (o.tipo === 'compra') { p.primeiraCompra ||= o.data; p.ultimaCompra = o.data; }
      p.aplicadoTotal = (p.aplicadoTotal || 0) + o.qtd * o.preco + taxas;
      p.custo += o.qtd * o.preco + taxas;
      p.qtd += o.qtd;
      p.compras += o.qtd * o.preco + taxas;
      p.pm = p.qtd > 0 ? p.custo / p.qtd : 0;
    } else {
      const q = Math.min(o.qtd, p.qtd);
      const custoBaixa = p.pm * q;
      const valorBruto = o.qtd * o.preco;
      const lucro = valorBruto - taxas - custoBaixa;
      p.custo -= custoBaixa;
      p.qtd -= q;
      if (p.qtd <= 1e-9) { p.qtd = 0; p.custo = 0; }
      p.lucroRealizado += lucro;
      p.vendas.push({ id: o.id, data: o.data, ticker: t, tipo: p.tipo, qtd: o.qtd, valorBruto, taxas, custo: custoBaixa, lucro });
    }
  }
  return pos;
}

export const qtdNaData = (state, ticker, data) => posicoes(state, data)[ticker]?.qtd || 0;

// ---------------------------------------------------------------- Índices (CDI / IPCA)
let cacheCdi = { chave: null, dias: [], idx: new Map() };
function cdiOrdenado(state) {
  const chave = state.indices.atualizadoEm + ':' + Object.keys(state.indices.cdi).length;
  if (cacheCdi.chave !== chave) {
    const dias = Object.keys(state.indices.cdi).sort();
    cacheCdi = { chave, dias, idx: new Map(dias.map((d, i) => [d, i])) };
  }
  return cacheCdi;
}

const cdiReservaDia = (state) => Math.pow(1 + (state.config.cdiReservaAnual || 0), 1 / 252) - 1;

/** Lista de [data, taxaDiaria] para dias úteis em [ini, fim) */
function diasCdi(state, ini, fim) {
  const { dias } = cdiOrdenado(state);
  const out = [];
  let ultimoValor = null;
  let ultimaData = null;
  for (const d of dias) {
    if (d >= fim) break;
    ultimoValor = state.indices.cdi[d] / 100;
    ultimaData = d;
    if (d >= ini) out.push([d, ultimoValor]);
  }
  // dias após o último CDI publicado: usa o último valor conhecido (ou reserva)
  const taxa = ultimoValor ?? cdiReservaDia(state);
  const ultimoGeral = dias.length ? dias[dias.length - 1] : null;
  const base = ultimoGeral && ultimoGeral >= ini ? ultimoGeral : addDias(ini, -1);
  if (base < fim) {
    const extra = diasUteisSemana(base, addDias(fim, -1));
    for (let i = 0; i < extra; i++) out.push([null, taxa]);
  }
  return out;
}

export const diasUteis = (state, ini, fim) => diasCdi(state, ini, fim).length;

export function fatorCdi(state, ini, fim, pct = 1) {
  let f = 1;
  for (const [, t] of diasCdi(state, ini, fim)) f *= 1 + t * pct;
  return f;
}

function ipcaMes(state, ym) {
  if (state.indices.ipca[ym] != null) return state.indices.ipca[ym] / 100;
  const meses = Object.keys(state.indices.ipca).filter((m) => m <= ym).sort();
  if (meses.length) return state.indices.ipca[meses[meses.length - 1]] / 100; // último IPCA conhecido
  return state.config.ipcaReservaMensal || 0;
}

function fatorIpca(state, ini, fim) {
  if (fim <= ini) return 1;
  let f = 1;
  for (const ym of mesesEntre(mesOf(ini), mesOf(addDias(fim, -1)))) {
    const inicioMes = `${ym}-01`;
    const fimMes = addDias(ultimoDiaMes(ym), 1);
    const a = ini > inicioMes ? ini : inicioMes;
    const b = fim < fimMes ? fim : fimMes;
    const frac = diasCorridos(a, b) / diasCorridos(inicioMes, fimMes);
    f *= Math.pow(1 + ipcaMes(state, ym), frac);
  }
  return f;
}

export function fatorRF(state, rf, ini, fim) {
  if (fim <= ini) return 1;
  const taxa = (Number(rf.taxa) || 0) / 100;
  if (rf.indexador === 'pos') return fatorCdi(state, ini, fim, taxa);
  const du = diasUteis(state, ini, fim);
  const fixo = Math.pow(1 + taxa, du / 252);
  if (rf.indexador === 'pre') return fixo;
  return fixo * fatorIpca(state, ini, fim);
}

export function aliquotaRF(cfg, dias) {
  for (const faixa of cfg.aliquotas.rfTabela) if (faixa.ate == null || dias <= faixa.ate) return faixa.aliq;
  return 0.15;
}

/** Avalia um título de renda fixa na data `hoje`, considerando resgates parciais */
export function avaliarRF(state, rf, hoje) {
  const cfg = state.config;
  const fimCalc = rf.vencimento && rf.vencimento < hoje ? rf.vencimento : hoje;
  const ini = rf.dataAplicacao;
  let principal = Number(rf.valorAplicado) || 0;
  let q = 1;
  const resgates = [];
  for (const r of (rf.resgates || []).filter((r) => r.data <= hoje).slice().sort((a, b) => (a.data < b.data ? -1 : 1))) {
    const d = r.data > fimCalc ? fimCalc : r.data;
    const Vd = rf.valorAplicado * fatorRF(state, rf, ini, d) * q;
    const f = Vd > 0 ? Math.min(1, r.valor / Vd) : 1;
    const principalBaixado = principal * f;
    const rendimento = r.valor - principalBaixado;
    const dias = diasCorridos(ini, r.data);
    const aliq = aliquotaRF(cfg, dias);
    const ir = Math.max(0, rendimento) * aliq;
    resgates.push({ ...r, principalBaixado, rendimento, aliquota: aliq, ir, liquido: r.valor - ir });
    principal -= principalBaixado;
    q *= 1 - f;
  }
  const valorBruto = rf.valorAplicado * fatorRF(state, rf, ini, fimCalc) * q;
  const rendimentoBruto = valorBruto - principal;
  const dias = diasCorridos(ini, hoje);
  const aliquota = aliquotaRF(cfg, dias);
  const ir = Math.max(0, rendimentoBruto) * aliquota;
  return {
    valorBruto, principal, rendimentoBruto, aliquota, ir,
    valorLiquido: valorBruto - ir,
    rendimentoLiquido: rendimentoBruto - ir,
    dias, vencido: !!(rf.vencimento && rf.vencimento <= hoje),
    resgates,
    realizadoLiquido: resgates.reduce((s, r) => s + r.rendimento - r.ir, 0),
  };
}

// ---------------------------------------------------------------- Proventos
const raizEmpresa = (t) => t.slice(0, 4);

/** Calcula bruto, IR e líquido de todos os proventos */
// ---- Proventos calculados a partir da base de dividendos (valor bruto por cota × quantidade na data COM)
function linhaDoTempoQtd(state) {
  const por = {};
  const ops = state.operacoes.slice().sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : (a.criadoEm || '') < (b.criadoEm || '') ? -1 : 1));
  for (const o of ops) {
    const l = (por[o.ticker] ||= { datas: [], qtds: [], q: 0 });
    if (o.tipo === 'desdobramento') l.q *= Number(o.fator) || 1;
    else l.q += o.tipo === 'venda' ? -o.qtd : o.qtd;
    if (l.q < 1e-9) l.q = 0;
    if (l.datas.length && l.datas[l.datas.length - 1] === o.data) l.qtds[l.qtds.length - 1] = l.q;
    else { l.datas.push(o.data); l.qtds.push(l.q); }
  }
  return (t, iso) => {
    const l = por[t];
    if (!l) return 0;
    let lo = 0, hi = l.datas.length - 1, r = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (l.datas[m] <= iso) { r = m; lo = m + 1; } else hi = m - 1; }
    return r >= 0 ? l.qtds[r] : 0;
  };
}

let cacheDerivados = { chave: null, lista: [], provisionados: [] };
/** Gera os proventos a receber/recebidos pela base: quem tinha a ação no fim da data COM recebe */
export function proventosDaBase(state) {
  const chave = `${state.rev}|${state.updatedAt}|${state.baseDividendos.length}|${state.operacoes.length}|${state.proventos.length}`;
  if (cacheDerivados.chave === chave) return cacheDerivados;
  const qtdEm = linhaDoTempoQtd(state);
  const grupo = (tipo) => (tipo === 'jcp' ? 'jcp' : tipo === 'rendTrib' ? 'rendTrib' : 'div');
  // lançamentos manuais têm prioridade (mesmo ativo, mesma data de pagamento e mesmo grupo de tipo)
  const manuais = new Set(state.proventos.map((p) => `${p.ticker}|${p.dataPag || p.dataCom}|${grupo(p.tipo)}`));
  const lista = [], provisionados = [];
  for (const b of state.baseDividendos) {
    if (b.tipo === 'bonificacao' || !(b.valor > 0)) continue;
    const ref = b.dataCom || b.dataPag;
    if (!ref) continue;
    const qtd = qtdEm(b.ticker, ref);
    if (!(qtd > 0)) continue;
    const tipo = b.tipo === 'dividendo' && state.ativos[b.ticker]?.tipo === 'fii' ? 'rendimento' : (b.tipo || 'dividendo');
    const v = { id: `base:${b.id}`, baseId: b.id, origem: 'base', ticker: b.ticker, tipo, modo: 'porCota', valorPorCota: b.valor, qtd,
      informadoComo: 'bruto', aplicarIR: true, dataCom: b.dataCom || null, dataPag: b.dataPag || null };
    if (manuais.has(`${b.ticker}|${b.dataPag || b.dataCom}|${grupo(tipo)}`)) continue;
    if (!b.dataPag) provisionados.push(v); else lista.push(v);
  }
  cacheDerivados = { chave, lista, provisionados };
  return cacheDerivados;
}

/** Calcula bruto, IR e líquido de todos os proventos (lançados + calculados pela base) */
export function calcularProventos(state, { incluirProvisionados = false } = {}) {
  const cfg = state.config.aliquotas;
  const der = proventosDaBase(state);
  const todos = [...state.proventos, ...der.lista, ...(incluirProvisionados ? der.provisionados : [])];
  // 1ª passada: bruto "base"
  const base = todos.map((p) => {
    const informado = p.modo === 'porCota' ? (Number(p.valorPorCota) || 0) * (Number(p.qtd) || 0) : Number(p.valorTotal) || 0;
    return { p, informado };
  });
  // soma de dividendos por empresa/mês (limite de retenção)
  const somaDiv = {};
  for (const { p, informado } of base) {
    if (p.tipo === 'dividendo') {
      const k = raizEmpresa(p.ticker) + '|' + mesOf(p.dataPag || p.dataCom);
      somaDiv[k] = (somaDiv[k] || 0) + informado;
    }
  }
  return base.map(({ p, informado }) => {
    let aliq = 0;
    if (p.aplicarIR !== false) {
      if (p.tipo === 'jcp') aliq = cfg.jcp;
      else if (p.tipo === 'rendimento') aliq = cfg.rendimentosFii || 0;
      else if (p.tipo === 'rendTrib') aliq = cfg.rendTrib ?? 0.175;
      else if (p.tipo === 'dividendo') {
        const k = raizEmpresa(p.ticker) + '|' + mesOf(p.dataPag || p.dataCom);
        aliq = somaDiv[k] > cfg.dividendosLimite ? cfg.dividendos : 0;
      }
    }
    let bruto, liquido;
    if (p.informadoComo === 'liquido') {
      liquido = informado;
      bruto = aliq < 1 ? liquido / (1 - aliq) : liquido;
    } else {
      bruto = informado;
      liquido = bruto * (1 - aliq);
    }
    return { ...p, bruto, ir: bruto - liquido, liquido, aliquota: aliq };
  });
}

// ---------------------------------------------------------------- DY 12 meses por cota
export function dividendosPorCota12m(state, ticker, hoje) {
  const ini = addDias(hoje, -365);
  const vistos = new Set();
  let soma = 0;
  const add = (dataCom, valor) => {
    if (!dataCom || dataCom < ini || dataCom > hoje) return;
    const k = dataCom + '|' + Math.round(valor * 1e6);
    if (vistos.has(k)) return;
    vistos.add(k);
    soma += valor;
  };
  for (const b of state.baseDividendos) if (b.ticker === ticker && b.tipo !== 'bonificacao') add(b.dataPag || b.dataCom, b.valor);
  for (const p of state.proventos) if (p.ticker === ticker && p.modo === 'porCota') add(p.dataPag || p.dataCom, Number(p.valorPorCota) || 0);
  return soma;
}

// ---------------------------------------------------------------- Resumo da carteira
export function resumo(state, hoje) {
  const pos = posicoes(state);
  const provs = calcularProventos(state);
  const ini12 = addDias(hoje, -365);
  const classes = state.config.classes;
  const nomeClasse = (id) => classes.find((c) => c.id === id)?.nome || '—';
  const nomeSub = (cid, sid) => classes.find((c) => c.id === cid)?.subclasses.find((s) => s.id === sid)?.nome || 'Sem subclasse';

  const ativos = [];
  let lucroRealizadoRV = 0;
  for (const p of Object.values(pos)) {
    lucroRealizadoRV += p.lucroRealizado;
    if (p.qtd <= 0) continue;
    const a = state.ativos[p.ticker] || {};
    const cot = state.cotacoes[p.ticker];
    const preco = cot?.preco ?? p.pm;
    const valor = p.qtd * preco;
    const prov12 = provs.filter((x) => x.ticker === p.ticker && (x.dataPag || x.dataCom) >= ini12 && (x.dataPag || x.dataCom) <= hoje).reduce((s, x) => s + x.liquido, 0);
    const dpc = dividendosPorCota12m(state, p.ticker, hoje);
    const classeId = a.classeId || state.config.classePadrao[p.tipo];
    ativos.push({
      ticker: p.ticker, tipo: a.tipo || p.tipo, nome: a.nome || cot?.nome || '', qtd: p.qtd, pm: p.pm, custo: p.custo,
      preco, semCotacao: !cot, variacaoDia: cot?.variacao ?? null, valor,
      lucro: valor - p.custo, lucroPct: p.custo > 0 ? valor / p.custo - 1 : 0,
      proventos12m: prov12, dy12m: preco > 0 ? dpc / preco : 0, yoc: p.pm > 0 ? dpc / p.pm : 0,
      classeId, subclasseId: a.subclasseId || null,
      classeNome: nomeClasse(classeId), subclasseNome: nomeSub(classeId, a.subclasseId),
      meta: a.meta ?? null,
    });
  }

  const rfs = [];
  let realizadoRF = 0;
  for (const rf of state.rendaFixa) {
    const av = avaliarRF(state, rf, hoje);
    realizadoRF += av.realizadoLiquido;
    if (av.valorBruto <= 0.005) continue;
    const classeId = rf.classeId || state.config.classePadrao.rf;
    rfs.push({ ...rf, av, valor: av.valorLiquido, custo: av.principal, lucro: av.valorLiquido - av.principal,
      classeId, classeNome: nomeClasse(classeId), subclasseNome: nomeSub(classeId, rf.subclasseId) });
  }

  const valorRV = ativos.reduce((s, a) => s + a.valor, 0);
  const custoRV = ativos.reduce((s, a) => s + a.custo, 0);
  const valorRF = rfs.reduce((s, r) => s + r.valor, 0);
  const custoRF = rfs.reduce((s, r) => s + r.custo, 0);
  const patrimonio = valorRV + valorRF;
  const custo = custoRV + custoRF;
  const proventosTotal = provs.filter((x) => (x.dataPag || x.dataCom) <= hoje).reduce((s, x) => s + x.liquido, 0);
  const proventos12m = provs.filter((x) => (x.dataPag || x.dataCom) >= ini12 && (x.dataPag || x.dataCom) <= hoje).reduce((s, x) => s + x.liquido, 0);
  const mesAtual = mesOf(hoje);
  const proventosMes = provs.filter((x) => mesOf(x.dataPag || x.dataCom) === mesAtual).reduce((s, x) => s + x.liquido, 0);
  const realizado = lucroRealizadoRV + realizadoRF;
  const retorno = patrimonio - custo + realizado + proventosTotal;

  const porClasse = {};
  for (const c of classes) porClasse[c.id] = { id: c.id, nome: c.nome, meta: c.meta, valor: 0, subs: {} };
  const addClasse = (cid, subNome, valor) => {
    const c = (porClasse[cid] ||= { id: cid, nome: nomeClasse(cid), meta: 0, valor: 0, subs: {} });
    c.valor += valor;
    c.subs[subNome] = (c.subs[subNome] || 0) + valor;
  };
  ativos.forEach((a) => addClasse(a.classeId, a.subclasseNome, a.valor));
  rfs.forEach((r) => addClasse(r.classeId, r.subclasseNome, r.valor));
  Object.values(porClasse).forEach((c) => { c.pct = patrimonio > 0 ? c.valor / patrimonio : 0; });
  ativos.forEach((a) => { a.pctCarteira = patrimonio > 0 ? a.valor / patrimonio : 0; });
  rfs.forEach((r) => { r.pctCarteira = patrimonio > 0 ? r.valor / patrimonio : 0; });

  return {
    ativos, rfs, valorRV, custoRV, valorRF, custoRF, patrimonio, custo,
    lucroNaoRealizado: patrimonio - custo, lucroRealizadoRV, realizadoRF, realizado,
    proventosTotal, proventos12m, proventosMes, mediaProventos12m: proventos12m / 12,
    yocCarteira: custoRV > 0 ? proventos12m / custoRV : 0,
    retorno, retornoPct: custo > 0 ? retorno / custo : 0,
    porClasse, proventos: provs, posicoes: pos,
  };
}

// ---------------------------------------------------------------- Séries mensais
export function proventosPorMes(provs) {
  const out = {};
  for (const p of provs) {
    const ym = mesOf(p.dataPag || p.dataCom);
    const o = (out[ym] ||= { dividendo: 0, jcp: 0, rendimento: 0, outro: 0, total: 0 });
    o[p.tipo] = (o[p.tipo] || 0) + p.liquido;
    o.total += p.liquido;
  }
  return out;
}

/** Ganho acumulado (sem proventos) a partir dos snapshots: G = patrimônio − custo + realizado */
export function seriesMensais(state, res, hoje) {
  const snaps = Object.keys(state.snapshots).sort();
  const provMes = proventosPorMes(res.proventos.filter((p) => (p.dataPag || p.dataCom) <= hoje));
  const mesesProv = Object.keys(provMes);
  const primeiro = [snaps[0] ? mesOf(snaps[0]) : null, mesesProv.sort()[0]].filter(Boolean).sort()[0];
  if (!primeiro) return [];
  const G = (s) => s.patrimonio - s.custo + (s.realizado || 0);
  const ultimoSnapAte = (iso) => {
    let r = null;
    for (const d of snaps) { if (d <= iso) r = d; else break; }
    return r;
  };
  const out = [];
  for (const ym of mesesEntre(primeiro, mesOf(hoje))) {
    const fim = ultimoSnapAte(ultimoDiaMes(ym));
    const fimSnap = fim && mesOf(fim) === ym ? state.snapshots[fim] : null;
    let baseKey = ultimoSnapAte(addDias(`${ym}-01`, -1));
    if (!baseKey) baseKey = snaps.find((d) => mesOf(d) === ym) || null;
    const baseSnap = baseKey ? state.snapshots[baseKey] : null;
    const valorizacao = fimSnap && baseSnap ? G(fimSnap) - G(baseSnap) : null;
    const prov = provMes[ym]?.total || 0;
    const baseValor = baseSnap?.patrimonio || null;
    const rendimento = (valorizacao ?? 0) + prov;
    const ibov = fimSnap?.ibov && baseSnap?.ibov ? fimSnap.ibov / baseSnap.ibov - 1 : null;
    out.push({
      ym, valorizacao, proventos: prov, rendimento,
      rendimentoPct: baseValor ? rendimento / baseValor : null,
      patrimonio: fimSnap?.patrimonio ?? null, custo: fimSnap?.custo ?? null,
      cdi: cdiMes(state, ym, hoje), ibov,
    });
  }
  return out;
}

export function cdiMes(state, ym, hoje) {
  const ini = `${ym}-01`;
  let fim = addDias(ultimoDiaMes(ym), 1);
  if (fim > hoje) fim = hoje;
  const { dias } = cdiOrdenado(state);
  if (!dias.length) return null;
  let f = 1, n = 0;
  for (const d of dias) {
    if (d >= fim) break;
    if (d >= ini) { f *= 1 + state.indices.cdi[d] / 100; n++; }
  }
  return n ? f - 1 : null;
}

export function snapshotHoje(res) {
  return { patrimonio: res.patrimonio, custo: res.custo, realizado: res.realizado };
}

// ---------------------------------------------------------------- Imposto de renda (renda variável)
const ultimoDiaUtilMes = (ym) => {
  const d = toDate(ultimoDiaMes(ym));
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
  return isoOf(d);
};
const proxMes = (ym) => {
  let [y, m] = ym.split('-').map(Number);
  m++; if (m > 12) { m = 1; y++; }
  return `${y}-${String(m).padStart(2, '0')}`;
};

export function apuracaoIR(state, hoje) {
  const al = state.config.aliquotas;
  const pos = posicoes(state);
  const vendas = Object.values(pos).flatMap((p) => p.vendas.map((v) => ({ ...v, tipo: state.ativos[v.ticker]?.tipo || v.tipo })));
  if (!vendas.length) return [];
  const porMes = {};
  for (const v of vendas) (porMes[mesOf(v.data)] ||= []).push(v);
  const meses = mesesEntre(Object.keys(porMes).sort()[0], mesOf(hoje));
  let prejComum = 0, prejFii = 0, acumulado = 0;
  const out = [];
  for (const ym of meses) {
    const vs = porMes[ym] || [];
    const soma = (tipo, campo) => vs.filter((v) => v.tipo === tipo).reduce((s, v) => s + v[campo], 0);
    const vendasAcoes = soma('acao', 'valorBruto');
    const lucroAcoes = soma('acao', 'lucro');
    const lucroEtf = soma('etf', 'lucro');
    const lucroFii = soma('fii', 'lucro');
    const vendasTotal = vs.reduce((s, v) => s + v.valorBruto, 0);
    const isento = vendasAcoes <= al.isencaoAcoes;
    const lucroIsento = isento && lucroAcoes > 0 ? lucroAcoes : 0;

    // Operações comuns: ações + ETF (compensação conjunta)
    const tribAcoes = isento ? Math.min(lucroAcoes, 0) : lucroAcoes;
    const resComum = tribAcoes + lucroEtf;
    let baseComum = 0;
    if (resComum < 0) prejComum += -resComum;
    else { const c = Math.min(prejComum, resComum); baseComum = resComum - c; prejComum -= c; }
    const pa = Math.max(tribAcoes, 0), pe = Math.max(lucroEtf, 0);
    const aliqComum = pa + pe > 0 ? (pa * al.acoes + pe * al.etf) / (pa + pe) : al.acoes;
    const impComum = baseComum * aliqComum;

    let baseFii = 0;
    if (lucroFii < 0) prejFii += -lucroFii;
    else { const c = Math.min(prejFii, lucroFii); baseFii = lucroFii - c; prejFii -= c; }
    const impFii = baseFii * al.fii;

    const irrfCalc = (isento ? (vendasTotal - vendasAcoes) : vendasTotal) * al.irrfVenda;
    const irrf = irrfCalc >= 1 ? irrfCalc : 0;
    const impostoMes = Math.max(0, impComum + impFii - irrf);
    const totalDevido = impostoMes + acumulado;
    let darf = 0, acumuladoAnterior = acumulado;
    if (totalDevido >= al.darfMinimo) { darf = totalDevido; acumulado = 0; }
    else acumulado = totalDevido;
    if (!vs.length && !darf && !acumuladoAnterior) continue;
    out.push({
      ym, vendasAcoes, vendasTotal, lucroAcoes, lucroEtf, lucroFii, isento, lucroIsento,
      baseComum, baseFii, impComum, impFii, irrf, impostoMes, acumuladoAnterior,
      darf, acumuladoProximo: acumulado, prejComumSaldo: prejComum, prejFiiSaldo: prejFii,
      vencimento: darf ? ultimoDiaUtilMes(proxMes(ym)) : null, codigo: '6015', vendas: vs,
    });
  }
  return out;
}

export function relatorioAnual(state, ano, hoje) {
  const fimAno = `${ano}-12-31`;
  const fimAnt = `${ano - 1}-12-31`;
  const ref = fimAno < hoje ? fimAno : hoje;
  const posA = posicoes(state, ref);
  const posB = posicoes(state, fimAnt);
  const codBem = (t) => {
    const a = state.ativos[t];
    if (a?.tipo === 'fii') return '07 - 03 (FII)';
    if (a?.tipo === 'etf') return '07 - 06 (ETF)';
    return '03 - 01 (Ações)';
  };
  const tickers = [...new Set([...Object.keys(posA), ...Object.keys(posB)])].sort();
  const bens = tickers
    .map((t) => ({
      tipo: 'RV', ticker: t, nome: state.ativos[t]?.nome || '', codigo: codBem(t),
      qtd: posA[t]?.qtd || 0, saldoAnterior: posB[t]?.custo || 0, saldoAtual: posA[t]?.custo || 0,
    }))
    .filter((b) => b.saldoAnterior > 0.005 || b.saldoAtual > 0.005);
  for (const rf of state.rendaFixa) {
    const a = rf.dataAplicacao <= ref ? avaliarRF(state, rf, ref).principal : 0;
    const b = rf.dataAplicacao <= fimAnt ? avaliarRF(state, rf, fimAnt).principal : 0;
    if (a > 0.005 || b > 0.005)
      bens.push({ tipo: 'RF', ticker: rf.nome, nome: rf.emissor || '', codigo: '04 - 02 (CDB/RDB)', qtd: null, saldoAnterior: b, saldoAtual: a });
  }
  const provs = calcularProventos(state).filter((p) => (p.dataPag || p.dataCom).startsWith(String(ano)));
  const agrupa = (lista) => {
    const m = {};
    for (const p of lista) {
      const o = (m[p.ticker] ||= { ticker: p.ticker, bruto: 0, ir: 0, liquido: 0 });
      o.bruto += p.bruto; o.ir += p.ir; o.liquido += p.liquido;
    }
    return Object.values(m).sort((a, b) => (a.ticker < b.ticker ? -1 : 1));
  };
  const apur = apuracaoIR(state, hoje).filter((m) => m.ym.startsWith(String(ano)));
  const rfRend = [];
  for (const rf of state.rendaFixa) {
    const av = avaliarRF(state, rf, hoje);
    for (const r of av.resgates.filter((r) => r.data.startsWith(String(ano))))
      rfRend.push({ titulo: rf.nome, emissor: rf.emissor || '', data: r.data, bruto: r.rendimento, ir: r.ir, liquido: r.rendimento - r.ir });
  }
  return {
    ano, ref, bens,
    dividendos: agrupa(provs.filter((p) => p.tipo === 'dividendo' && p.ir === 0)),
    dividendosRetidos: agrupa(provs.filter((p) => p.tipo === 'dividendo' && p.ir > 0)),
    rendimentosFii: agrupa(provs.filter((p) => p.tipo === 'rendimento' || p.tipo === 'outro')),
    rendTrib: agrupa(provs.filter((p) => p.tipo === 'rendTrib')),
    jcp: agrupa(provs.filter((p) => p.tipo === 'jcp')),
    vendasIsentas: apur.reduce((s, m) => s + m.lucroIsento, 0),
    apuracao: apur,
    rfRendimentos: rfRend,
    bonificacoes: state.operacoes.filter((o) => o.tipo === 'bonificacao' && o.data.startsWith(String(ano)))
      .map((o) => ({ ticker: o.ticker, data: o.data, qtd: o.qtd, custoUnit: o.preco, valor: o.qtd * o.preco })),
  };
}

// ---------------------------------------------------------------- KRAKEN: alocação e aporte
function pesos(itens, getMeta) {
  // itens com meta definida usam a meta; os demais dividem igualmente o restante
  const def = itens.filter((i) => getMeta(i) != null);
  const soma = def.reduce((s, i) => s + getMeta(i), 0);
  const livres = itens.length - def.length;
  const resto = Math.max(0, 1 - soma);
  const w = new Map(itens.map((i) => [i, getMeta(i) != null ? getMeta(i) : livres ? resto / livres : 0]));
  const tot = [...w.values()].reduce((s, v) => s + v, 0);
  if (tot > 0) for (const [k, v] of w) w.set(k, v / tot);
  return w;
}

export function alocacao(state, res, aporte = 0) {
  const classes = state.config.classes;
  const somaMetas = classes.reduce((s, c) => s + (Number(c.meta) || 0), 0);
  // universo: ativos em carteira + ativos cadastrados com meta > 0
  const itens = [];
  for (const a of res.ativos) itens.push({ chave: a.ticker, tipo: a.tipo, classeId: a.classeId, subclasseId: a.subclasseId || '_', atual: a.valor, preco: a.preco, meta: a.meta, rv: true });
  for (const t of Object.keys(state.ativos)) {
    const a = state.ativos[t];
    if (!itens.find((i) => i.chave === t) && a.meta > 0) {
      const cot = state.cotacoes[t];
      itens.push({ chave: t, tipo: a.tipo, classeId: a.classeId || state.config.classePadrao[a.tipo], subclasseId: a.subclasseId || '_', atual: 0, preco: cot?.preco || 0, meta: a.meta, rv: true });
    }
  }
  for (const r of res.rfs) itens.push({ chave: r.nome, rfId: r.id, tipo: 'rf', classeId: r.classeId, subclasseId: r.subclasseId || '_', atual: r.valor, preco: 1, meta: r.meta ?? null, rv: false });

  const total = res.patrimonio + aporte;
  const linhasClasse = [];
  for (const c of classes) {
    const metaC = somaMetas > 0 ? (Number(c.meta) || 0) / somaMetas : 0;
    const doGrupo = itens.filter((i) => i.classeId === c.id);
    const subsIds = [...new Set(doGrupo.map((i) => i.subclasseId))];
    const subObjs = subsIds.map((id) => c.subclasses.find((s) => s.id === id) || { id, nome: 'Sem subclasse', meta: null });
    const wSub = pesos(subObjs, (s) => s.meta);
    const subLinhas = [];
    for (const s of subObjs) {
      const its = doGrupo.filter((i) => i.subclasseId === s.id);
      const wIt = pesos(its, (i) => i.meta);
      for (const i of its) { i.alvo = total * metaC * wSub.get(s) * wIt.get(i); i.pesoClasse = metaC; i.pesoSub = wSub.get(s); i.pesoItem = wIt.get(i); }
      const valor = its.reduce((x, i) => x + i.atual, 0);
      subLinhas.push({ id: s.id, nome: s.nome, meta: s.meta, pesoEfetivo: wSub.get(s), valor, itens: its });
    }
    const valor = doGrupo.reduce((x, i) => x + i.atual, 0);
    linhasClasse.push({ id: c.id, nome: c.nome, meta: c.meta, metaNorm: metaC, valor, pct: res.patrimonio > 0 ? valor / res.patrimonio : 0, subs: subLinhas });
  }

  // sugestão de aporte
  let sugestoes = [];
  if (aporte > 0) {
    const elegiveis = itens.filter((i) => i.alvo != null && (i.rv ? i.preco > 0 : true));
    const deficit = (i) => Math.max(0, i.alvo - i.atual);
    const totDef = elegiveis.reduce((s, i) => s + deficit(i), 0);
    const totAlvo = elegiveis.reduce((s, i) => s + i.alvo, 0);
    const plano = new Map();
    for (const i of elegiveis) {
      let v = totDef > 0 ? (aporte * deficit(i)) / Math.max(totDef, aporte) : 0;
      if (totDef < aporte && totAlvo > 0) v += ((aporte - totDef) * i.alvo) / totAlvo;
      plano.set(i, v);
    }
    let sobra = aporte;
    const res2 = [];
    for (const [i, v] of plano) {
      if (i.rv) {
        const q = Math.floor(v / i.preco + 1e-9);
        if (q > 0) { res2.push({ item: i, qtd: q, valor: q * i.preco }); sobra -= q * i.preco; }
      } else if (v >= 0.01) { res2.push({ item: i, qtd: null, valor: v }); sobra -= v; }
    }
    // usa a sobra comprando 1 cota dos ativos mais abaixo do alvo
    let mudou = true;
    while (mudou) {
      mudou = false;
      const cand = elegiveis
        .filter((i) => i.rv && i.preco <= sobra + 1e-9)
        .map((i) => ({ i, falta: i.alvo - i.atual - (res2.find((r) => r.item === i)?.valor || 0) }))
        .filter((x) => x.falta > 0)
        .sort((a, b) => b.falta - a.falta)[0];
      if (cand) {
        const r = res2.find((r) => r.item === cand.i);
        if (r) { r.qtd++; r.valor += cand.i.preco; } else res2.push({ item: cand.i, qtd: 1, valor: cand.i.preco });
        sobra -= cand.i.preco;
        mudou = true;
      }
    }
    sugestoes = res2.sort((a, b) => b.valor - a.valor).map((r) => ({ chave: r.item.chave, tipo: r.item.tipo, qtd: r.qtd, valor: r.valor, preco: r.item.rv ? r.item.preco : null, alvo: r.item.alvo, atual: r.item.atual }));
    return { linhasClasse, somaMetas, itens, sugestoes, sobra };
  }
  return { linhasClasse, somaMetas, itens, sugestoes, sobra: 0 };
}
