// Importação do extrato de Negociação da B3 (Área do Investidor → Extratos → Negociação)
import * as store from './store.js';
import { uid, hojeISO, isoOf, fmtBRL, fmtNum, fmtData, fmtDataHoraCompleta, parseNum, esc } from './util.js';
import { toast, confirmar } from './ui.js';
import { TIPOS_ATIVO, mapTipoProvento, TIPOS_BASE } from './calc.js';
import { validarSequencia } from './forms.js';

let app = null;
export const initImportar = (a) => { app = a; };

let previa = null; // resultado da leitura aguardando confirmação
let previaBase = null; // base de dividendos aguardando confirmação
let previaCot = null;  // cotações históricas aguardando confirmação
let ui_cotAjustada = true;

// ---------------------------------------------------------------- Cotação histórica (data · ticker · cotação)
const COLS_COT = {
  data: ['data', 'date', 'dia', 'data pregao'],
  ticker: ['ticker', 'tiker', 'ativo', 'codigo', 'papel', 'acao'],
  preco: ['cotacao', 'preco', 'fechamento', 'close', 'valor', 'ultimo'],
};
export const normTickerHist = (t) => {
  const s = String(t ?? '').toUpperCase().replace(/\s/g, '');
  if (['^BVSP', 'BVSP', 'IBOVESPA', 'IBOV11'].includes(s)) return 'IBOV';
  return s.replace(/^(\w{4}\d{1,2})F$/, '$1');
};
function acharCabecalhoGen(linhas, cols, obrig) {
  for (let i = 0; i < Math.min(linhas.length, 30); i++) {
    const cab = (linhas[i] || []).map(norm);
    const idx = {};
    for (const [k, nomes] of Object.entries(cols)) {
      let j = -1;
      for (const n of nomes) { j = cab.indexOf(n); if (j >= 0) break; }
      if (j < 0) for (const n of nomes) { j = cab.findIndex((c) => c.startsWith(n)); if (j >= 0) break; }
      idx[k] = j;
    }
    if (obrig.every((k) => idx[k] >= 0)) return { linha: i, idx };
  }
  return null;
}
export async function lerArquivoCotacoes(arquivo) {
  const wb = XLSX.read(await arquivo.arrayBuffer(), { type: 'array', raw: false, cellDates: false });
  let cab = null, linhas = null, aba = null;
  for (const nome of wb.SheetNames) {
    const l = XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1, raw: true, defval: '' });
    const c = acharCabecalhoGen(l, COLS_COT, ['data', 'ticker', 'preco']);
    if (c) { cab = c; linhas = l; aba = nome; break; }
  }
  if (!cab) throw new Error('Não encontrei as colunas Data, Ticker e Cotação.');
  const hist = store.get().cotacoesHist || {};
  const porTicker = {};
  let ignoradas = 0;
  const hoje = hojeISO();
  for (const r of linhas.slice(cab.linha + 1)) {
    const t = normTickerHist(r[cab.idx.ticker]);
    const d = lerData(r[cab.idx.data]);
    const p = parseNum(r[cab.idx.preco]);
    if (!t && !d) continue;
    if (!/^[A-Z0-9]{3,8}$/.test(t) || !d || d > hoje || !(p > 0)) { ignoradas++; continue; }
    const o = (porTicker[t] ||= { ticker: t, pontos: {}, novos: 0, atualizados: 0 });
    o.pontos[d] = Math.round(p * 1e6) / 1e6;
  }
  for (const o of Object.values(porTicker)) {
    const ds = Object.keys(o.pontos).sort();
    o.n = ds.length; o.de = ds[0]; o.ate = ds[ds.length - 1];
    for (const d of ds) { const ex = hist[o.ticker]?.[d]; if (ex == null) o.novos++; else if (ex !== o.pontos[d]) o.atualizados++; }
  }
  previaCot = { arquivo: arquivo.name, aba, tickers: Object.values(porTicker).sort((a, b) => (a.ticker < b.ticker ? -1 : 1)), ignoradas };
  return previaCot;
}
function confirmarCot(ajustada) {
  const p = previaCot;
  if (!p?.tickers.length) return;
  const total = p.tickers.reduce((s, o) => s + o.n, 0);
  store.mutate((x) => {
    x.cotacoesHist ||= {};
    x.histAjustado ||= {};
    for (const o of p.tickers) {
      x.cotacoesHist[o.ticker] = { ...(x.cotacoesHist[o.ticker] || {}), ...o.pontos };
      if (o.ticker !== 'IBOV') { if (ajustada) x.histAjustado[o.ticker] = true; else delete x.histAjustado[o.ticker]; }
    }
  }, { acao: 'inclusão', entidade: 'Cotação histórica', descricao: `Cotação histórica importada de "${p.arquivo}": ${total} cotações de ${p.tickers.length} tickers (${ajustada ? 'ajustadas por proventos' : 'preço real'})`,
    depois: { arquivo: p.arquivo, tickers: p.tickers.map((o) => `${o.ticker} (${o.n}: ${o.de} a ${o.ate})`).join(', ') } });
  previaCot = null;
  toast(`${total} cotações importadas`);
}
async function excluirHist(t) {
  const h = store.get().cotacoesHist?.[t];
  if (!h) return;
  if (!(await confirmar('Excluir cotação histórica?', `Todas as ${Object.keys(h).length} cotações importadas de ${esc(t)} serão removidas.`, 'Excluir', true))) return;
  store.mutate((x) => { delete x.cotacoesHist[t]; }, { acao: 'exclusão', entidade: 'Cotação histórica', descricao: `Cotação histórica de ${t} excluída (${Object.keys(h).length} registros)` });
  toast('Histórico excluído');
}

