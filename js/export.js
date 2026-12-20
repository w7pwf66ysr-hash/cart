// Exportação para Excel (.xlsx) com SheetJS (carregado em vendor/xlsx.mini.min.js)
import { linhasExportacao } from './valuation.js';
import { posicoes, calcularProventos, avaliarRF, apuracaoIR, relatorioAnual, TIPOS_ATIVO, TIPOS_PROVENTO, TIPOS_OPERACAO, INDEXADORES } from './calc.js';
import { fmtDataHora, fmtDataHoraCompleta, hojeISO } from './util.js';

const dataBR = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
const r2 = (v) => (v == null || isNaN(v) ? null : Math.round(v * 100) / 100);
const r4 = (v) => (v == null || isNaN(v) ? null : Math.round(v * 10000) / 10000);

function aba(wb, nome, linhas, larguras) {
  const ws = XLSX.utils.aoa_to_sheet(linhas.length ? linhas : [['Sem dados']]);
  if (larguras) ws['!cols'] = larguras.map((w) => ({ wch: w }));
  XLSX.utils.book_append_sheet(wb, ws, nome.slice(0, 31));
}

function baixar(wb, nome) {
  XLSX.writeFile(wb, nome, { compression: true });
}

const descreverValor = (v) => {
  if (v == null) return '';
  if (typeof v !== 'object') return String(v);
  return Object.entries(v)
    .filter(([k]) => !['id', 'criadoEm'].includes(k))
    .map(([k, x]) => `${k}: ${typeof x === 'object' ? JSON.stringify(x) : x}`)
    .join('; ');
};

