// Tela Carteira (v1.2): cards, agrupamento por subclasse e tabela de ativos
import { fmtBRL, fmtPct, fmtNum, fmtData, esc } from './util.js';
import { alocacao, TIPOS_ATIVO, INDEXADORES } from './calc.js';
import { painel, serie, acumulado, rentabilidadePorAtivo } from './perf.js';

const cls = (v) => (v > 0.0000001 ? 'pos' : v < -0.0000001 ? 'neg' : '');
const sinal = (v) => (v > 0 ? '+' : '');
const s = (html) => `<span class="sens">${html}</span>`;
const pill = (v) => `<span class="pill ${v > 0.00001 ? 'p-pos' : v < -0.00001 ? 'p-neg' : ''}">${sinal(v)}${fmtPct(v)}</span>`;
export const FILTROS = { todos: 'Todos', acao: 'Ações', fii: 'FIIs', etf: 'ETFs', rf: 'Renda fixa' };

/** Monta os itens (ativos + renda fixa) com todos os percentuais */
export function itensCarteira(state, res, hoje) {
  const pn = painel(state, hoje);
  const rent = rentabilidadePorAtivo(pn);
  // rentabilidade simples (igual ao Investidor10): (valorização + lucro realizado + proventos líquidos) ÷ valor aplicado
  const provPorTicker = {};
  for (const p of res.proventos) if ((p.dataPag || p.dataCom) <= hoje) provPorTicker[p.ticker] = (provPorTicker[p.ticker] || 0) + p.liquido;
  const al = alocacao(state, res, 0);
  const metaDe = new Map(al.itens.map((i) => [i.rfId ? `rf:${i.rfId}` : `t:${i.chave}`, i]));
  const itens = [
    ...res.ativos.map((a) => ({
      chave: `t:${a.ticker}`, ticker: a.ticker, rotulo: a.ticker, nome: a.nome, tipo: a.tipo, classeId: a.classeId, classeNome: a.classeNome,
      subId: a.subclasseId || '_', subNome: a.subclasseNome, qtd: a.qtd, pm: a.pm, preco: a.preco, semCotacao: a.semCotacao,
      valor: a.valor, custo: a.custo, variacao: a.lucroPct, lucro: a.lucro, dy: a.dy12m, varDia: a.variacaoDia,
      twr: rent[`t:${a.ticker}`]?.twrTot ?? null, est: rent[`t:${a.ticker}`]?.est,
      ganho: a.lucro + (res.posicoes[a.ticker]?.lucroRealizado || 0) + (provPorTicker[a.ticker] || 0),
      aplicado: res.posicoes[a.ticker]?.aplicadoTotal || a.custo,
      proventos: provPorTicker[a.ticker] || 0,
    })),
    ...res.rfs.map((r) => ({
      chave: `rf:${r.id}`, rfId: r.id, rotulo: r.nome, nome: r.emissor || '', tipo: 'rf', classeId: r.classeId, classeNome: r.classeNome,
      subId: r.subclasseId || '_', subNome: r.subclasseNome, qtd: null, pm: null, preco: null, valor: r.valor, custo: r.custo,
      variacao: r.custo > 0 ? r.valor / r.custo - 1 : 0, lucro: r.valor - r.custo, dy: null, rf: r,
      twr: rent[`rf:${r.id}`]?.twrTot ?? null,
      ganho: r.valor + r.av.resgates.reduce((x, z) => x + z.liquido, 0) - Number(r.valorAplicado),
      aplicado: Number(r.valorAplicado),
    })),
  ];
  for (const i of itens) {
    i.rentab = i.aplicado > 0 ? i.ganho / i.aplicado : null;
    const m = metaDe.get(i.chave);
    i.metaCart = m && res.patrimonio > 0 ? m.alvo / res.patrimonio : null;
    i.metaClasse = m ? m.pesoSub * m.pesoItem : null;
    i.metaSub = m ? m.pesoItem : null;
  }
  const totClasse = {}, totSub = {};
  for (const i of itens) {
    totClasse[i.classeId] = (totClasse[i.classeId] || 0) + i.valor;
    const k = `${i.classeId}|${i.subId}`;
    totSub[k] = (totSub[k] || 0) + i.valor;
  }
  for (const i of itens) {
    i.pctCarteira = res.patrimonio > 0 ? i.valor / res.patrimonio : 0;
    i.pctClasse = totClasse[i.classeId] > 0 ? i.valor / totClasse[i.classeId] : 0;
    i.pctSub = totSub[`${i.classeId}|${i.subId}`] > 0 ? i.valor / totSub[`${i.classeId}|${i.subId}`] : 0;
  }
  return { itens, pn };
}

export const filtrarItens = (itens, f) => itens.filter((i) => f === 'todos' || i.tipo === f);

