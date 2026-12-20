// Utilitários gerais: formatação, datas, ids
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const hojeISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const toDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const isoOf = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const mesOf = (iso) => iso.slice(0, 7); // YYYY-MM

export const diasCorridos = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);

export const addDias = (iso, n) => {
  const d = toDate(iso);
  d.setDate(d.getDate() + n);
  return isoOf(d);
};

// Dias úteis (seg-sex) entre a (exclusivo) e b (inclusivo)
export const diasUteisSemana = (a, b) => {
  let n = 0;
  let d = toDate(a);
  const fim = toDate(b);
  while (d < fim) {
    d.setDate(d.getDate() + 1);
    const w = d.getDay();
    if (w !== 0 && w !== 6) n++;
  }
  return n;
};


const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export const fmtBRL = (v) => (v == null || isNaN(v) ? '—' : brl.format(v));
export const fmtNum = (v, dec = 2) =>
  v == null || isNaN(v) ? '—' : new Intl.NumberFormat('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(v);
export const fmtPct = (v, dec = 2) => (v == null || isNaN(v) || !isFinite(v) ? '—' : `${fmtNum(v * 100, dec)}%`);
export const fmtData = (iso) => (iso ? iso.split('-').reverse().join('/') : '—');
export const fmtMes = (ym) => {
  const nomes = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const [y, m] = ym.split('-');
  return `${nomes[Number(m) - 1]}/${y.slice(2)}`;
};
export const fmtDataHora = (ts) => {
  if (!ts) return 'nunca';
  const d = new Date(ts);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

// Converte "1.234,56" ou "1234.56" em número
export const parseNum = (s) => {
  if (typeof s === 'number') return s;
  if (s == null) return NaN;
  s = String(s).trim().replace(/\s/g, '').replace('R$', '').replace('%', '');
  if (s === '') return NaN;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  return Number(s);
};

export const round2 = (v) => Math.round(v * 100) / 100;

export const mesesEntre = (ymIni, ymFim) => {
  const out = [];
  let [y, m] = ymIni.split('-').map(Number);
  const [yf, mf] = ymFim.split('-').map(Number);
  while (y < yf || (y === yf && m <= mf)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return out;
};

export const ultimoDiaMes = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return isoOf(new Date(y, m, 0));
};

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const deepClone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));

export const fmtDataHoraCompleta = (ts) => {
  if (!ts) return '';
  const d = new Date(ts);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** Texto do fator de desdobramento/grupamento: 15 → "Desdobramento 1:15"; 0,1 → "Grupamento 10:1" */
export function textoFator(f) {
  f = Number(f) || 1;
  if (f >= 1) return `Desdobramento 1:${fmtNum(f, f % 1 ? 4 : 0)}`;
  const g = 1 / f;
  return `Grupamento ${fmtNum(g, Math.abs(g - Math.round(g)) < 1e-6 ? 0 : 4)}:1`;
}