export function exportarCarteira(state, res) {
  const hoje = hojeISO();
  const wb = XLSX.utils.book_new();

  aba(wb, 'Posição atual', [
    ['Ticker', 'Nome', 'Tipo', 'Classe', 'Subclasse', 'Quantidade', 'Preço médio', 'Custo total', 'Cotação', 'Valor atual', 'Lucro/Prejuízo R$', 'Lucro/Prejuízo %', '% da carteira', 'DY 12m', 'Yield on cost', 'Proventos 12m'],
    ...res.ativos.map((a) => [a.ticker, a.nome, TIPOS_ATIVO[a.tipo], a.classeNome, a.subclasseNome, a.qtd, r4(a.pm), r2(a.custo), r2(a.preco), r2(a.valor), r2(a.lucro), r4(a.lucroPct), r4(a.pctCarteira), r4(a.dy12m), r4(a.yoc), r2(a.proventos12m)]),
    [],
    ['Renda fixa', 'Emissor', 'Indexador', 'Taxa', 'Classe', 'Subclasse', 'Aplicação', 'Vencimento', 'Principal', 'Valor bruto', 'IR', 'Valor líquido', 'Rendimento líquido', '% da carteira'],
    ...res.rfs.map((r) => [r.nome, r.emissor, INDEXADORES[r.indexador], Number(r.taxa), r.classeNome, r.subclasseNome, dataBR(r.dataAplicacao), dataBR(r.vencimento), r2(r.av.principal), r2(r.av.valorBruto), r2(r.av.ir), r2(r.av.valorLiquido), r2(r.av.rendimentoLiquido), r4(r.pctCarteira)]),
    [],
    ['Patrimônio', r2(res.patrimonio)], ['Custo', r2(res.custo)], ['Proventos recebidos (total líquido)', r2(res.proventosTotal)], ['Gerado em', fmtDataHora(Date.now())],
  ], [12, 28, 8, 14, 18, 11, 11, 13, 10, 13, 14, 12, 11, 9, 11, 12]);

  aba(wb, 'Operações', [
    ['Data', 'Ticker', 'Operação', 'Quantidade', 'Preço', 'Taxas', 'Total'],
    ...state.operacoes.slice().sort((a, b) => (a.data < b.data ? -1 : 1)).map((o) => [dataBR(o.data), o.ticker, TIPOS_OPERACAO[o.tipo] || o.tipo, o.qtd, o.preco, Number(o.taxas) || 0, r2(o.qtd * o.preco + (o.tipo === 'venda' ? -1 : 1) * (Number(o.taxas) || 0))]),
  ], [11, 10, 9, 11, 10, 9, 12]);

  const provs = calcularProventos(state).sort((a, b) => ((a.dataPag || a.dataCom) < (b.dataPag || b.dataCom) ? -1 : 1));
  aba(wb, 'Proventos', [
    ['Data COM', 'Data pagamento', 'Ticker', 'Tipo', 'Lançado por', 'Valor por cota', 'Quantidade', 'Informado como', 'Bruto', 'IR', 'Líquido'],
    ...provs.map((p) => [dataBR(p.dataCom), dataBR(p.dataPag), p.ticker, TIPOS_PROVENTO[p.tipo], p.modo === 'porCota' ? 'Valor por cota' : 'Valor total', p.modo === 'porCota' ? Number(p.valorPorCota) : null, p.modo === 'porCota' ? Number(p.qtd) : null, p.informadoComo === 'liquido' ? 'Líquido' : 'Bruto', r2(p.bruto), r2(p.ir), r2(p.liquido)]),
  ], [11, 13, 10, 11, 14, 12, 10, 13, 11, 9, 11]);

  const linhasRF = [['Título', 'Emissor', 'Indexador', 'Taxa', 'Aplicação', 'Vencimento', 'Valor aplicado', 'Movimento', 'Data', 'Valor', 'Rendimento', 'IR', 'Líquido']];
  for (const rf of state.rendaFixa) {
    const av = avaliarRF(state, rf, hoje);
    linhasRF.push([rf.nome, rf.emissor, INDEXADORES[rf.indexador], Number(rf.taxa), dataBR(rf.dataAplicacao), dataBR(rf.vencimento), Number(rf.valorAplicado), 'Aplicação', dataBR(rf.dataAplicacao), Number(rf.valorAplicado), null, null, null]);
    for (const r of av.resgates) linhasRF.push([rf.nome, rf.emissor, '', null, '', '', null, 'Resgate', dataBR(r.data), r2(r.valor), r2(r.rendimento), r2(r.ir), r2(r.liquido)]);
  }
  aba(wb, 'Renda fixa', linhasRF, [18, 16, 20, 7, 11, 11, 13, 11, 11, 12, 12, 10, 12]);

  aba(wb, 'IR mensal (DARF)', linhasIR(apuracaoIR(state, hoje)), [9, 14, 14, 9, 12, 12, 12, 12, 12, 10, 12, 14, 12, 12, 10]);

  aba(wb, 'Valuation', linhasExportacao(state, res), [10, 9, 9, 10, 10, 10, 11, 11, 9, 10, 10, 11, 11, 11, 7, 7, 7, 8, 8, 8, 8, 10, 10, 10]);

  aba(wb, 'Histórico de alterações', [
    ['Data/hora', 'Ação', 'Item', 'Descrição', 'Antes', 'Depois'],
    ...state.log.map((l) => [fmtDataHoraCompleta(l.ts), l.acao, l.entidade, l.descricao, descreverValor(l.antes), descreverValor(l.depois)]),
  ], [17, 11, 14, 40, 60, 60]);

  baixar(wb, `Carteira de investimentos ${hoje}.xlsx`);
}

function linhasIR(apur) {
  return [
    ['Mês', 'Vendas ações', 'Lucro ações', 'Isento?', 'Lucro ETF', 'Lucro FII', 'Base comum', 'Base FII', 'Imposto', 'IRRF', 'Acumulado anterior', 'DARF a pagar', 'Vencimento', 'Prejuízo a compensar (ações/ETF)', 'Prejuízo a compensar (FII)'],
    ...apur.map((m) => [m.ym.split('-').reverse().join('/'), r2(m.vendasAcoes), r2(m.lucroAcoes), m.isento ? 'Sim' : 'Não', r2(m.lucroEtf), r2(m.lucroFii), r2(m.baseComum), r2(m.baseFii), r2(m.impComum + m.impFii), r2(m.irrf), r2(m.acumuladoAnterior), r2(m.darf), dataBR(m.vencimento), r2(m.prejComumSaldo), r2(m.prejFiiSaldo)]),
  ];
}