export function telaCarteira(ctx) {
  const { state, res, ui, hoje } = ctx;
  const f = ui.filtroCarteira || 'todos';
  let h = `<div class="seg">${Object.entries(FILTROS).map(([k, v]) => `<button class="${f === k ? 'ativo' : ''}" data-action="filtro" data-f="${k}">${v}</button>`).join('')}</div>`;
  const { itens: todos, pn } = itensCarteira(state, res, hoje);
  const itens = filtrarItens(todos, f);
  if (!itens.length) return { html: h + `<div class="card vazio">Nada por aqui ainda.</div>` };

  // ---- cards do topo
  const valor = itens.reduce((x, i) => x + i.valor, 0);
  const custo = itens.reduce((x, i) => x + i.custo, 0);
  const varPct = custo > 0 ? valor / custo - 1 : 0;
  const acc = acumulado(serie(pn, itens.map((i) => i.chave)));
  const al = alocacao(state, res, 0);
  let cardAloc;
  if (f === 'todos') {
    const desvios = al.linhasClasse.map((c) => ({ nome: c.nome, d: c.pct - c.metaNorm })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
    const m = desvios[0];
    cardAloc = `<div class="mini" data-action="nav" data-rota="alocacao"><div class="r">Alocação (KRAKEN)</div><div class="v ${m && Math.abs(m.d) > 0.02 ? 'neg' : 'pos'}">${m ? `${esc(m.nome)} ${sinal(m.d)}${fmtPct(m.d, 1)}` : '—'}</div><div class="s">maior desvio da meta ›</div></div>`;
  } else {
    const cid = state.config.classePadrao[f];
    const linha = al.linhasClasse.find((c) => c.id === cid);
    const atual = res.patrimonio > 0 ? valor / res.patrimonio : 0;
    const meta = linha?.metaNorm ?? 0;
    cardAloc = `<div class="mini" data-action="nav" data-rota="alocacao"><div class="r">${esc(FILTROS[f])} na carteira vs meta</div><div class="v ${Math.abs(atual - meta) > 0.02 ? (atual < meta ? 'neg' : 'pos') : ''}">${fmtPct(atual, 1)}</div><div class="s">meta ${fmtPct(meta, 1)} · ${atual < meta ? 'abaixo' : 'acima'} ${fmtPct(Math.abs(atual - meta), 1)} ›</div></div>`;
  }
  h += `<div class="grade g3" style="margin-bottom:10px">
    <div class="mini"><div class="r">Saldo</div><div class="v">${s(fmtBRL(valor))}</div><div class="s">aplicado ${s(fmtBRL(custo))}</div></div>
    <div class="mini" data-action="anoAno" data-f="${f}" data-tipo="var"><div class="r">Variação</div><div class="v grande ${cls(varPct)}">${sinal(varPct)}${fmtPct(varPct)}</div><div class="s ${cls(valor - custo)}">${s(fmtBRL(valor - custo))} · ano a ano ›</div></div>
    <div class="mini" data-action="anoAno" data-f="${f}" data-tipo="rent"><div class="r">Rentabilidade (ponderada)${acc.est ? '*' : ''}</div><div class="v grande ${cls(acc.twrTot)}">${sinal(acc.twrTot)}${fmtPct(acc.twrTot)}</div><div class="s ${cls(acc.ganhoTot)}">${s(fmtBRL(acc.ganhoTot))} · ano a ano ›</div></div>
    ${cardAloc}
  </div>`;

  // ---- destaques e posições no lucro
  const comRent = itens.filter((i) => i.rentab != null);
  if (comRent.length) {
    const ord = comRent.slice().sort((a, b) => b.rentab - a.rentab);
    const melhor = ord[0], pior = ord[ord.length - 1];
    const noLucro = comRent.filter((i) => i.rentab > 0).length;
    const pctL = noLucro / comRent.length;
    h += `<div class="grade" style="margin-bottom:10px">
      <div class="mini" data-action="ranking" data-f="${f}"><div class="r">🏆 Destaques</div>
        <div style="display:flex;justify-content:space-between;margin-top:6px;gap:8px">
          <div><div class="s">Melhor</div><b>${esc(melhor.rotulo)}</b><div>${pill(melhor.rentab)}</div></div>
          <div style="text-align:right"><div class="s">Pior</div><b>${esc(pior.rotulo)}</b><div>${pill(pior.rentab)}</div></div>
        </div></div>
      <div class="mini" data-action="ranking" data-f="${f}"><div class="r">Posições no lucro</div>
        <div class="v">${noLucro} de ${comRent.length} <span class="pill p-pos">${fmtPct(pctL, 0)}</span></div>
        <div class="barra-lp"><div style="width:${pctL * 100}%"></div></div>
        <div class="s"><span class="pos">${noLucro} no lucro</span> · <span class="neg">${comRent.length - noLucro} no prejuízo</span> ›</div></div>
    </div>`;
  }

  // ---- grupos por subclasse
  const metaSub = {};
  for (const c of al.linhasClasse) for (const sb of c.subs) metaSub[`${c.id}|${sb.id}`] = c.metaNorm * sb.pesoEfetivo;
  const grupos = {};
  for (const i of itens) (grupos[`${i.classeId}|${i.subId}`] ||= []).push(i);
  const lista = Object.entries(grupos).map(([k, its]) => ({ k, its: its.sort((a, b) => b.valor - a.valor), valor: its.reduce((x, i) => x + i.valor, 0), custo: its.reduce((x, i) => x + i.custo, 0) }))
    .sort((a, b) => b.valor - a.valor);
  for (const g of lista) {
    const i0 = g.its[0];
    const gAplic = g.its.reduce((x, i) => x + i.aplicado, 0);
    const gRent = gAplic > 0 ? g.its.reduce((x, i) => x + i.ganho, 0) / gAplic : 0;
    const gVar = g.custo > 0 ? g.valor / g.custo - 1 : 0;
    const pctCart = res.patrimonio > 0 ? g.valor / res.patrimonio : 0;
    const meta = metaSub[g.k];
    h += `<div class="grupo-cab">
      <div class="classe-cab"><b>${esc(i0.subNome)}${f === 'todos' ? ` <span class="tag">${esc(i0.classeNome)}</span>` : ''}</b><b>${s(fmtBRL(g.valor))}</b></div>
      <div class="grupo-res">
        <span>Aplicado ${s(fmtBRL(g.custo))}</span>
        <span>Variação <b class="${cls(gVar)}">${sinal(gVar)}${fmtPct(gVar)}</b></span>
        <span>Rentab. <b class="${cls(gRent)}">${sinal(gRent)}${fmtPct(gRent)}</b></span>
        <span>Carteira <b>${fmtPct(pctCart, 1)}</b>${meta != null ? ` / meta ${fmtPct(meta, 1)}` : ''}</span>
      </div></div>
      <div class="card tabela-wrap"><table class="tabela tab-ativos"><thead><tr>
        <th>Ativo</th><th class="n">Quant.</th><th class="n">Preço médio</th><th class="n">Preço atual</th><th class="n">Variação</th><th class="n">Rentab.</th><th class="n">Saldo</th><th class="n">DY</th><th class="n">% classe</th><th class="n">% subcl.</th><th class="n">% cart.</th><th class="n">Meta</th>
      </tr></thead><tbody>
      ${g.its.map((i) => i.tipo === 'rf' ? `
        <tr data-action="rf" data-id="${i.rfId}"><td><div class="tk"><span class="avatar mini-av av-rf">RF</span><span class="tk-nome"><b title="${esc(i.rotulo)}">${esc(i.rotulo)}</b><small class="so-desktop">${esc(INDEXADORES[i.rf.indexador])} ${fmtNum(Number(i.rf.taxa), 2)}${i.rf.indexador === 'pos' ? '%' : '% a.a.'} · vence ${fmtData(i.rf.vencimento)}</small></span></div></td>
          <td class="n">—</td><td class="n">${s(fmtBRL(i.custo))}</td><td class="n">—</td><td class="n">${pill(i.variacao)}</td><td class="n">${i.rentab != null ? pill(i.rentab) : '—'}</td><td class="n"><b>${s(fmtBRL(i.valor))}</b></td><td class="n">—</td>
          <td class="n">${fmtPct(i.pctClasse, 1)}</td><td class="n">${fmtPct(i.pctSub, 1)}</td><td class="n">${fmtPct(i.pctCarteira, 1)}</td><td class="n">${i.metaCart != null ? fmtPct(i.metaCart, 1) : '—'}</td></tr>` : `
        <tr data-action="tickerDet" data-t="${esc(i.ticker)}"><td><div class="tk"><span class="avatar mini-av av-${i.tipo}">${esc(i.ticker.slice(0, 4))}</span><span class="tk-nome"><b>${esc(i.ticker)}</b><small>${i.varDia != null ? `<span class="${cls(i.varDia)}">dia ${sinal(i.varDia)}${fmtPct(i.varDia)}</span>` : TIPOS_ATIVO[i.tipo]}${i.semCotacao ? ' · sem cotação' : ''}</small></span></div></td>
          <td class="n">${fmtNum(i.qtd, i.qtd % 1 ? 4 : 0)}</td><td class="n">${fmtBRL(i.pm)}</td><td class="n">${fmtBRL(i.preco)}</td><td class="n">${pill(i.variacao)}</td><td class="n">${i.rentab != null ? pill(i.rentab) : '—'}</td><td class="n"><b>${s(fmtBRL(i.valor))}</b></td><td class="n">${fmtPct(i.dy, 1)}</td>
          <td class="n">${fmtPct(i.pctClasse, 1)}</td><td class="n">${fmtPct(i.pctSub, 1)}</td><td class="n">${fmtPct(i.pctCarteira, 1)}</td><td class="n">${i.metaCart != null ? fmtPct(i.metaCart, 1) : '—'}</td></tr>`).join('')}
      </tbody></table></div>`;
  }
  h += `<div class="pequeno muted" style="margin:6px 4px">Variação = preço atual vs preço médio. Rentab. (tabela e grupos) = (valorização + proventos líquidos + lucro realizado) ÷ valor aplicado, como no Investidor10. O card "Rentabilidade (ponderada)" usa o retorno ponderado no tempo, que desconta o efeito de aportes e vendas. Meta = % alvo do ativo na carteira pelo KRAKEN.${acc.est ? ' * Há meses sem cotação histórica (preço estimado pela última operação).' : ''}</div>`;
  return { html: h };
}
