// Detalhe do ativo (tela), ano a ano e ranking (folhas)
import * as store from './store.js';
import { fmtBRL, fmtPct, fmtNum, fmtData, fmtMes, esc, mesOf, addDias, hojeISO, parseNum, textoFator } from './util.js';
import { abrirFolha, grafico } from './ui.js';
import { posicoes, TIPOS_ATIVO, TIPOS_PROVENTO, TIPOS_OPERACAO, cdiMes, dividendosPorCota12m } from './calc.js';
import { serie, acumulado, anoAno, retornosPorCota, simular } from './perf.js';
import { itensCarteira, filtrarItens, FILTROS } from './carteira.js';
import { cardValuation } from './valuation.js';

const cls = (v) => (v > 0.0000001 ? 'pos' : v < -0.0000001 ? 'neg' : '');
const sinal = (v) => (v > 0 ? '+' : '');
const s = (html) => `<span class="sens">${html}</span>`;
const pill = (v) => (v == null ? '—' : `<span class="pill ${v > 0.00001 ? 'p-pos' : v < -0.00001 ? 'p-neg' : ''}">${sinal(v)}${fmtPct(v)}</span>`);
const kv = (k, v) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`;

let app = null;
export const initDetalhes = (a) => { app = a; };

// ---------------------------------------------------------------- Ano a ano
export function folhaAnoAno(f, tipo) {
  const state = store.get();
  const hoje = hojeISO();
  const res = app.resumo();
  const { itens, pn } = itensCarteira(state, res, hoje);
  const sel = filtrarItens(itens, f);
  const se = serie(pn, sel.map((i) => i.chave));
  const anos = anoAno(state, pn, se, hoje);
  const tot = acumulado(se);
  let cdiT = 1, temCdi = false;
  for (const m of se) { const c = cdiMes(state, m.ym, hoje); if (c != null) { cdiT *= 1 + c; temCdi = true; } }
  const linha = (rot, a, cdi, ibov) => `<tr><td><b>${rot}</b>${a.est ? '*' : ''}</td>
    <td class="n">${pill(a.twrVar)}</td><td class="n ${cls(a.ganhoVar)}">${s(fmtBRL(a.ganhoVar))}</td>
    <td class="n">${pill(a.twrTot)}</td><td class="n ${cls(a.ganhoTot)}">${s(fmtBRL(a.ganhoTot))}</td>
    <td class="n">${cdi != null ? fmtPct(cdi) : '—'}</td><td class="n">${ibov != null ? fmtPct(ibov) : '—'}</td></tr>`;
  const html = `
    <div class="pequeno muted" style="margin-bottom:10px">${esc(FILTROS[f])} · ${tipo === 'var' ? 'Variação = só preço' : 'Rentabilidade = preço + proventos + realizado'}, ponderadas no tempo (aportes e vendas não distorcem o percentual).</div>
    <div class="card tabela-wrap"><table class="tabela tab-ativos"><thead><tr><th>Ano</th><th class="n">Variação</th><th class="n">Variação R$</th><th class="n">Rentab.</th><th class="n">Rentab. R$</th><th class="n">CDI</th><th class="n">Ibovespa</th></tr></thead><tbody>
      ${anos.map((a) => linha(a.ano + (a.meses < 12 && a.ano === hoje.slice(0, 4) ? ' (até hoje)' : ''), a, a.cdi, a.ibov)).join('')}
      ${linha(`Desde ${tot.desde ? fmtMes(tot.desde) : '—'}`, tot, temCdi ? cdiT - 1 : null, null)}
    </tbody></table></div>
    <div class="secao-titulo">Mês a mês</div>
    <div class="card"><div class="grafico"><canvas id="gAnoMes"></canvas></div></div>
    ${tot.est ? '<div class="aviso alerta"><div><b>* Meses com preço estimado</b>Sem cotação histórica importada, o app usa o preço da última operação. Importe em Mais → Importar dados → Cotação histórica.</div></div>' : ''}
    ${anos.some((a) => a.ibov == null) ? '<div class="pequeno muted">Ibovespa: importe a cotação histórica com o ticker IBOV para comparar.</div>' : ''}`;
  abrirFolha(tipo === 'var' ? 'Variação ano a ano' : 'Rentabilidade ano a ano', html, () => {
    const ult = se.slice(-24);
    grafico('gAnoMes', {
      type: 'bar',
      data: { labels: ult.map((m) => fmtMes(m.ym)), datasets: [{ label: tipo === 'var' ? 'Variação' : 'Rentabilidade', data: ult.map((m) => (tipo === 'var' ? m.retVar : m.retTot) * 100), backgroundColor: ult.map((m) => ((tipo === 'var' ? m.retVar : m.retTot) >= 0 ? '#22c55e' : '#f05252')) }] },
      options: { plugins: { legend: { display: false }, tooltip: { callbacks: { label: (it) => `${fmtNum(it.parsed.y, 2)}%` } } }, scales: { y: { ticks: { callback: (v) => fmtNum(v, 1) + '%' } } } },
    });
  });
}

// ---------------------------------------------------------------- Ranking (destaques / lucro × prejuízo)
export function folhaRanking(f) {
  const state = store.get();
  const { itens } = itensCarteira(state, app.resumo(), hojeISO());
  const sel = filtrarItens(itens, f).filter((i) => i.rentab != null).sort((a, b) => b.rentab - a.rentab);
  const lucro = sel.filter((i) => i.rentab > 0);
  const prej = sel.filter((i) => i.rentab <= 0);
  const linhas = (l) => l.map((i) => `<div class="item" ${i.tipo === 'rf' ? `data-action="rf" data-id="${i.rfId}"` : `data-action="tickerDet" data-t="${esc(i.ticker)}"`}>
      <div class="avatar av-${i.tipo}">${esc((i.ticker || 'RF').slice(0, 4))}</div>
      <div class="meio"><div class="t1">${esc(i.rotulo)}</div><div class="t2">Variação ${sinal(i.variacao)}${fmtPct(i.variacao)} · saldo ${s(fmtBRL(i.valor))}</div></div>
      <div class="dir">${pill(i.rentab)}</div></div>`).join('') || '<div class="vazio">Nenhum</div>';
  abrirFolha(`Rentabilidade — ${esc(FILTROS[f])}`, `
    <div class="pequeno muted" style="margin-bottom:10px">Ordenado pela rentabilidade: (valorização + proventos líquidos + lucro realizado) ÷ valor aplicado.</div>
    <div class="secao-titulo"><span class="pos">No lucro (${lucro.length})</span></div><div class="lista">${linhas(lucro)}</div>
    <div class="secao-titulo"><span class="neg">No prejuízo (${prej.length})</span></div><div class="lista">${linhas(prej.reverse())}</div>`);
}

// ---------------------------------------------------------------- Tela do ativo
export function telaTicker(ctx) {
  const { state, res, ui, hoje } = ctx;
  const t = ui.ticker;
  const cad = state.ativos[t] || {};
  const pos = posicoes(state)[t];
  const { itens, pn } = itensCarteira(state, res, hoje);
  const it = itens.find((i) => i.ticker === t);
  const acc = acumulado(serie(pn, [`t:${t}`]));
  const provs = res.proventos.filter((p) => p.ticker === t).sort((a, b) => ((b.dataPag || '') > (a.dataPag || '') ? 1 : -1));
  const ops = state.operacoes.filter((o) => o.ticker === t).sort((a, b) => (b.data > a.data ? 1 : -1));
  const cot = state.cotacoes[t];
  const preco = cot?.preco ?? pos?.pm ?? 0;
  const dpc = dividendosPorCota12m(state, t, hoje);
  const provTotal = provs.filter((p) => (p.dataPag || p.dataCom) <= hoje).reduce((x, p) => x + p.liquido, 0);
  const prov12 = provs.filter((p) => (p.dataPag || p.dataCom) <= hoje && (p.dataPag || p.dataCom) >= addDias(hoje, -365)).reduce((x, p) => x + p.liquido, 0);
  const simValor = ui.simValor || 1000;
  const simAnos = ui.simAnos || 5;

  let h = `<div class="card">
    <div class="classe-cab"><div><div style="font-size:22px;font-weight:800">${esc(t)}</div><div class="muted pequeno">${esc(cad.nome || cot?.nome || '')}</div></div>
      <div style="text-align:right"><div style="font-size:20px;font-weight:700">${fmtBRL(preco)}</div>${cot?.variacao != null ? `<div class="pequeno ${cls(cot.variacao)}">dia ${sinal(cot.variacao)}${fmtPct(cot.variacao)}</div>` : '<div class="pequeno muted">sem cotação</div>'}</div></div>
    <div style="margin-top:8px"><span class="tag">${TIPOS_ATIVO[cad.tipo] || '—'}</span> <span class="tag">${esc(it?.classeNome || '')}</span> <span class="tag">${esc(it?.subNome || '')}</span></div>
  </div>
  <div class="grade g3" style="margin-bottom:10px">
    <div class="mini"><div class="r">Quantidade</div><div class="v">${fmtNum(pos?.qtd || 0, (pos?.qtd || 0) % 1 ? 4 : 0)}</div><div class="s">PM ${fmtBRL(pos?.pm || 0)}</div></div>
    <div class="mini"><div class="r">Valor atual</div><div class="v">${s(fmtBRL(it?.valor || 0))}</div><div class="s">aplicado ${s(fmtBRL(pos?.custo || 0))}</div></div>
    <div class="mini"><div class="r">Variação</div><div class="v grande ${cls(it?.variacao)}">${it ? sinal(it.variacao) + fmtPct(it.variacao) : '—'}</div><div class="s ${cls(it?.lucro)}">${s(fmtBRL(it?.lucro || 0))}</div></div>
    <div class="mini"><div class="r">Rentabilidade</div><div class="v grande ${cls(it?.rentab)}">${it?.rentab != null ? sinal(it.rentab) + fmtPct(it.rentab) : '—'}</div><div class="s ${cls(it?.ganho)}">${s(fmtBRL(it?.ganho || 0))} · ponderada ${acc.est ? '*' : ''}${fmtPct(acc.twrTot)}</div></div>
    <div class="mini"><div class="r">DY 12m / YoC</div><div class="v">${fmtPct(preco > 0 ? dpc / preco : 0)}</div><div class="s">YoC ${fmtPct(pos?.pm ? dpc / pos.pm : 0)}</div></div>
    <div class="mini"><div class="r">Proventos</div><div class="v">${s(fmtBRL(prov12))}</div><div class="s">12m · total ${s(fmtBRL(provTotal))}</div></div>
  </div>
  <div class="card">
    ${kv('% na classe', it ? `${fmtPct(it.pctClasse, 2)} <span class="muted">· meta ${it.metaClasse != null ? fmtPct(it.metaClasse, 2) : '—'}</span>` : '—')}${kv('% na subclasse', it ? `${fmtPct(it.pctSub, 2)} <span class="muted">· meta ${it.metaSub != null ? fmtPct(it.metaSub, 2) : '—'}</span>` : '—')}${kv('% na carteira', it ? `${fmtPct(it.pctCarteira, 2)} <span class="muted">· meta ${it.metaCart != null ? fmtPct(it.metaCart, 2) : '—'}</span>` : '—')}
    ${kv('Primeira compra', fmtData(pos?.primeiraCompra))}${kv('Última compra', fmtData(pos?.ultimaCompra))}
    ${kv('Lucro realizado (vendas)', s(fmtBRL(pos?.lucroRealizado || 0)))}
  </div>
  <div class="botoes"><button class="btn sec" data-tk="compra">Comprar</button><button class="btn sec" data-tk="venda">Vender</button></div>
  <div class="botoes"><button class="btn sec" data-tk="provento">Lançar provento</button><button class="btn sec" data-tk="editar">Editar ativo</button></div>
  ${cardValuation(state, res, t, hoje)}

  <div class="secao-titulo">Proventos recebidos por mês</div><div class="card"><div class="grafico"><canvas id="gTkProv"></canvas></div></div>
  <div class="secao-titulo">Variação mensal da cotação</div><div class="card"><div class="grafico"><canvas id="gTkVar"></canvas></div><div class="pequeno muted" id="avTkVar"></div></div>
  <div class="secao-titulo">Rentabilidade × CDI × Ibovespa (por cota, com proventos)</div><div class="card"><div class="grafico"><canvas id="gTkRent"></canvas></div></div>

  <div class="secao-titulo">Simulador</div>
  <div class="card">
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;align-items:end">
      <div class="campo" style="margin:0"><label>Se você tivesse investido (R$)</label><input id="simValor" inputmode="decimal" value="${fmtNum(simValor)}"></div>
      <div class="campo" style="margin:0"><label>há</label><select id="simAnos">${[1, 2, 3, 5, 10].map((n) => `<option value="${n}" ${n === simAnos ? 'selected' : ''}>${n} ano${n > 1 ? 's' : ''}</option>`).join('')}</select></div>
    </div>
    <button class="btn" data-tk="simular" style="margin-top:10px">Calcular</button>
    <div id="simRes" style="margin-top:12px"></div>
    <div class="grafico" style="margin-top:8px"><canvas id="gTkSim"></canvas></div>
    <div class="pequeno muted" style="margin-top:6px">*Considera o reinvestimento dos proventos e das bonificações (base de dividendos) e a cotação histórica importada.</div>
  </div>

  <div class="secao-titulo">Operações</div>
  <div class="lista">${ops.map((o) => `<div class="item" data-action="operacao" data-id="${o.id}"><div class="meio"><div class="t1">${TIPOS_OPERACAO[o.tipo]}${o.importacaoId ? ' <span class="tag">B3</span>' : ''}</div><div class="t2">${fmtData(o.data)} · ${o.tipo === 'desdobramento' ? textoFator(o.fator) : `${fmtNum(o.qtd, o.qtd % 1 ? 4 : 0)} × ${fmtBRL(o.preco)}`}</div></div><div class="dir"><b class="${o.tipo === 'venda' ? 'neg' : ''}">${o.tipo === 'desdobramento' ? '—' : fmtBRL(o.qtd * o.preco)}</b></div></div>`).join('') || '<div class="vazio">Sem operações</div>'}</div>
  <div class="secao-titulo">Proventos</div>
  <div class="lista">${provs.slice(0, 60).map((p) => `<div class="item" ${p.origem === 'base' ? `data-action="baseItem" data-id="${p.baseId}"` : `data-action="provento" data-id="${p.id}"`}><div class="meio"><div class="t1">${TIPOS_PROVENTO[p.tipo] || p.tipo} ${p.origem === 'base' ? '<span class="tag az">base</span>' : '<span class="tag am">manual</span>'}</div><div class="t2">Pag. ${fmtData(p.dataPag)} · ${fmtNum(p.qtd, 0)} × ${fmtNum(Number(p.valorPorCota), 4)}${p.ir > 0 ? ` · IR ${fmtBRL(p.ir)}` : ''}</div></div><div class="dir"><b class="pos">${s(fmtBRL(p.liquido))}</b></div></div>`).join('') || '<div class="vazio">Sem proventos</div>'}</div>`;

  const montar = (raiz) => {
    raiz.querySelectorAll('[data-tk]').forEach((b) => b.addEventListener('click', () => {
      const a = b.dataset.tk;
      if (a === 'compra' || a === 'venda') app.forms.formOperacao(null, { tipo: a, ticker: t });
      else if (a === 'provento') app.forms.formProvento(null, { ticker: t });
      else if (a === 'editar') app.forms.formAtivo(t);
      else if (a === 'simular') {
        ui.simValor = parseNum(raiz.querySelector('#simValor').value) || 1000;
        ui.simAnos = Number(raiz.querySelector('#simAnos').value) || 5;
        desenharSim();
      }
    }));
    // proventos por mês (últimos 24)
    const meses = [];
    for (let i = 23; i >= 0; i--) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); meses.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); }
    const pm = {};
    provs.filter((p) => (p.dataPag || p.dataCom) <= hoje).forEach((p) => { const k = mesOf(p.dataPag || p.dataCom); pm[k] = (pm[k] || 0) + p.liquido; });
    grafico('gTkProv', { type: 'bar', data: { labels: meses.map(fmtMes), datasets: [{ label: 'Proventos líquidos', data: meses.map((m) => pm[m] || 0), backgroundColor: '#22c55e' }] }, options: { plugins: { legend: { display: false } } } });
    const rc = retornosPorCota(state, t, hoje).slice(-24);
    if (rc.length < 2) raiz.querySelector('#avTkVar').textContent = `Importe a cotação histórica de ${t} para ver a variação mensal.`;
    grafico('gTkVar', { type: 'bar', data: { labels: rc.map((m) => fmtMes(m.ym)), datasets: [{ label: 'Variação', data: rc.map((m) => m.var * 100), backgroundColor: rc.map((m) => (m.var >= 0 ? '#2f80ed' : '#f05252')) }] },
      options: { plugins: { legend: { display: false }, tooltip: { callbacks: { label: (x) => `${fmtNum(x.parsed.y, 2)}%` } } }, scales: { y: { ticks: { callback: (v) => fmtNum(v, 0) + '%' } } } } });
    let a = 1, c = 1, ib = 1;
    const ibIni = rc.length ? pn?.ibov(addDias(`${rc[0].ym}-01`, -1)) : null;
    const pts = rc.map((m) => {
      a *= 1 + m.tot; c *= 1 + (cdiMes(state, m.ym, hoje) || 0);
      const fim = pn?.fimMes(m.ym);
      const ibF = fim ? pn.ibov(fim) : null;
      return { a: (a - 1) * 100, c: (c - 1) * 100, i: ibIni && ibF ? (ibF / ibIni - 1) * 100 : null };
    });
    grafico('gTkRent', { type: 'line', data: { labels: rc.map((m) => fmtMes(m.ym)), datasets: [
      { label: t, data: pts.map((p) => p.a), borderColor: '#f05252', tension: .25, pointRadius: 0 },
      { label: 'CDI', data: pts.map((p) => p.c), borderColor: '#9fb0d3', tension: .25, pointRadius: 0 },
      { label: 'Ibovespa', data: pts.map((p) => p.i), borderColor: '#f5b942', tension: .25, pointRadius: 0, spanGaps: true },
    ] }, options: { scales: { y: { ticks: { callback: (v) => fmtNum(v, 0) + '%' } } }, plugins: { tooltip: { callbacks: { label: (x) => `${x.dataset.label}: ${fmtNum(x.parsed.y, 2)}%` } } } } });

    function desenharSim() {
      const v = ui.simValor || 1000, n = ui.simAnos || 5;
      const r = simular(state, t, v, n * 12, hoje);
      const box = raiz.querySelector('#simRes');
      if (r.erro) { box.innerHTML = `<div class="aviso alerta"><div>${esc(r.erro)}</div></div>`; return; }
      if (r.semCdi && app.garantirIndices) app.garantirIndices(`${r.ini}-01`).then((ok) => { if (ok) desenharSim(); });
      const linhaR = (cor, rot, valor) => `<div class="sim-linha"><span class="sim-tag" style="background:${cor}">${rot}</span><span>${fmtBRL(v)} em ${rot} você teria <b>${valor != null ? fmtBRL(valor) : '—'}</b></span></div>`;
      box.innerHTML = `${r.aviso ? `<div class="pequeno muted" style="margin-bottom:6px">${esc(r.aviso)}</div>` : ''}
        <div style="font-size:15px;margin-bottom:8px">Hoje você teria <b class="pos">${fmtBRL(r.final.ativo)}</b> (${sinal(r.final.ativo / v - 1)}${fmtPct(r.final.ativo / v - 1)})</div>
        ${linhaR('#f05252', t, r.final.ativo)}${linhaR('#47607f', 'CDI', r.final.cdi)}${linhaR('#d9824f', 'IBOV', r.final.ibov)}
        ${r.semIbov ? '<div class="pequeno muted">Ibovespa: importe a cotação histórica com o ticker IBOV.</div>' : ''}`;
      grafico('gTkSim', { type: 'line', data: { labels: r.pontos.map((p) => fmtMes(p.ym)), datasets: [
        { label: t, data: r.pontos.map((p) => (p.ativo / v - 1) * 100), borderColor: '#f05252', tension: .2, pointRadius: 0 },
        { label: 'CDI', data: r.pontos.map((p) => (p.cdi / v - 1) * 100), borderColor: '#47607f', tension: .2, pointRadius: 0 },
        { label: 'Ibovespa', data: r.pontos.map((p) => (p.ibov != null ? (p.ibov / v - 1) * 100 : null)), borderColor: '#d9824f', tension: .2, pointRadius: 0, spanGaps: true },
      ] }, options: { scales: { y: { ticks: { callback: (x) => fmtNum(x, 0) + '%' } } }, plugins: { tooltip: { callbacks: { label: (x) => `${x.dataset.label}: ${fmtNum(x.parsed.y, 2)}%` } } } } });
    }
    desenharSim();
  };
  return { html: h, montar };
}