export function exportarIRAnual(state, ano) {
  const rel = relatorioAnual(state, ano, hojeISO());
  const wb = XLSX.utils.book_new();
  aba(wb, 'Bens e Direitos', [
    [`Bens e Direitos — saldos pelo custo de aquisição (referência ${dataBR(rel.ref)})`],
    ['Grupo - Código', 'Ativo', 'Nome/Emissor', 'Quantidade', `Situação em 31/12/${ano - 1}`, `Situação em 31/12/${ano}`],
    ...rel.bens.map((b) => [b.codigo, b.ticker, b.nome, b.qtd, r2(b.saldoAnterior), r2(b.saldoAtual)]),
  ], [18, 14, 26, 11, 18, 18]);
  const tab = (titulo, codigo, lista) => [[`${titulo} — ${codigo}`], ['Ticker', 'Bruto', 'IR retido', 'Líquido'], ...lista.map((x) => [x.ticker, r2(x.bruto), r2(x.ir), r2(x.liquido)]), []];
  aba(wb, 'Rendimentos isentos', [
    ...tab('Dividendos', 'Rendimentos Isentos, código 09', rel.dividendos),
    ...tab('Rendimentos de FII', 'Rendimentos Isentos, código 99 (Outros)', rel.rendimentosFii),
    ['Lucro em vendas de ações até o limite mensal de isenção — Rendimentos Isentos, código 20', r2(rel.vendasIsentas)],
    [],
    ['Bonificações em ações — Rendimentos Isentos, código 18 (somar o valor ao custo em Bens e Direitos)'],
    ['Ticker', 'Data', 'Quantidade', 'Custo por ação', 'Valor'],
    ...rel.bonificacoes.map((b) => [b.ticker, dataBR(b.data), b.qtd, b.custoUnit, r2(b.valor)]),
  ], [60, 12, 12, 12]);
  aba(wb, 'Tributação exclusiva', [
    ...tab('Juros sobre capital próprio', 'Tributação Exclusiva, código 10', rel.jcp),
    ...tab('Dividendos com retenção na fonte', 'conferir informe de rendimentos', rel.dividendosRetidos),
    ...tab('Rendimentos tributáveis pagos por empresas (Rend. Trib.)', 'conferir informe de rendimentos', rel.rendTrib),
    ['Renda fixa — rendimentos de resgates (Tributação Exclusiva, código 06)'],
    ['Título', 'Emissor', 'Data', 'Rendimento bruto', 'IR', 'Líquido'],
    ...rel.rfRendimentos.map((r) => [r.titulo, r.emissor, dataBR(r.data), r2(r.bruto), r2(r.ir), r2(r.liquido)]),
  ], [40, 14, 12, 16, 12, 12]);
  aba(wb, 'Renda variável', linhasIR(rel.apuracao), [9, 14, 14, 9, 12, 12, 12, 12, 12, 10, 12, 14, 12, 12, 10]);
  aba(wb, 'Observações', [
    ['Relatório auxiliar gerado pelo app Carteira de investimentos.'],
    ['Os códigos indicados são referência; confira no programa da Receita Federal e nos informes de rendimentos das instituições.'],
    ['Renda fixa: saldos pelo valor aplicado remanescente (sem rendimentos), conforme orientação usual dos bancos.'],
    ['Alíquotas usadas: as definidas em Configurações > Alíquotas no momento da geração.'],
  ], [110]);
  baixar(wb, `IR ${ano} - Carteira de investimentos.xlsx`);
}