// ETFs e units negociados com final 11 que NÃO são FIIs (palpite inicial; o usuário confere na prévia)
const ETFS = new Set(['BOVA11', 'BOVV11', 'BOVX11', 'BOVB11', 'IVVB11', 'SPXI11', 'SPXB11', 'NASD11', 'SMAL11', 'SMAC11', 'HASH11', 'QBTC11', 'ETHE11', 'BITH11', 'DIVO11', 'GOLD11', 'XINA11', 'ACWI11', 'EURP11', 'WRLD11', 'TECK11', 'USAL11', 'NSDV11', 'DEFI11', 'BBSD11', 'ECOO11', 'FIND11', 'GOVE11', 'MATB11', 'ISUS11', 'PIBB11', 'BRAX11', 'SPYI11', 'IMAB11', 'IRFM11', 'B5P211', 'FIXA11', 'IB5M11', 'LFTS11', 'DEBB11', 'AGRI11', 'UTIL11', 'BDIV11', 'NDIV11', 'YDRO11', 'ALUG11', 'WEB311', 'CHIP11', 'JOGO11', 'NFTS11', 'SHOT11', 'META11', 'HTEK11', 'REVE11', 'BIZD11', 'GENB11', 'ESGB11', 'SVAL11', 'XFIX11', 'TRIG11', 'HYBR11']);
const UNITS = new Set(['TAEE11', 'KLBN11', 'SANB11', 'BPAC11', 'ENGI11', 'ALUP11', 'SAPR11', 'BRBI11', 'IGTI11', 'CPLE11', 'RNEW11', 'SULA11', 'TIET11', 'AESB11', 'PPLA11', 'BIDI11', 'ITUB11', 'GOLL11', 'MDNE11', 'CTSA11']);
const adivinharTipo = (t) => (ETFS.has(t) ? 'etf' : UNITS.has(t) ? 'acao' : /11$/.test(t) ? 'fii' : 'acao');

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const COLUNAS = {
  data: ['data do negocio', 'data'],
  tipo: ['tipo de movimentacao', 'movimentacao', 'tipo'],
  mercado: ['mercado'],
  ticker: ['codigo de negociacao', 'codigo', 'ativo', 'produto'],
  qtd: ['quantidade'],
  preco: ['preco', 'preco unitario'],
  valor: ['valor', 'valor da operacao'],
};

function acharCabecalho(linhas) {
  for (let i = 0; i < Math.min(linhas.length, 30); i++) {
    const cab = (linhas[i] || []).map(norm);
    if (!cab.some((c) => c.startsWith('codigo')) || !cab.includes('quantidade')) continue;
    const idx = {};
    for (const [k, nomes] of Object.entries(COLUNAS)) {
      let j = -1;
      for (const n of nomes) { j = cab.indexOf(n); if (j >= 0) break; }
      if (j < 0) for (const n of nomes) { j = cab.findIndex((c) => c.startsWith(n)); if (j >= 0) break; }
      idx[k] = j;
    }
    if (idx.data >= 0 && idx.tipo >= 0 && idx.ticker >= 0 && idx.qtd >= 0 && (idx.preco >= 0 || idx.valor >= 0)) return { linha: i, idx };
  }
  return null;
}

function lerData(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') {
    const d = XLSX.SSF.parse_date_code(v);
    return d ? `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` : null;
  }
  if (v instanceof Date) return isoOf(v);
  const m = String(v).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const m2 = String(v).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m2 ? `${m2[1]}-${m2[2]}-${m2[3]}` : null;
}

function normTicker(t) {
  let s = String(t ?? '').toUpperCase().replace(/\s/g, '');
  if (/^[A-Z0-9]{4}\d{1,2}F$/.test(s)) s = s.slice(0, -1); // mercado fracionário: BBAS3F → BBAS3
  return s;
}

const COLS_BASE = {
  dataRef: ['data ref', 'data referencia', 'referencia', 'mes'],
  tipo: ['tipo', 'tipo de provento', 'evento'],
  ticker: ['tiker', 'ticker', 'codigo', 'ativo'],
  valor: ['dividendo', 'valor', 'rendimento', 'provento'],
  dataCom: ['data com'],
  dataPag: ['data pag', 'data pagamento', 'pagamento'],
};
function acharCabecalhoBase(linhas) {
  for (let i = 0; i < Math.min(linhas.length, 30); i++) {
    const cab = (linhas[i] || []).map(norm);
    const idx = {};
    for (const [k, nomes] of Object.entries(COLS_BASE)) {
      let j = -1;
      for (const n of nomes) { j = cab.indexOf(n); if (j >= 0) break; }
      if (j < 0) for (const n of nomes) { j = cab.findIndex((c) => c.startsWith(n)); if (j >= 0) break; }
      idx[k] = j;
    }
    if (idx.ticker >= 0 && idx.valor >= 0 && (idx.dataCom >= 0 || idx.dataPag >= 0)) return { linha: i, idx };
  }
  return null;
}
const chaveBase = (b) => `${b.ticker}|${b.dataCom || ''}|${b.dataPag || ''}|${Math.round(Number(b.valor) * 1e4)}`;

