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

export async function cotacao(ticker, token) {
  const url = `${BRAPI}${encodeURIComponent(ticker)}${token ? `?token=${encodeURIComponent(token)}` : ''}`;
  let r;
  try {
    r = await fetchTimeout(url);
  } catch (e) {
    throw new ErroApi('Sem conexão com a brapi', 'rede');
  }
  if (r.status === 401) throw new ErroApi('Token da brapi inválido ou ausente', 'token');
  if (r.status === 402 || r.status === 429) throw new ErroApi('Limite de requisições da brapi atingido', 'limite');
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

/** Atualiza várias cotações (1 ticker por requisição no plano gratuito) */
export async function cotacoes(tickers, token, onProgresso) {
  const ok = {};
  const erros = {};
  const fila = [...tickers];
  let feitos = 0;
  let interromper = null;
  async function worker() {
    while (fila.length && !interromper) {
      const t = fila.shift();
      try {
        ok[t] = await cotacao(t, token);
      } catch (e) {
        erros[t] = e.message;
        if (e.codigo === 'token' || e.codigo === 'limite' || e.codigo === 'rede') interromper = e;
      }
      feitos++;
      onProgresso?.(feitos, tickers.length);
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  return { ok, erros, interrompido: interromper?.message || null };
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
