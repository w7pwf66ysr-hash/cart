// Estado da aplicação, persistência local e histórico de alterações
import { uid, deepClone } from './util.js';

const KEY = 'carteira.state.v1';
const SENSIVEIS = ['brapiToken', 'googleClientId'];

const sub = (nome) => ({ id: uid(), nome, meta: null });

export const configPadrao = () => ({
  googleClientId: '',
  brapiToken: '',
  intervaloMin: 30,
  brapiLimiteMensal: 1000,  // plano gratuito: 1.000 requisições/mês
  atualizarForaPregao: false,
  // Classes padrão (método KRAKEN: % ideal por classe → subclasse → ativo)
  classes: [
    { id: 'acoes', nome: 'Ações', meta: 0.35, subclasses: ['Bancos', 'Energia', 'Saneamento', 'Seguros', 'Commodities', 'Agronegócio', 'Telecomunicações', 'Consumo', 'Outros'].map(sub) },
    { id: 'fiis', nome: 'FIIs', meta: 0.40, subclasses: ['Agro (Fiagro)', 'Logística', 'Papel/Recebíveis', 'Shopping', 'Varejo', 'Lajes corporativas', 'Fundo de fundos', 'Desenvolvimento', 'Híbrido/Misto', 'Outros'].map(sub) },
    { id: 'etfs', nome: 'ETFs', meta: 0.10, subclasses: ['Brasil', 'Exterior (B3)', 'Renda fixa', 'Outros'].map(sub) },
    { id: 'rf', nome: 'Renda Fixa', meta: 0.15, subclasses: ['Reserva de emergência', 'Oportunidade', 'Investimento'].map(sub) },
  ],
  classePadrao: { acao: 'acoes', fii: 'fiis', etf: 'etfs', rf: 'rf' },
  aliquotas: {
    acoes: 0.15,          // ações, operações comuns
    isencaoAcoes: 20000,  // isenção mensal de vendas de ações
    fii: 0.20,            // venda de cotas de FII
    etf: 0.15,            // ETF de renda variável
    irrfVenda: 0.00005,   // "dedo-duro" 0,005% sobre vendas
    darfMinimo: 10,
    jcp: 0.175,           // IRRF sobre JCP (LC 224/2025)
    dividendos: 0.10,     // IRRF dividendos acima do limite mensal por empresa
    dividendosLimite: 50000,
    rendimentosFii: 0,    // rendimentos de FII (isentos)
    rendTrib: 0.175,      // "Rend. tributável" pago por empresas (ex.: PETR4, BBAS3) — conferir informe
    bonificacao: 0,       // bonificação em ações (isenta; vai ao custo de aquisição)
    rfTabela: [
      { ate: 180, aliq: 0.225 },
      { ate: 360, aliq: 0.20 },
      { ate: 720, aliq: 0.175 },
      { ate: null, aliq: 0.15 },
    ],
  },
  // Usados apenas se a API do Banco Central não responder
  cdiReservaAnual: 0.15,
  ipcaReservaMensal: 0.004,
});

export const estadoVazio = () => ({
  schema: 1,
  rev: 0,
  updatedAt: null,
  config: configPadrao(),
  ativos: {},        // TICKER -> { ticker, tipo, nome, classeId, subclasseId, meta }
  operacoes: [],     // { id, ticker, tipo:'compra'|'venda', data, qtd, preco, taxas }
  proventos: [],     // ver forms
  rendaFixa: [],     // { id, nome, emissor, indexador, taxa, dataAplicacao, vencimento, valorAplicado, classeId, subclasseId, resgates:[] }
  cotacoes: {},      // TICKER -> { preco, variacao, nome, ts }
  snapshots: {},     // 'YYYY-MM-DD' -> { patrimonio, custo, ganhoRealizadoAcum, ibov }
  indices: { cdi: {}, ipca: {}, atualizadoEm: null, origem: null },
  ultimaAtualizacao: null,
  usoBrapi: { mes: null, req: 0, dia: null, reqDia: 0 },
  baseDividendos: [],
  cotacoesHist: {},  // TICKER -> { 'YYYY-MM-DD': preço } (importado da planilha)
  histAjustado: {},  // TICKER -> true quando a série importada é ajustada por proventos
  valuation: { params: {}, acoes: {}, fiis: {} }, // v1.3: indicadores e dados de valuation (ver valuation.js)
  flags: {},
  log: [],
  importacoes: [],   // { id, arquivo, ts, qtdOperacoes, operacoes:[ids], ativosCriados:[tickers] }
});

let state = null;
const listeners = new Set();

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    state = raw ? migrar(JSON.parse(raw)) : estadoVazio();
  } catch (e) {
    console.error('Falha ao ler estado local', e);
    state = estadoVazio();
  }
  return state;
}

function migrar(s) {
  const base = estadoVazio();
  const out = { ...base, ...s };
  out.config = { ...base.config, ...(s.config || {}) };
  out.config.aliquotas = { ...base.config.aliquotas, ...((s.config || {}).aliquotas || {}) };
  out.indices = { ...base.indices, ...(s.indices || {}) };
  out.valuation = { params: {}, acoes: {}, fiis: {}, ...(s.valuation || {}) };
  out.baseDividendos = (out.baseDividendos || []).map((b) => (b.id ? b : { id: uid(), ...b }));
  return out;
}

export const get = () => state;

function salvarLocal() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (e) {
    console.error('Falha ao salvar localmente', e);
  }
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify(info) {
  listeners.forEach((fn) => {
    try { fn(state, info); } catch (e) { console.error(e); }
  });
}

const mascarar = (obj) => {
  if (!obj || typeof obj !== 'object') return obj;
  const c = deepClone(obj);
  SENSIVEIS.forEach((k) => { if (k in c && c[k]) c[k] = '••••••'; });
  return c;
};

/**
 * Altera o estado. `fn` recebe o estado e o altera diretamente.
 * `log` (opcional): { acao, entidade, ref, descricao, antes, depois } — registrado no histórico.
 * `silencioso`: alterações automáticas (cotações) que não entram no histórico do usuário.
 */
export function mutate(fn, log = null, { silencioso = false } = {}) {
  fn(state);
  state.rev = (state.rev || 0) + 1;
  state.updatedAt = new Date().toISOString();
  if (log && !silencioso) {
    for (const l of Array.isArray(log) ? log : [log]) {
      state.log.push({
        id: uid(),
        ts: state.updatedAt,
        acao: l.acao,
        entidade: l.entidade,
        ref: l.ref || null,
        descricao: l.descricao || '',
        antes: mascarar(l.antes ?? null),
        depois: mascarar(l.depois ?? null),
      });
    }
  }
  salvarLocal();
  notify({ silencioso });
}

/** Substitui todo o estado (ex.: dados vindos do Drive) */
export function replace(novo) {
  state = migrar(novo);
  salvarLocal();
  notify({ substituido: true });
}

export function resetar() {
  state = estadoVazio();
  salvarLocal();
  notify({ substituido: true });
}