/** Lê a base de dividendos no formato da planilha (Data Ref. | Tiker | Dividendo | Data COM | Data PAG) */
export async function lerArquivoBase(arquivo) {
  const wb = XLSX.read(await arquivo.arrayBuffer(), { type: 'array', raw: false, cellDates: false });
  const nomes = [...wb.SheetNames].sort((a, b) => (/divid/i.test(b) ? 1 : 0) - (/divid/i.test(a) ? 1 : 0));
  let cab = null, linhas = null, aba = null;
  for (const nome of nomes) {
    const l = XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1, raw: true, defval: '' });
    const c = acharCabecalhoBase(l);
    if (c) { cab = c; linhas = l; aba = nome; break; }
  }
  if (!cab) throw new Error('Não encontrei as colunas da base de dividendos (Tiker, Dividendo, Data COM, Data PAG).');
  const ignoradas = [];
  const lidas = [];
  linhas.slice(cab.linha + 1).forEach((r, k) => {
    const nLinha = cab.linha + k + 2;
    const get = (c) => (cab.idx[c] >= 0 ? r[cab.idx[c]] : '');
    const ticker = normTicker(get('ticker'));
    if (!ticker) return;
    const valor = parseNum(get('valor'));
    const dataCom = lerData(get('dataCom'));
    const dataPag = lerData(get('dataPag'));
    if (!(valor > 0) && !dataCom && !dataPag) return; // linha vazia/modelo da planilha
    if (!/^[A-Z]{4}\d{1,2}$/.test(ticker)) return ignoradas.push({ linha: nLinha, ticker, motivo: 'ticker inválido' });
    if (!(valor > 0)) return ignoradas.push({ linha: nLinha, ticker, motivo: 'valor inválido' });
    if (!dataCom && !dataPag) return ignoradas.push({ linha: nLinha, ticker, motivo: 'sem data COM e de pagamento' });
    const reg = { ticker, tipo: mapTipoProvento(get('tipo'), store.get().ativos[ticker]?.tipo), valor: Math.round(valor * 1e6) / 1e6, dataCom, dataPag };
    const ref = lerData(get('dataRef'));
    if (ref) reg.dataRef = ref;
    lidas.push(reg);
  });
  const todas = lidas.map((b) => ({ id: uid(), ...b }));
  const m = mesclarBase(store.get().baseDividendos, todas);
  const porTipo = {};
  todas.forEach((b) => { porTipo[b.tipo] = (porTipo[b.tipo] || 0) + 1; });
  previaBase = { arquivo: arquivo.name, aba, total: lidas.length + ignoradas.length, todas, novas: m.novas, atualizarTipo: m.atualizarTipo, duplicadas: m.duplicadas, ignoradas, porTipo };
  return previaBase;
}

/** Compara registros novos com a base: devolve os que faltam e os existentes que ganham o "tipo" */
export function mesclarBase(base, registros) {
  const existentes = {};
  base.forEach((b) => { (existentes[chaveBase(b)] ||= []).push(b); });
  const novas = [];
  const atualizarTipo = [];
  let duplicadas = 0;
  for (const b of registros) {
    const lista = existentes[chaveBase(b)];
    if (lista?.length) {
      const e = lista.shift();
      duplicadas++;
      if (b.tipo && e.tipo !== b.tipo && !e.tipoEditado) atualizarTipo.push({ id: e.id, tipo: b.tipo });
    } else novas.push(b);
  }
  return { novas, atualizarTipo, duplicadas };
}

function confirmarBase(substituir) {
  const p = previaBase;
  if (!p) return;
  const antes = store.get().baseDividendos.length;
  store.mutate((x) => {
    if (substituir) x.baseDividendos = p.todas;
    else {
      x.baseDividendos.push(...p.novas);
      const tipos = new Map(p.atualizarTipo.map((u) => [u.id, u.tipo]));
      x.baseDividendos.forEach((b) => { if (tipos.has(b.id)) b.tipo = tipos.get(b.id); });
    }
  }, { acao: substituir ? 'alteração' : 'inclusão', entidade: 'Base de dividendos', descricao: substituir
    ? `Base de dividendos substituída pelo arquivo "${p.arquivo}" (${antes} registros removidos, ${p.todas.length} carregados)`
    : `Base de dividendos: ${p.novas.length} registros adicionados do arquivo "${p.arquivo}"`, depois: { arquivo: p.arquivo, adicionados: p.novas.length, jaExistentes: p.duplicadas, tipoAtualizado: p.atualizarTipo.length } });
  previaBase = null;
  toast(substituir ? 'Base substituída' : `${p.novas.length} registros adicionados`);
}

