// Integrações externas: brapi.dev (cotações) e Banco Central (CDI / IPCA)
import { addDias, hojeISO } from './util.js';

const BRAPI = 'https://brapi.dev/api/quote/';
const BCB = (serie) => `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${serie}/dados`;

export class ErroApi extends Error {
  constructor(msg, codigo) { super(msg); this.codigo = codigo; }
}

async function fetchTimeout(url, opts = {}, ms = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function requisitarCotacao(ticker, token) {
  const url = `${BRAPI}${encodeURIComponent(ticker)}${token ? `?token=${encodeURIComponent(token)}` : ''}`;
  try {
    return await fetchTimeout(url);
  } catch (e) {
    throw new ErroApi('Sem conexão com a brapi', 'rede');
  }
}

/** Busca 1 cotação. Em 429 (muitas requisições ao mesmo tempo), espera o Retry-After e tenta mais uma vez. */
export async function cotacao(ticker, token, contador = null) {
  let r = await requisitarCotacao(ticker, token);
  if (contador) contador.n++;
  if (r.status === 429) {
    const restante = Number(r.headers.get('RateLimit-Remaining'));
    if (r.headers.get('RateLimit-Remaining') != null && restante <= 0) throw new ErroApi('Limite mensal de requisições da brapi atingido', 'limite');
    const ra = Number(r.headers.get('Retry-After'));
    await espera(Math.min(15, isFinite(ra) && ra > 0 ? ra : 3) * 1000);
    r = await requisitarCotacao(ticker, token);
    if (contador) contador.n++;
    if (r.status === 429) throw new ErroApi('A brapi pediu para esperar (muitas requisições seguidas). Tente de novo em alguns minutos.', 'limite');
  }
  if (r.status === 401) throw new ErroApi('Token da brapi inválido ou ausente', 'token');
  if (r.status === 402) throw new ErroApi('Recurso não disponível no plano da brapi ou cota mensal esgotada', 'limite');
  if (r.status === 403) throw new ErroApi(`Ticker ${ticker} não disponível no seu plano da brapi`, 'ticker');
  if (r.status === 404) throw new ErroApi(`Ticker ${ticker} não encontrado`, 'ticker');
  if (!r.ok) throw new ErroApi(`Erro ${r.status} na brapi`, 'http');
  const j = await r.json();
  const q = j.results?.[0];
  if (!q || q.regularMarketPrice == null) throw new ErroApi(`Sem cotação para ${ticker}`, 'ticker');
  return {
    preco: Number(q.regularMarketPrice),
    variacao: q.regularMarketChangePercent != null ? Number(q.regularMarketChangePercent) / 100 : null,
    nome: q.longName || q.shortName || '',
    ts: Date.now(),
  };
}

/**
 * Atualiza várias cotações, UMA POR VEZ (o plano gratuito da brapi aceita 1 requisição simultânea
 * e 1 ticker por requisição). Retorna também quantas requisições foram feitas.
 */
export async function cotacoes(tickers, token, onProgresso) {
  const ok = {};
  const erros = {};
  const contador = { n: 0 };
  let interrompido = null;
  for (let i = 0; i < tickers.length; i++) {
    const t = tickers[i];
    try {
      ok[t] = await cotacao(t, token, contador);
    } catch (e) {
      erros[t] = e.message;
      if (e.codigo === 'token' || e.codigo === 'limite' || e.codigo === 'rede') { interrompido = e.message; break; }
    }
    onProgresso?.(i + 1, tickers.length);
    if (i < tickers.length - 1) await espera(400);
  }
  return { ok, erros, interrompido, requisicoes: contador.n };
}

const brData = (iso) => iso.split('-').reverse().join('/');
const isoDeBr = (br) => br.split('/').reverse().join('-');

async function serieBCB(serie, ini, fim) {
  const url = `${BCB(serie)}?formato=json&dataInicial=${brData(ini)}&dataFinal=${brData(fim)}`;
  const r = await fetchTimeout(url, {}, 20000);
  if (r.status === 404) return []; // sem dados no período
  if (!r.ok) throw new ErroApi(`Banco Central respondeu ${r.status}`, 'http');
  const j = await r.json();
  return Array.isArray(j) ? j : [];
}

/**
 * Atualiza CDI (série 12, % ao dia) e IPCA (série 433, % ao mês) de forma incremental.
 * `desde`: data mais antiga necessária.
 */
export async function atualizarIndices(indices, desde) {
  const hoje = hojeISO();
  const cdi = { ...indices.cdi };
  const ipca = { ...indices.ipca };
  const ultimoCdi = Object.keys(cdi).sort().pop();
  const primeiroCdi = Object.keys(cdi).sort()[0];
  const blocos = [];
  // busca o que falta antes do primeiro dado e depois do último (janelas de até 5 anos)
  const janelas = [];
  if (!primeiroCdi || desde < primeiroCdi) janelas.push([desde, primeiroCdi ? addDias(primeiroCdi, -1) : hoje]);
  if (ultimoCdi && ultimoCdi < hoje) janelas.push([addDias(ultimoCdi, 1), hoje]);
  for (const [a, b] of janelas) {
    let ini = a;
    while (ini <= b) {
      let fim = addDias(ini, 365 * 5);
      if (fim > b) fim = b;
      blocos.push([ini, fim]);
      ini = addDias(fim, 1);
    }
  }
  for (const [a, b] of blocos) {
    for (const x of await serieBCB(12, a, b)) cdi[isoDeBr(x.data)] = Number(x.valor);
  }
  const ipcaIni = addDias(desde, -40);
  for (const x of await serieBCB(433, ipcaIni, hoje)) ipca[isoDeBr(x.data).slice(0, 7)] = Number(x.valor);
  return { cdi, ipca, atualizadoEm: new Date().toISOString(), origem: 'bcb' };
}