const chave = (o) => `${o.data}|${o.ticker}|${o.tipo}|${Number(o.qtd)}|${Number(o.preco).toFixed(4)}`;

/** Lê o arquivo e monta a prévia (nada é gravado aqui) */
export async function lerArquivo(arquivo) {
  const buf = await arquivo.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', raw: false, cellDates: false });
  let cab = null, linhas = null;
  for (const nome of wb.SheetNames) {
    const l = XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1, raw: true, defval: '' });
    const c = acharCabecalho(l);
    if (c) { cab = c; linhas = l; break; }
  }
  if (!cab) throw new Error('Não encontrei as colunas do extrato de Negociação da B3 (Data do Negócio, Tipo de Movimentação, Código de Negociação, Quantidade, Preço).');

  const s = store.get();
  const hoje = hojeISO();
  const ignoradas = [];
  const lidas = [];
  linhas.slice(cab.linha + 1).forEach((r, k) => {
    const nLinha = cab.linha + k + 2;
    const get = (c) => (cab.idx[c] >= 0 ? r[cab.idx[c]] : '');
    if (r.every((x) => x === '' || x == null)) return;
    const ticker = normTicker(get('ticker'));
    const tipoTxt = norm(get('tipo'));
    const mercado = norm(get('mercado'));
    const motivo = (m) => ignoradas.push({ linha: nLinha, ticker: ticker || '—', motivo: m });
    if (!ticker) return motivo('sem código de negociação');
    const tipo = tipoTxt.startsWith('compra') ? 'compra' : tipoTxt.startsWith('venda') ? 'venda' : null;
    if (!tipo) return motivo(`movimentação "${get('tipo')}" não é compra/venda`);
    if (/opc|termo|futuro/.test(mercado)) return motivo(`mercado "${get('mercado')}" não suportado`);
    if (!/^[A-Z]{4}\d{1,2}$/.test(ticker)) return motivo('código de negociação inválido');
    const data = lerData(get('data'));
    if (!data) return motivo('data inválida');
    if (data > hoje) return motivo('data futura');
    const qtd = parseNum(get('qtd'));
    let preco = parseNum(get('preco'));
    const valor = parseNum(get('valor'));
    if (!(preco > 0) && valor > 0 && qtd > 0) preco = valor / qtd;
    if (!(qtd > 0) || !(preco > 0)) return motivo('quantidade ou preço inválido');
    lidas.push({ linha: nLinha, data, tipo, ticker, qtd, preco, mercado: get('mercado') });
  });

  // duplicadas: já existem operações idênticas (data, ticker, tipo, quantidade, preço)
  const existentes = {};
  s.operacoes.forEach((o) => { const k = chave(o); existentes[k] = (existentes[k] || 0) + 1; });
  const novas = [];
  let duplicadas = 0;
  for (const o of lidas) {
    const k = chave(o);
    if (existentes[k] > 0) { existentes[k]--; duplicadas++; } else novas.push(o);
  }

  // ordem: por data; no mesmo dia, compras antes de vendas
  novas.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.tipo === b.tipo ? b.linha - a.linha : a.tipo === 'compra' ? -1 : 1));
  const base = Date.now();
  novas.forEach((o, i) => {
    o.id = uid();
    o.criadoEm = new Date(base + i).toISOString();
    o.taxas = 0;
  });

  // vendas maiores que a posição (histórico incompleto): ficam de fora
  const erros = [];
  let incluir = novas.slice();
  for (let tent = 0; tent < 500; tent++) {
    const msg = validarSequencia([...s.operacoes, ...incluir]);
    if (!msg) break;
    const t = msg.match(/de [\d.,]+ ([A-Z0-9]+) em/)?.[1];
    const d = msg.match(/em (\d{2})\/(\d{2})\/(\d{4})/);
    const dataIso = d ? `${d[3]}-${d[2]}-${d[1]}` : null;
    const culpada = incluir.filter((o) => o.tipo === 'venda' && o.ticker === t && (!dataIso || o.data <= dataIso)).pop();
    if (!culpada) { // problema em venda já existente: exclui todas as vendas novas desse ticker
      incluir.filter((o) => o.tipo === 'venda' && o.ticker === t).forEach((o) => erros.push({ ...o, motivo: 'venda deixaria uma venda já lançada sem saldo' }));
      incluir = incluir.filter((o) => !(o.tipo === 'venda' && o.ticker === t));
      if (!incluir.some((o) => o.ticker === t)) break;
      continue;
    }
    erros.push({ ...culpada, motivo: 'venda maior que a quantidade em carteira (faltam compras anteriores no arquivo?)' });
    incluir = incluir.filter((o) => o !== culpada);
  }

  const tickersNovos = [...new Set(incluir.map((o) => o.ticker))].filter((t) => !s.ativos[t]).sort();
  const ativosNovos = tickersNovos.map((t) => {
    const tipo = adivinharTipo(t);
    return { ticker: t, tipo, classeId: s.config.classePadrao[tipo], subclasseId: '', ops: incluir.filter((o) => o.ticker === t).length };
  });

  previa = { arquivo: arquivo.name, totalLinhas: lidas.length + ignoradas.length, operacoes: incluir, duplicadas, ignoradas, erros, ativosNovos };
  return previa;
}

// ---------------------------------------------------------------- Tela
export function telaImportar() {
  const s = store.get();
  const opClasse = (id) => s.config.classes.map((c) => `<option value="${c.id}" ${c.id === id ? 'selected' : ''}>${esc(c.nome)}</option>`).join('');
  const opSub = (cid, sid) => `<option value="">Sem subclasse</option>` + (s.config.classes.find((c) => c.id === cid)?.subclasses || []).map((x) => `<option value="${x.id}" ${x.id === sid ? 'selected' : ''}>${esc(x.nome)}</option>`).join('');

  let h = `<div class="card">
    <b>Extrato de Negociação da B3</b>
    <div class="pequeno muted" style="margin:6px 0 12px">No site da B3 (Área do Investidor): <b>Extratos → Negociação</b>, escolha o período e baixe em Excel. Depois selecione o arquivo aqui. Também aceita .csv.</div>
    <input type="file" id="arqB3" accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" style="display:none">
    <button class="btn" data-imp="escolher">Selecionar arquivo</button>
    <div class="pequeno muted" style="margin-top:8px">O extrato da B3 não traz taxas de corretagem: as operações entram com taxa zero (você pode editar depois). Mercado fracionário (ex.: BBAS3F) entra no ticker normal (BBAS3). Linhas já lançadas são ignoradas, então pode importar o mesmo arquivo de novo sem duplicar.</div>
  </div>`;

  if (previa) {
    const p = previa;
    h += `<div class="secao-titulo">Prévia — ${esc(p.arquivo)}</div>
    <div class="grade" style="margin-bottom:10px">
      <div class="mini"><div class="r">A importar</div><div class="v pos">${p.operacoes.length}</div><div class="s">de ${p.totalLinhas} linhas</div></div>
      <div class="mini"><div class="r">Já lançadas</div><div class="v">${p.duplicadas}</div><div class="s">ignoradas</div></div>
      <div class="mini"><div class="r">Ignoradas</div><div class="v">${p.ignoradas.length}</div><div class="s">fora do padrão</div></div>
      <div class="mini"><div class="r">Com problema</div><div class="v ${p.erros.length ? 'neg' : ''}">${p.erros.length}</div><div class="s">não serão importadas</div></div>
    </div>`;
    if (p.ativosNovos.length) {
      h += `<div class="secao-titulo">Ativos novos — confira o tipo</div>
      <div class="aviso alerta"><div><b>O tipo define a regra de IR</b>Tickers com final 11 vêm como FII, exceto ETFs e units conhecidos. Corrija se algum estiver errado.</div></div>
      <div class="card" id="impAtivos">${p.ativosNovos.map((a, i) => `
        <div data-ai="${i}" style="padding:8px 0;border-bottom:1px solid var(--borda)">
          <div class="classe-cab"><b>${esc(a.ticker)}</b><span class="pequeno muted">${a.ops} operaç${a.ops > 1 ? 'ões' : 'ão'}</span></div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-top:6px">
            <div class="campo" style="margin:0"><select data-k="tipo">${Object.entries(TIPOS_ATIVO).map(([k, v]) => `<option value="${k}" ${k === a.tipo ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
            <div class="campo" style="margin:0"><select data-k="classeId">${opClasse(a.classeId)}</select></div>
            <div class="campo" style="margin:0"><select data-k="subclasseId">${opSub(a.classeId, a.subclasseId)}</select></div>
          </div></div>`).join('')}</div>`;
    }
    if (p.erros.length) {
      h += `<div class="secao-titulo">Não serão importadas</div><div class="card rolavel"><table class="tabela"><thead><tr><th>Data</th><th>Ativo</th><th class="n">Qtd</th><th>Motivo</th></tr></thead><tbody>
        ${p.erros.map((e) => `<tr><td>${fmtData(e.data)}</td><td>${esc(e.ticker)} (${e.tipo})</td><td class="n">${fmtNum(e.qtd, 0)}</td><td class="pequeno">${esc(e.motivo)}</td></tr>`).join('')}</tbody></table></div>`;
    }
    if (p.ignoradas.length) {
      h += `<div class="secao-titulo">Linhas ignoradas</div><div class="card rolavel"><table class="tabela"><thead><tr><th>Linha</th><th>Código</th><th>Motivo</th></tr></thead><tbody>
        ${p.ignoradas.slice(0, 100).map((e) => `<tr><td>${e.linha}</td><td>${esc(e.ticker)}</td><td class="pequeno">${esc(e.motivo)}</td></tr>`).join('')}</tbody></table></div>`;
    }
    if (p.operacoes.length) {
      const mostrar = p.operacoes.slice().reverse().slice(0, 150);
      h += `<div class="secao-titulo">Operações a importar</div><div class="card rolavel"><table class="tabela"><thead><tr><th>Data</th><th>Ativo</th><th></th><th class="n">Qtd</th><th class="n">Preço</th><th class="n">Valor</th></tr></thead><tbody>
        ${mostrar.map((o) => `<tr><td>${fmtData(o.data)}</td><td>${esc(o.ticker)}</td><td>${o.tipo === 'compra' ? 'C' : '<span class="neg">V</span>'}</td><td class="n">${fmtNum(o.qtd, o.qtd % 1 ? 4 : 0)}</td><td class="n">${fmtBRL(o.preco)}</td><td class="n">${fmtBRL(o.qtd * o.preco)}</td></tr>`).join('')}
        </tbody></table>${p.operacoes.length > 150 ? `<div class="pequeno muted">Mostrando 150 de ${p.operacoes.length}.</div>` : ''}</div>`;
    }
    h += `<div class="botoes"><button class="btn sec" data-imp="cancelar">Cancelar</button><button class="btn" data-imp="confirmar" ${p.operacoes.length ? '' : 'disabled'}>Importar ${p.operacoes.length} operaç${p.operacoes.length === 1 ? 'ão' : 'ões'}</button></div>`;
  }

  h += `<div class="secao-titulo">Base de dividendos</div><div class="card">
    <b>Formato da sua planilha</b>
    <div class="pequeno muted" style="margin:6px 0 12px">Colunas <b>Tiker · Tipo · Data COM · Data PAG · Dividendo</b> (aba DIVIDED_FII). Tipos aceitos: Dividendos, JSCP, Rend. Trib., Rendimento e Bonificação. O mês de referência é a data de pagamento. Pode enviar a planilha inteira: o app procura a aba com essas colunas.</div>
    <input type="file" id="arqBase" accept=".xlsx,.xlsm,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" style="display:none">
    <button class="btn sec" data-imp="escolherBase">Selecionar arquivo da base</button>`;
  if (previaBase) {
    const p = previaBase;
    h += `<div class="resumo-form" style="margin-top:12px">
      <div class="l"><span>Arquivo / aba</span><b>${esc(p.arquivo)} / ${esc(p.aba)}</b></div>
      <div class="l"><span>Registros válidos</span><b>${p.todas.length}</b></div>
      <div class="l"><span>Novos (não estão na base)</span><b class="pos">${p.novas.length}</b></div>
      <div class="l"><span>Já existentes</span><span>${p.duplicadas}${p.atualizarTipo.length ? ` (${p.atualizarTipo.length} ganham o tipo)` : ''}</span></div>
      <div class="l"><span>Por tipo</span><span class="pequeno">${Object.entries(p.porTipo).map(([k, n]) => `${TIPOS_BASE[k] || k}: ${n}`).join(' · ')}</span></div>
      <div class="l"><span>Linhas ignoradas</span><span>${p.ignoradas.length}</span></div></div>
      ${p.ignoradas.length ? `<div class="pequeno muted" style="margin-bottom:8px">${p.ignoradas.slice(0, 8).map((e) => `Linha ${e.linha} (${esc(e.ticker)}): ${esc(e.motivo)}`).join('<br>')}${p.ignoradas.length > 8 ? '<br>…' : ''}</div>` : ''}
      <button class="btn" data-imp="baseAdicionar" ${p.novas.length ? '' : 'disabled'}>Adicionar ${p.novas.length} novos registros</button>
      <div class="botoes"><button class="btn sec" data-imp="baseCancelar">Cancelar</button><button class="btn perigo" data-imp="baseSubstituir">Substituir a base</button></div>
      <div class="pequeno muted" style="margin-top:6px">"Substituir" apaga a base atual (inclusive edições manuais) e deixa só o conteúdo do arquivo.</div>`;
  }
  h += `</div>`;

  const hist = s.cotacoesHist || {};
  h += `<div class="secao-titulo">Cotação histórica</div><div class="card">
    <b>Data · Ticker · Cotação</b>
    <div class="pequeno muted" style="margin:6px 0 12px">Uma linha por dia e por ativo. Para o Ibovespa use o ticker <b>IBOV</b> (também aceita ^BVSP). As cotações alimentam a rentabilidade, o ano a ano e o simulador. Datas já existentes são atualizadas, sem duplicar.</div>
    <input type="file" id="arqCot" accept=".xlsx,.xlsm,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" style="display:none">
    <label class="check"><input type="checkbox" id="cotAjustada" ${ui_cotAjustada ? 'checked' : ''}> As cotações deste arquivo são <b>ajustadas por proventos</b> (ex.: fórmula HISTÓRICODEAÇÕES do Excel, "Adj Close" do Yahoo)</label>
    <div class="ajuda" style="margin:-6px 0 10px">Desmarque para preços reais do dia (ex.: coluna "Último" do Investing, B3). Dá para mudar depois por ticker na lista abaixo.</div>
    <button class="btn sec" data-imp="escolherCot">Selecionar arquivo de cotações</button>`;
  if (previaCot) {
    const p = previaCot;
    h += `<div class="rolavel" style="margin-top:12px"><table class="tabela"><thead><tr><th>Ticker</th><th class="n">Dias</th><th>Período</th><th class="n">Novos</th><th class="n">Alterados</th></tr></thead><tbody>
      ${p.tickers.map((o) => `<tr><td><b>${esc(o.ticker)}</b></td><td class="n">${o.n}</td><td class="pequeno">${fmtData(o.de)} a ${fmtData(o.ate)}</td><td class="n">${o.novos}</td><td class="n">${o.atualizados}</td></tr>`).join('')}
      </tbody></table></div>${p.ignoradas ? `<div class="pequeno muted">${p.ignoradas} linhas ignoradas (data, ticker ou cotação inválidos).</div>` : ''}
      <div class="botoes"><button class="btn sec" data-imp="cotCancelar">Cancelar</button><button class="btn" data-imp="cotConfirmar" ${p.tickers.length ? '' : 'disabled'}>Importar</button></div>`;
  }
  const cobertura = Object.entries(hist).map(([t, pts]) => { const ds = Object.keys(pts).sort(); return { t, n: ds.length, de: ds[0], ate: ds[ds.length - 1] }; }).sort((a, b) => (a.t < b.t ? -1 : 1));
  if (cobertura.length) {
    h += `<div class="pequeno muted" style="margin:14px 0 6px;font-weight:600">Já importadas</div><div class="rolavel"><table class="tabela"><thead><tr><th>Ticker</th><th class="n">Dias</th><th>Período</th><th>Ajustada?</th><th></th></tr></thead><tbody>
      ${cobertura.map((c) => `<tr><td>${esc(c.t)}</td><td class="n">${c.n}</td><td class="pequeno">${fmtData(c.de)} a ${fmtData(c.ate)}</td><td>${c.t === 'IBOV' ? '—' : `<input type="checkbox" class="chkAjust" data-t="${esc(c.t)}" ${s.histAjustado?.[c.t] ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--azul)">`}</td><td class="n"><button class="btn perigo peq" data-imp="cotExcluir" data-t="${esc(c.t)}">✕</button></td></tr>`).join('')}
      </tbody></table></div>`;
  }
  h += `</div>`;

  const imps = (s.importacoes || []).slice().reverse();
  if (imps.length) {
    h += `<div class="secao-titulo">Importações anteriores</div><div class="lista">${imps.map((im) => `
      <div class="item" style="cursor:default"><div class="meio"><div class="t1">${esc(im.arquivo)}</div>
        <div class="t2">${fmtDataHoraCompleta(im.ts)} · ${im.qtdOperacoes} operações${im.desfeitaEm ? ' · <span class="neg">desfeita</span>' : ''}</div></div>
        ${im.desfeitaEm ? '' : `<button class="btn perigo peq" data-imp="desfazer" data-id="${im.id}">Desfazer</button>`}</div>`).join('')}</div>`;
  }

  const montar = (raiz) => {
    const input = raiz.querySelector('#arqB3');
    input.addEventListener('change', async () => {
      const f = input.files?.[0];
      if (!f) return;
      if (!window.XLSX) return toast('Biblioteca de Excel não carregada');
      try {
        await lerArquivo(f);
        app.render();
      } catch (e) {
        console.error(e);
        previa = null;
        toast(e.message, 5000);
      }
      input.value = '';
    });
    raiz.querySelector('#cotAjustada')?.addEventListener('change', (e) => { ui_cotAjustada = e.target.checked; });
    raiz.querySelectorAll('.chkAjust').forEach((ch) => ch.addEventListener('change', () => {
      const t = ch.dataset.t, v = ch.checked;
      store.mutate((x) => { x.histAjustado ||= {}; if (v) x.histAjustado[t] = true; else delete x.histAjustado[t]; },
        { acao: 'alteração', entidade: 'Cotação histórica', descricao: `Cotação histórica de ${t} marcada como ${v ? 'ajustada por proventos' : 'preço real'}` });
    }));
    const inputCot = raiz.querySelector('#arqCot');
    inputCot.addEventListener('change', async () => {
      const f = inputCot.files?.[0];
      if (!f) return;
      if (!window.XLSX) return toast('Biblioteca de Excel não carregada');
      try { await lerArquivoCotacoes(f); app.render(); } catch (e) { console.error(e); previaCot = null; toast(e.message, 5000); }
      inputCot.value = '';
    });
    const inputBase = raiz.querySelector('#arqBase');
    inputBase.addEventListener('change', async () => {
      const f = inputBase.files?.[0];
      if (!f) return;
      if (!window.XLSX) return toast('Biblioteca de Excel não carregada');
      try { await lerArquivoBase(f); app.render(); } catch (e) { console.error(e); previaBase = null; toast(e.message, 5000); }
      inputBase.value = '';
    });
    raiz.querySelector('#impAtivos')?.addEventListener('change', (e) => {
      const linha = e.target.closest('[data-ai]');
      if (!linha) return;
      const a = previa.ativosNovos[Number(linha.dataset.ai)];
      const k = e.target.dataset.k;
      a[k] = e.target.value;
      if (k === 'tipo') { a.classeId = s.config.classePadrao[a.tipo]; a.subclasseId = ''; app.render(); }
      if (k === 'classeId') { a.subclasseId = ''; app.render(); }
    });
    raiz.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-imp]');
      if (!b) return;
      const cmd = b.dataset.imp;
      if (cmd === 'escolher') input.click();
      else if (cmd === 'cancelar') { previa = null; app.render(); }
      else if (cmd === 'confirmar') confirmarImportacao();
      else if (cmd === 'desfazer') desfazer(b.dataset.id);
      else if (cmd === 'escolherBase') inputBase.click();
      else if (cmd === 'escolherCot') inputCot.click();
      else if (cmd === 'cotCancelar') { previaCot = null; app.render(); }
      else if (cmd === 'cotConfirmar') confirmarCot(raiz.querySelector('#cotAjustada').checked);
      else if (cmd === 'cotExcluir') excluirHist(b.dataset.t);
      else if (cmd === 'baseCancelar') { previaBase = null; app.render(); }
      else if (cmd === 'baseAdicionar') confirmarBase(false);
      else if (cmd === 'baseSubstituir') {
        if (await confirmar('Substituir a base de dividendos?', `A base atual (${s.baseDividendos.length} registros) será trocada pelos ${previaBase.todas.length} registros do arquivo.`, 'Substituir', true)) confirmarBase(true);
      }
    });
  };
  return { html: h, montar };
}

function confirmarImportacao() {
  const p = previa;
  if (!p?.operacoes.length) return;
  const imp = { id: uid(), arquivo: p.arquivo, ts: new Date().toISOString(), qtdOperacoes: p.operacoes.length, operacoes: [], ativosCriados: [] };
  const ops = p.operacoes.map((o) => ({ id: o.id, criadoEm: o.criadoEm, ticker: o.ticker, tipo: o.tipo, data: o.data, qtd: o.qtd, preco: o.preco, taxas: 0, importacaoId: imp.id }));
  imp.operacoes = ops.map((o) => o.id);
  const ativos = p.ativosNovos.map((a) => ({ ticker: a.ticker, tipo: a.tipo, nome: '', classeId: a.classeId, subclasseId: a.subclasseId || null, meta: null }));
  imp.ativosCriados = ativos.map((a) => a.ticker);
  const logs = [
    { acao: 'inclusão', entidade: 'Importação B3', ref: imp.id, descricao: `Importação do arquivo "${p.arquivo}": ${ops.length} operações, ${ativos.length} ativos novos`, depois: { arquivo: p.arquivo, operacoes: ops.length, duplicadasIgnoradas: p.duplicadas, comProblema: p.erros.length } },
    ...ativos.map((a) => ({ acao: 'inclusão', entidade: 'Ativo', ref: a.ticker, descricao: `Ativo ${a.ticker} cadastrado pela importação B3 (${TIPOS_ATIVO[a.tipo]})`, depois: a })),
    ...ops.map((o) => ({ acao: 'inclusão', entidade: 'Operação', ref: o.id, descricao: `Importado B3: ${o.tipo === 'compra' ? 'compra' : 'venda'} de ${fmtNum(o.qtd, o.qtd % 1 ? 4 : 0)} ${o.ticker} a ${fmtBRL(o.preco)} em ${fmtData(o.data)}`, depois: o })),
  ];
  store.mutate((x) => {
    for (const a of ativos) if (!x.ativos[a.ticker]) x.ativos[a.ticker] = a;
    x.operacoes.push(...ops);
    (x.importacoes ||= []).push(imp);
  }, logs);
  previa = null;
  toast(`${ops.length} operações importadas`);
  app.render();
  app.atualizarIndices?.(true).then(() => app.atualizar?.(false));
}

async function desfazer(id) {
  const s = store.get();
  const imp = s.importacoes.find((i) => i.id === id);
  if (!imp) return;
  const restantes = s.operacoes.filter((o) => o.importacaoId !== id);
  const e = validarSequencia(restantes);
  if (e) return toast('Não é possível desfazer: ' + e, 6000);
  const removidas = s.operacoes.filter((o) => o.importacaoId === id);
  if (!(await confirmar('Desfazer importação?', `${removidas.length} operações do arquivo "${esc(imp.arquivo)}" serão excluídas (fica registrado no histórico).`, 'Desfazer', true))) return;
  const usados = new Set([...restantes.map((o) => o.ticker), ...s.proventos.map((p) => p.ticker)]);
  const ativosRemover = imp.ativosCriados.filter((t) => !usados.has(t));
  store.mutate((x) => {
    x.operacoes = x.operacoes.filter((o) => o.importacaoId !== id);
    ativosRemover.forEach((t) => delete x.ativos[t]);
    const i = x.importacoes.find((y) => y.id === id);
    i.desfeitaEm = new Date().toISOString();
  }, [
    { acao: 'exclusão', entidade: 'Importação B3', ref: id, descricao: `Importação "${imp.arquivo}" desfeita: ${removidas.length} operações excluídas`, antes: { operacoes: removidas.length, ativosRemovidos: ativosRemover } },
    ...removidas.map((o) => ({ acao: 'exclusão', entidade: 'Operação', ref: o.id, descricao: `Desfeita importação: ${o.tipo} de ${fmtNum(o.qtd, o.qtd % 1 ? 4 : 0)} ${o.ticker} em ${fmtData(o.data)}`, antes: o })),
  ]);
  toast('Importação desfeita');
}
