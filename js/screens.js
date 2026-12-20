// Telas principais
import { fmtBRL, fmtPct, fmtNum, fmtData, fmtMes, fmtDataHoraCompleta, esc, mesOf, addDias, hojeISO, textoFator } from './util.js';
import { ICONES, grafico, CORES } from './ui.js';
import { painel, serie } from './perf.js';
import { proventosPorMes, cdiMes, alocacao, apuracaoIR, calcularProventos, TIPOS_ATIVO, TIPOS_PROVENTO, TIPOS_OPERACAO, TIPOS_BASE, INDEXADORES } from './calc.js';

const cls = (v) => (v > 0.0000001 ? 'pos' : v < -0.0000001 ? 'neg' : '');
const sinal = (v) => (v > 0 ? '+' : '');
const s = (html) => `<span class="sens">${html}</span>`;
const avatar = (tipo, txt) => `<div class="avatar av-${tipo}">${esc(txt)}</div>`;

// ============================================================ INÍCIO
const posLeg = () => (window.innerWidth < 600 ? 'bottom' : 'right');

export function telaInicio(ctx) {
  const { state, res, hoje, avisos, ui } = ctx;
  const semDados = !state.operacoes.length && !state.rendaFixa.length;
  let h = avisos.map((a) => `<div class="aviso ${a.tipo}"><div><b>${a.titulo}</b>${a.texto}${a.acao ? ` <a href="#" data-action="${a.acao}">${a.rotuloAcao}</a>` : ''}</div></div>`).join('');

  const varDia = res.ativos.reduce((acc, a) => acc + (a.variacaoDia != null ? a.valor - a.valor / (1 + a.variacaoDia) : 0), 0);
  h += `<div class="card hero">
    <div class="rotulo">Patrimônio total <button class="olho" data-action="olho" aria-label="Ocultar valores">${ICONES.olho}</button></div>
    <div class="valor-grande">${s(fmtBRL(res.patrimonio))}</div>
    <div class="linha"><span>Valor aplicado (custo)</span><span>${s(fmtBRL(res.custo))}</span></div>
    <div class="linha"><span>Valorização não realizada</span><span>${s(`${sinal(res.lucroNaoRealizado)}${fmtBRL(res.lucroNaoRealizado)}`)} (${fmtPct(res.custo ? res.lucroNaoRealizado / res.custo : 0)})</span></div>
    <div class="linha" style="align-items:flex-end"><span>Retorno total<br><small style="opacity:.75">valorização + proventos + realizado</small></span><span>${s(fmtBRL(res.retorno))} (${fmtPct(res.retornoPct)})</span></div>
  </div>`;

  if (semDados) {
    h += `<div class="card vazio"><div class="grande">📈</div>Nenhum ativo lançado ainda.<br>Toque em <b>+</b> para registrar sua primeira compra ou aplicação.</div>`;
    return { html: h };
  }

  h += `<div class="grade">
    <div class="mini"><div class="r">Proventos no mês</div><div class="v pos">${s(fmtBRL(res.proventosMes))}</div><div class="s">${fmtMes(mesOf(hoje))}</div></div>
    <div class="mini"><div class="r">Proventos 12 meses</div><div class="v">${s(fmtBRL(res.proventos12m))}</div><div class="s">média ${s(fmtBRL(res.mediaProventos12m))}/mês</div></div>
    <div class="mini"><div class="r">Variação do dia (renda variável)</div><div class="v ${cls(varDia)}">${s(`${sinal(varDia)}${fmtBRL(varDia)}`)}</div><div class="s">${res.valorRV ? fmtPct(varDia / (res.valorRV - varDia)) : '—'}</div></div>
    <div class="mini"><div class="r">Yield on cost (12m)</div><div class="v">${fmtPct(res.yocCarteira)}</div><div class="s">proventos ÷ custo RV</div></div>
    <div class="mini"><div class="r">Lucro realizado</div><div class="v ${cls(res.realizado)}">${s(fmtBRL(res.realizado))}</div><div class="s">vendas e resgates</div></div>
    <div class="mini"><div class="r">Proventos (total)</div><div class="v">${s(fmtBRL(res.proventosTotal))}</div><div class="s">líquidos recebidos</div></div>
  </div>`;

  // ---- séries mensais reconstruídas (operações + cotação histórica + renda fixa)
  const pn = painel(state, hoje);
  const todasChaves = pn ? Object.keys(pn.itens) : [];
  const serieTot = pn ? serie(pn, todasChaves) : [];
  const anosDisp = [...new Set(serieTot.map((m) => m.ym.slice(0, 4)))].sort().reverse();
  const anoAtual = hoje.slice(0, 4);
  const selAnos = ui.anosHome === 'tudo' ? anosDisp : (ui.anosHome && ui.anosHome.length ? ui.anosHome : [anoAtual]).filter((a) => anosDisp.includes(a));
  const serieSel = serieTot.filter((m) => selAnos.includes(m.ym.slice(0, 4)));
  h += `<div class="secao-titulo">Período dos gráficos</div><div class="chips">
    ${anosDisp.map((a) => `<button class="chip ${ui.anosHome !== 'tudo' && selAnos.includes(a) ? 'ativo' : ''}" data-action="anoHome" data-ano="${a}">${a}</button>`).join('')}
    <button class="chip ${ui.anosHome === 'tudo' ? 'ativo' : ''}" data-action="anoHome" data-ano="tudo">Desde o início</button></div>`;
  h += `<div class="secao-titulo">Evolução do patrimônio</div><div class="card"><div class="grafico" ><canvas id="gEvolucao"></canvas></div><div class="pequeno muted" style="margin-top:6px">Patrimônio no fim de cada mês × valor aplicado (aportes − retiradas).${serieSel.some((m) => m.est) ? ' Meses sem cotação histórica usam o preço da última operação.' : ''}</div></div>`;
  h += `<div class="secao-titulo">Rendimento mensal (valorização + proventos)</div><div class="card"><div class="grafico"><canvas id="gRendimento"></canvas></div></div>`;
  h += `<div class="secao-titulo">Proventos por mês</div><div class="card"><div class="grafico"><canvas id="gProventos"></canvas></div></div>`;
  h += `<div class="secao-titulo">Valorização por mês</div><div class="card"><div class="grafico"><canvas id="gValorizacao"></canvas></div></div>`;
  h += `<div class="secao-titulo">Rentabilidade acumulada × CDI × Ibovespa</div><div class="card"><div class="grafico"><canvas id="gComparacao"></canvas></div><div class="pequeno muted" style="margin-top:6px">Rentabilidade ponderada no tempo (aportes e vendas não distorcem o percentual).</div></div>`;
  const alH = alocacao(state, res, 0);
  const metaClasse = Object.fromEntries(alH.linhasClasse.map((c) => [c.id, c.metaNorm]));
  const metaSubNome = Object.fromEntries(alH.linhasClasse.map((c) => [c.id, Object.fromEntries(c.subs.map((sb) => [sb.nome, sb.pesoEfetivo]))]));
  h += `<div class="secao-titulo">Distribuição por classe</div><div class="card"><div class="grafico rosca"><canvas id="gClasses"></canvas></div></div>`;
  const classesComValor = Object.values(res.porClasse).filter((c) => c.valor > 0);
  if (classesComValor.length) {
    h += `<div class="secao-titulo">Distribuição por subclasse</div><div class="grade-roscas">${classesComValor.map((c, i) => `
      <div class="card"><div class="classe-cab"><b>${esc(c.nome)}</b><span class="pequeno muted">${fmtPct(c.pct, 1)} da carteira · meta ${fmtPct(metaClasse[c.id] ?? 0, 1)}</span></div><div class="grafico baixo rosca"><canvas id="gSub${i}"></canvas></div></div>`).join('')}</div>`;
  }
  const top = res.ativos.slice().sort((a, b) => b.valor - a.valor).slice(0, 8);
  if (top.length) {
    h += `<div class="secao-titulo"><span>Maiores posições</span><a href="#" data-action="nav" data-rota="carteira" class="pequeno">ver carteira ›</a></div><div class="lista">${top.map((a) => `
      <div class="item" data-action="tickerDet" data-t="${esc(a.ticker)}">${avatar(a.tipo, a.ticker.slice(0, 4))}
        <div class="meio"><div class="t1">${esc(a.ticker)}</div><div class="t2">${esc(a.subclasseNome)} · ${fmtPct(a.pctCarteira, 1)} da carteira</div></div>
        <div class="dir"><div class="t1">${s(fmtBRL(a.valor))}</div><div class="pequeno ${cls(a.lucroPct)}">${sinal(a.lucroPct)}${fmtPct(a.lucroPct)}</div></div></div>`).join('')}</div>`;
  }

  const montar = () => {
    const labels = serieSel.map((x) => fmtMes(x.ym));
    grafico('gEvolucao', {
      type: 'line',
      data: { labels, datasets: [
        { label: 'Patrimônio', data: serieSel.map((m) => m.vFim), borderColor: '#2f80ed', backgroundColor: 'rgba(47,128,237,.15)', fill: true, tension: .25, pointRadius: serieSel.length > 36 ? 0 : 2 },
        { label: 'Aplicado', data: serieSel.map((m) => m.aplicado), borderColor: '#9fb0d3', borderDash: [5, 4], pointRadius: 0, tension: .25 },
      ] },
      options: { scales: { y: { ticks: { callback: (v) => 'R$ ' + fmtNum(v / 1000, 1) + 'k' } } }, plugins: { tooltip: { callbacks: { label: (it) => `${it.dataset.label}: ${fmtBRL(it.parsed.y)}` } } } },
    });
    grafico('gRendimento', {
      type: 'bar',
      data: { labels, datasets: [
        { label: 'Valorização', data: serieSel.map((m) => m.ganhoTot - m.renda), backgroundColor: '#2f80ed', stack: 's' },
        { label: 'Proventos', data: serieSel.map((m) => m.renda), backgroundColor: '#22c55e', stack: 's' },
      ] },
      options: { scales: { x: { stacked: true }, y: { stacked: true } }, plugins: { tooltip: { callbacks: { footer: (it) => 'Total: ' + fmtBRL(it.reduce((a, b) => a + b.parsed.y, 0)) } } } },
    });
    const pm = proventosPorMes(res.proventos.filter((p) => (p.dataPag || p.dataCom) <= hoje));
    const mesesP = serieSel.map((m) => m.ym);
    grafico('gProventos', {
      type: 'bar',
      data: { labels: mesesP.map(fmtMes), datasets: Object.entries(TIPOS_PROVENTO).map(([k, nome], i) => ({ label: nome, data: mesesP.map((m) => pm[m]?.[k] || 0), backgroundColor: ['#22c55e', '#f5b942', '#14b8a6', '#fb923c', '#a78bfa'][i], stack: 'p' })) },
      options: { scales: { x: { stacked: true }, y: { stacked: true } } },
    });
    grafico('gValorizacao', {
      type: 'bar',
      data: { labels, datasets: [{ label: 'Valorização (R$)', data: serieSel.map((m) => m.ganhoVar), backgroundColor: serieSel.map((m) => (m.ganhoVar >= 0 ? '#2f80ed' : '#f05252')) }] },
      options: { plugins: { legend: { display: false }, tooltip: { callbacks: { label: (it) => `${fmtBRL(it.parsed.y)} (${fmtPct(serieSel[it.dataIndex].retVar)})` } } } },
    });
    let acC = 1, acI = 1;
    const ib0 = serieSel.length && pn ? pn.ibov(addDias(`${serieSel[0].ym}-01`, -1)) : null;
    const comp = serieSel.map((m) => {
      acC *= 1 + m.retTot; acI *= 1 + (cdiMes(state, m.ym, hoje) || 0);
      const ib = pn.ibov(pn.fimMes(m.ym));
      return { c: (acC - 1) * 100, i: (acI - 1) * 100, b: ib0 && ib ? (ib / ib0 - 1) * 100 : null };
    });
    grafico('gComparacao', {
      type: 'line',
      data: { labels, datasets: [
        { label: 'Carteira', data: comp.map((x) => x.c), borderColor: '#2f80ed', tension: .25, pointRadius: 0 },
        { label: 'CDI', data: comp.map((x) => x.i), borderColor: '#22c55e', tension: .25, pointRadius: 0 },
        { label: 'Ibovespa', data: comp.map((x) => x.b), borderColor: '#f5b942', tension: .25, pointRadius: 0, spanGaps: true },
      ] },
      options: { scales: { y: { ticks: { callback: (v) => fmtNum(v, 1) + '%' } } }, plugins: { tooltip: { callbacks: { label: (it) => `${it.dataset.label}: ${fmtNum(it.parsed.y, 2)}%` } } } },
    });
    const pc = Object.values(res.porClasse).filter((c) => c.valor > 0);
    grafico('gClasses', {
      type: 'doughnut',
      data: { labels: pc.map((c) => c.nome), datasets: [{ data: pc.map((c) => c.valor), backgroundColor: CORES, borderColor: '#152038', borderWidth: 2 }] },
      options: { cutout: '62%', plugins: { legend: { position: posLeg(), labels: { generateLabels: (ch) => pc.map((c, k) => ({ text: `${c.nome} ${fmtPct(c.pct, 0)} · meta ${fmtPct(metaClasse[c.id] ?? 0, 0)}`, fillStyle: CORES[k % CORES.length], strokeStyle: CORES[k % CORES.length], index: k, pointStyle: 'circle', fontColor: '#c9d5ef' })) } },
        tooltip: { callbacks: { label: (it) => `${it.label}: ${fmtBRL(it.parsed)} (${fmtPct(it.parsed / res.patrimonio)} · meta ${fmtPct(metaClasse[pc[it.dataIndex].id] ?? 0)})` } } } },
    });
    classesComValor.forEach((c, i) => {
      const subs = Object.entries(c.subs).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
      grafico(`gSub${i}`, {
        type: 'doughnut',
        data: { labels: subs.map(([n]) => n), datasets: [{ data: subs.map(([, v]) => v), backgroundColor: CORES, borderColor: '#152038', borderWidth: 2 }] },
        options: { cutout: '58%', plugins: { legend: { position: posLeg(), labels: { generateLabels: (ch) => ch.data.labels.map((l, k) => ({ text: `${l} ${fmtPct(ch.data.datasets[0].data[k] / c.valor, 0)} · meta ${metaSubNome[c.id]?.[l] != null ? fmtPct(metaSubNome[c.id][l], 0) : '—'}`, fillStyle: CORES[k % CORES.length], strokeStyle: CORES[k % CORES.length], index: k, pointStyle: 'circle', fontColor: '#c9d5ef' })) } },
          tooltip: { callbacks: { label: (it) => `${it.label}: ${fmtBRL(it.parsed)} (${fmtPct(it.parsed / c.valor, 1)} da classe, meta ${metaSubNome[c.id]?.[it.label] != null ? fmtPct(metaSubNome[c.id][it.label], 1) : '—'} · ${fmtPct(it.parsed / res.patrimonio, 1)} da carteira)` } } } },
      });
    });
  };
  return { html: h, montar };
}

// ============================================================ PROVENTOS
export function telaProventos(ctx) {
  const { state, res, ui, hoje } = ctx;
  const aba = ui.abaProventos || 'lista';
  let h = `<div class="seg">${[['lista', 'Recebidos'], ['ativos', 'Por ativo'], ['base', 'Base de dividendos']].map(([k, v]) => `<button class="${aba === k ? 'ativo' : ''}" data-action="provTab" data-v="${k}">${v}</button>`).join('')}</div>`;
  h += `<div class="grade" style="margin-bottom:10px">
    <div class="mini"><div class="r">No mês</div><div class="v pos">${s(fmtBRL(res.proventosMes))}</div></div>
    <div class="mini"><div class="r">Últimos 12 meses</div><div class="v">${s(fmtBRL(res.proventos12m))}</div><div class="s">média ${s(fmtBRL(res.mediaProventos12m))}</div></div></div>`;

  let montar = null;
  if (aba === 'lista') {
    const provs = res.proventos.slice().sort((a, b) => ((b.dataPag || b.dataCom) > (a.dataPag || a.dataCom) ? 1 : -1));
    if (!provs.length) return { html: h + `<div class="card vazio"><div class="grande">💰</div>Nenhum provento ainda.<br>Os proventos são calculados pela base de dividendos e pelas suas compras, ou lançados em <b>+</b> → Provento.</div>` };
    const g = graficosProventos(ctx);
    h += g.html;
    montar = g.montar;
    const prov = calcularProventos(state, { incluirProvisionados: true }).filter((p) => !p.dataPag && p.origem === 'base');
    if (prov.length) {
      h += `<div class="secao-titulo" style="margin-top:26px"><span>Provisionados (sem data de pagamento)</span><span>${s(fmtBRL(prov.reduce((x, p) => x + p.liquido, 0)))}</span></div><div class="lista">${prov.map((p) => itemProv(state, p)).join('')}</div>`;
    }
    h += `<div class="secao-titulo" style="margin-top:26px">Proventos por mês de pagamento</div>
      <div class="pequeno muted" style="margin:0 4px 8px">Calculados pela base de dividendos (valor bruto por cota × ações na data COM, menos o IR do tipo) e pelos seus lançamentos manuais, que têm prioridade.</div>`;
    const porMes = {};
    provs.forEach((p) => (porMes[mesOf(p.dataPag || p.dataCom)] ||= []).push(p));
    for (const [ym, lista] of Object.entries(porMes)) {
      const tot = lista.reduce((x, p) => x + p.liquido, 0);
      h += `<div class="secao-titulo"><span>${fmtMes(ym)}${ym > mesOf(hoje) ? ' (a receber)' : ''}</span><span>${s(fmtBRL(tot))}</span></div><div class="lista">${lista.map((p) => itemProv(state, p)).join('')}</div>`;
    }
  } else if (aba === 'ativos') {
    const m = {};
    for (const p of res.proventos.filter((p) => (p.dataPag || p.dataCom) <= hoje)) {
      const o = (m[p.ticker] ||= { ticker: p.ticker, total: 0, d12: 0 });
      o.total += p.liquido;
      if ((p.dataPag || p.dataCom) >= addDias(hoje, -365)) o.d12 += p.liquido;
    }
    const lista = Object.values(m).sort((a, b) => b.d12 - a.d12 || b.total - a.total);
    h += `<div class="card rolavel"><table class="tabela"><thead><tr><th>Ativo</th><th class="n">12 meses</th><th class="n">Total</th><th class="n">DY 12m</th><th class="n">YoC</th></tr></thead><tbody>${lista.map((o) => {
      const a = res.ativos.find((x) => x.ticker === o.ticker);
      return `<tr data-action="tickerDet" data-t="${esc(o.ticker)}" style="cursor:pointer"><td><b class="tk-link">${esc(o.ticker)}</b></td><td class="n">${s(fmtBRL(o.d12))}</td><td class="n">${s(fmtBRL(o.total))}</td><td class="n">${a ? fmtPct(a.dy12m, 1) : '—'}</td><td class="n">${a ? fmtPct(a.yoc, 1) : '—'}</td></tr>`;
    }).join('') || '<tr><td colspan="5" class="muted">Sem proventos</td></tr>'}</tbody></table>
    <div class="pequeno muted" style="margin-top:8px">DY 12m e YoC usam os valores por cota da base de dividendos e dos seus lançamentos.</div></div>`;
  } else {
    const q = (ui.buscaBase || '').toUpperCase();
    const base = state.baseDividendos.filter((b) => !q || b.ticker.includes(q)).slice().sort((a, b) => ((b.dataCom || '') > (a.dataCom || '') ? 1 : -1));
    h += `<div class="campo"><input id="buscaBase" placeholder="Filtrar por ticker (ex.: MXRF11)" value="${esc(ui.buscaBase || '')}" autocapitalize="characters"></div>
      <div class="pequeno muted" style="margin:0 4px 8px">${state.baseDividendos.length} registros. Usados para sugerir valores ao lançar proventos e para o DY. Toque numa linha para alterar ou excluir.</div>
      <button class="btn sec" data-action="baseItem" style="margin-bottom:10px">+ Adicionar registro</button>
      <div class="card rolavel"><table class="tabela"><thead><tr><th>Ticker</th><th>Tipo</th><th>Data COM</th><th>Pagamento</th><th class="n">R$/cota</th></tr></thead><tbody>
      ${base.slice(0, 300).map((b) => `<tr data-action="baseItem" data-id="${b.id}" style="cursor:pointer"><td>${esc(b.ticker)}</td><td class="pequeno">${TIPOS_BASE[b.tipo] || '—'}</td><td>${fmtData(b.dataCom)}</td><td>${fmtData(b.dataPag)}</td><td class="n">${fmtNum(b.valor, 4)} ›</td></tr>`).join('')}
      </tbody></table>${base.length > 300 ? `<div class="pequeno muted">Mostrando 300 de ${base.length}. Filtre por ticker.</div>` : ''}</div>`;
  }
  return { html: h, montar };
}

function itemProv(state, p) {
  const acao = p.origem === 'base' ? `data-action="baseItem" data-id="${p.baseId}"` : `data-action="provento" data-id="${p.id}"`;
  return `
        <div class="item" ${acao}>
          ${avatar(state.ativos[p.ticker]?.tipo || 'acao', p.ticker.slice(0, 4))}
          <div class="meio"><div class="t1"><span class="tk-link" data-action="tickerDet" data-t="${esc(p.ticker)}">${esc(p.ticker)}</span> <span class="tag">${TIPOS_PROVENTO[p.tipo] || p.tipo}</span>${p.origem === 'base' ? ' <span class="tag az">base</span>' : ' <span class="tag am">manual</span>'}${!p.dataPag || p.dataPag > hojeISO() ? ' <span class="tag">a receber</span>' : ''}</div>
          <div class="t2">Pag. ${fmtData(p.dataPag)} · COM ${fmtData(p.dataCom)}${p.modo === 'porCota' ? ` · ${fmtNum(p.qtd, 0)} × ${fmtNum(Number(p.valorPorCota), 4)}` : ''}</div></div>
          <div class="dir"><div class="t1 pos">${s(fmtBRL(p.liquido))}</div>${p.ir > 0 ? `<div class="pequeno muted">bruto ${fmtBRL(p.bruto)} · IR ${fmtBRL(p.ir)}</div>` : ''}</div>
        </div>`;
}

// ---------------------------------------------------------------- Gráficos de proventos
function graficosProventos(ctx) {
  const { state, res, ui, hoje } = ctx;
  const recebidos = res.proventos.filter((p) => (p.dataPag || p.dataCom) <= hoje);
  const anoAtual = hoje.slice(0, 4);
  const anos = [...new Set(recebidos.map((p) => (p.dataPag || p.dataCom).slice(0, 4)))].sort().reverse();
  if (!anos.includes(anoAtual)) anos.unshift(anoAtual);
  const sel = (ui.anosProv && ui.anosProv.length ? ui.anosProv : [anoAtual]).filter((a) => anos.includes(a));
  const ini = ui.provIni || `${anoAtual}-01`;
  const fim = ui.provFim || mesOf(hoje);
  const noPeriodo = recebidos.filter((p) => { const m = mesOf(p.dataPag || p.dataCom); return m >= ini && m <= fim; });
  const totPer = noPeriodo.reduce((x, p) => x + p.liquido, 0);
  const html = `
    <div class="secao-titulo">Recebido por mês</div>
    <div class="card">
      <div class="chips">${anos.map((a) => `<button class="chip ${sel.includes(a) ? 'ativo' : ''}" data-action="anoProv" data-ano="${a}">${a}</button>`).join('')}</div>
      <div class="grafico"><canvas id="gProvAnos"></canvas></div>
      <div class="pequeno muted">${sel.map((a) => `${a}: ${fmtBRL(recebidos.filter((p) => (p.dataPag || p.dataCom).startsWith(a)).reduce((x, p) => x + p.liquido, 0))}`).join(' · ')}</div>
    </div>
    <div class="secao-titulo">Contribuição nos proventos</div>
    <div class="card">
      <div class="duas"><div class="campo" style="margin:0"><label>De</label><input type="month" id="provIni" value="${ini}"></div><div class="campo" style="margin:0"><label>Até</label><input type="month" id="provFim" value="${fim}"></div></div>
      <div class="pequeno muted" style="margin-top:6px">Total no período: <b>${s(fmtBRL(totPer))}</b> · use o mesmo mês nos dois campos para ver um mês só</div>
    </div>
    <div class="grade-roscas">
      <div class="card"><b>Por classe</b><div class="grafico baixo"><canvas id="gProvClasse"></canvas></div></div>
      <div class="card"><b>Por subclasse</b><div class="grafico baixo"><canvas id="gProvSub"></canvas></div></div>
    </div>
    <div class="card"><b>Por ativo</b> <span class="pequeno muted">(toque para ver o ativo)</span><div class="grafico alto"><canvas id="gProvAtivo"></canvas></div></div>`;
  const montar = () => {
    const nomes = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    grafico('gProvAnos', {
      type: 'bar',
      data: { labels: nomes, datasets: sel.slice().sort().map((a, i) => ({ label: a, backgroundColor: CORES[(anos.length - anos.indexOf(a) - 1) % CORES.length],
        data: nomes.map((_, m) => recebidos.filter((p) => (p.dataPag || p.dataCom).slice(0, 7) === `${a}-${String(m + 1).padStart(2, '0')}`).reduce((x, p) => x + p.liquido, 0)) })) },
      options: { plugins: { tooltip: { callbacks: { label: (it) => `${it.dataset.label}: ${fmtBRL(it.parsed.y)}` } } } },
    });
    const classeDe = (t) => { const a = state.ativos[t] || {}; const cid = a.classeId || state.config.classePadrao[a.tipo || 'acao']; const c = state.config.classes.find((x) => x.id === cid); return { c, sub: c?.subclasses.find((x) => x.id === a.subclasseId) }; };
    const soma = (fn) => { const m = {}; noPeriodo.forEach((p) => { const k = fn(p); m[k] = (m[k] || 0) + p.liquido; }); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
    const rosca = (id, pares, onClick) => grafico(id, {
      type: 'doughnut',
      data: { labels: pares.map(([k]) => k), datasets: [{ data: pares.map(([, v]) => v), backgroundColor: pares.map((_, i) => CORES[i % CORES.length]), borderColor: '#152038', borderWidth: 2 }] },
      options: { cutout: '58%', onClick: onClick ? (e, els) => { if (els[0]) onClick(pares[els[0].index][0]); } : undefined,
        plugins: { legend: { position: posLeg(), labels: { generateLabels: (ch) => ch.data.labels.map((l, k) => ({ text: `${l} ${fmtPct(totPer ? ch.data.datasets[0].data[k] / totPer : 0, 1)}`, fillStyle: CORES[k % CORES.length], strokeStyle: CORES[k % CORES.length], index: k, pointStyle: 'circle', fontColor: '#c9d5ef' })) } },
          tooltip: { callbacks: { label: (it) => `${it.label}: ${fmtBRL(it.parsed)} (${fmtPct(totPer ? it.parsed / totPer : 0, 1)})` } } } },
    });
    rosca('gProvClasse', soma((p) => classeDe(p.ticker).c?.nome || 'Sem classe'));
    rosca('gProvSub', soma((p) => classeDe(p.ticker).sub?.nome || 'Sem subclasse'));
    let porAtivo = soma((p) => p.ticker);
    if (porAtivo.length > 15) porAtivo = [...porAtivo.slice(0, 14), ['Outros', porAtivo.slice(14).reduce((x, [, v]) => x + v, 0)]];
    rosca('gProvAtivo', porAtivo, (t) => { if (t !== 'Outros') ctx.abrirTicker?.(t); });
  };
  return { html, montar };
}

// ============================================================ ALOCAÇÃO (KRAKEN)
export function telaAlocacao(ctx) {
  const { state, res, ui } = ctx;
  const aporte = ui.aporte || 0;
  const al = alocacao(state, res, aporte);
  let h = '';
  if (Math.abs(al.somaMetas - 1) > 0.001)
    h += `<div class="aviso alerta"><div><b>Metas das classes somam ${fmtPct(al.somaMetas, 1)}</b>O app normaliza para 100%. Ajuste em Mais → Configurações → Classes.</div></div>`;
  h += `<div class="card"><div class="campo" style="margin-bottom:8px"><label>Simular aporte (R$)</label><input id="aporte" inputmode="decimal" placeholder="Ex.: 1000" value="${aporte ? fmtNum(aporte) : ''}"></div>
    <button class="btn" data-action="simular">Calcular sugestão de compra</button></div>`;
  if (aporte > 0) {
    h += `<div class="secao-titulo">Sugestão para ${fmtBRL(aporte)}</div><div class="card rolavel">`;
    if (!al.sugestoes.length) h += `<div class="muted">Sem sugestões: verifique se os ativos têm cotação e metas.</div>`;
    else h += `<table class="tabela"><thead><tr><th>Ativo</th><th class="n">Qtd</th><th class="n">Valor</th><th class="n">Atual → Alvo</th></tr></thead><tbody>${al.sugestoes.map((x) => `<tr><td><b>${esc(x.chave)}</b></td><td class="n">${x.qtd ?? '—'}</td><td class="n">${fmtBRL(x.valor)}</td><td class="n pequeno">${fmtBRL(x.atual)} → ${fmtBRL(x.alvo)}</td></tr>`).join('')}</tbody></table><div class="pequeno muted" style="margin-top:8px">Sobra: ${fmtBRL(al.sobra)}. A sugestão prioriza os ativos mais abaixo do alvo (classe × subclasse × ativo).</div>`;
    h += `</div>`;
  }
  h += `<div class="secao-titulo">Classes (meta × atual)</div>`;
  for (const c of al.linhasClasse) {
    const dif = c.pct - c.metaNorm;
    h += `<div class="card"><div class="classe-cab"><b>${esc(c.nome)}</b><span>${s(fmtBRL(c.valor))}</span></div>
      <div class="barra"><div class="b" style="width:${Math.min(100, c.pct * 100)}%"></div><div class="m" style="left:${Math.min(99.5, c.metaNorm * 100)}%"></div></div>
      <div class="pequeno muted">Atual ${fmtPct(c.pct, 1)} · Meta ${fmtPct(c.metaNorm, 1)} · <span class="${dif < -0.005 ? 'neg' : dif > 0.005 ? 'pos' : ''}">${dif < 0 ? 'abaixo' : 'acima'} ${fmtPct(Math.abs(dif), 1)}</span></div>
      ${c.subs.map((sb) => {
        const pctSub = c.valor > 0 ? sb.valor / c.valor : 0;
        return `<div class="sub-linha"><div class="classe-cab"><span>${esc(sb.nome)} ${sb.meta == null ? '<span class="tag">auto</span>' : ''}</span><span class="pequeno">${fmtPct(pctSub, 1)} / meta ${fmtPct(sb.pesoEfetivo, 1)}</span></div>
          ${sb.itens.map((i) => `<div class="kv pequeno"><span>${esc(i.chave)}</span><span>${s(fmtBRL(i.atual))} · alvo ${s(fmtBRL(i.alvo))}</span></div>`).join('')}</div>`;
      }).join('')}
    </div>`;
  }
  h += `<div class="pequeno muted" style="margin:4px">Metas de subclasse e de ativo em branco ("auto") dividem igualmente o restante. Edite metas de ativos tocando neles na Carteira e as de classes/subclasses em Configurações.</div>`;
  return { html: h };
}

// ============================================================ MAIS
export function telaMais() {
  const item = (rota, ic, t, sub) => `<div class="menu-item" data-action="nav" data-rota="${rota}"><div class="ic">${ICONES[ic]}</div><div class="tx">${t}<small>${sub}</small></div><span class="seta">›</span></div>`;
  return {
    html: `<div class="lista">
      ${item('ir', 'imposto', 'Imposto de renda', 'Apuração mensal (DARF) e relatório anual')}
      ${item('lancamentos', 'carteira', 'Lançamentos', 'Todas as compras e vendas — alterar ou excluir')}
      ${item('importar', 'importar', 'Importar dados', 'Histórico de negociações exportado pela B3 (.xlsx)')}
      ${item('historico', 'historico', 'Histórico de alterações', 'Tudo o que foi lançado, alterado ou excluído')}
      <div class="menu-item" data-action="exportar"><div class="ic">${ICONES.exportar}</div><div class="tx">Exportar para Excel<small>Posição atual, lançamentos, IR e histórico (.xlsx)</small></div><span class="seta">›</span></div>
      ${item('config', 'config', 'Configurações', 'Google Drive, cotações, alíquotas, classes')}
    </div>
    <div class="pequeno muted" style="text-align:center;margin-top:18px">Carteira de investimentos · v1.2.2</div>`,
  };
}

// ============================================================ IMPOSTO DE RENDA
export function telaIR(ctx) {
  const { state, hoje } = ctx;
  const apur = apuracaoIR(state, hoje).slice().reverse();
  const anoAtual = Number(hoje.slice(0, 4));
  let h = `<div class="aviso info"><div><b>Relatório auxiliar</b>Cálculo pelo preço médio, compensando prejuízos (ações+ETF juntos; FII separado), isenção de vendas de ações até ${fmtBRL(state.config.aliquotas.isencaoAcoes)}/mês e DARF mínimo de ${fmtBRL(state.config.aliquotas.darfMinimo)}. Confira com um contador.</div></div>`;
  h += `<div class="secao-titulo">Relatório anual (declaração)</div><div class="card"><div class="duas">
    <button class="btn sec" data-action="irAnual" data-ano="${anoAtual - 1}">IR ${anoAtual - 1}</button>
    <button class="btn sec" data-action="irAnual" data-ano="${anoAtual}">IR ${anoAtual}</button></div>
    <div class="pequeno muted" style="margin-top:8px">Gera um Excel com Bens e Direitos, rendimentos isentos, tributação exclusiva e renda variável.</div></div>`;
  h += `<div class="secao-titulo">Apuração mensal (DARF código 6015)</div>`;
  if (!apur.length) return { html: h + `<div class="card vazio">Nenhuma venda registrada.</div>` };
  h += `<div class="lista">${apur.map((m) => `
    <div class="item" data-action="irMes" data-ym="${m.ym}">
      <div class="meio"><div class="t1">${fmtMes(m.ym)} ${m.darf > 0 ? '<span class="tag am">DARF</span>' : m.isento && m.lucroAcoes > 0 ? '<span class="tag az">isento</span>' : ''}</div>
        <div class="t2">Vendas ações ${fmtBRL(m.vendasAcoes)} · ações ${fmtBRL(m.lucroAcoes)} · ETF ${fmtBRL(m.lucroEtf)} · FII ${fmtBRL(m.lucroFii)}</div>
        ${m.acumuladoProximo > 0 ? `<div class="t2">Imposto abaixo do mínimo acumulado: ${fmtBRL(m.acumuladoProximo)}</div>` : ''}</div>
      <div class="dir"><div class="t1 ${m.darf ? 'neg' : ''}">${fmtBRL(m.darf)}</div>${m.vencimento ? `<div class="pequeno muted">vence ${fmtData(m.vencimento)}</div>` : ''}</div>
    </div>`).join('')}</div>`;
  return { html: h };
}

// ============================================================ HISTÓRICO
export function telaHistorico(ctx) {
  const { state } = ctx;
  const log = state.log.slice().reverse().slice(0, 400);
  if (!log.length) return { html: `<div class="card vazio">Nenhuma alteração registrada ainda.</div>` };
  return {
    html: `<div class="pequeno muted" style="margin:0 4px 8px">${state.log.length} registros. A exportação para Excel inclui o histórico completo com valores antes/depois.</div>
    <div class="lista">${log.map((l) => `<div class="item" style="cursor:default"><div class="meio">
      <div class="t1">${esc(l.descricao || l.entidade)}</div>
      <div class="t2">${fmtDataHoraCompleta(l.ts)} · ${esc(l.acao)} · ${esc(l.entidade)}</div></div></div>`).join('')}</div>`,
  };
}

// ============================================================ LANÇAMENTOS (compras e vendas)
export function telaLancamentos(ctx) {
  const { state, ui } = ctx;
  const q = (ui.buscaLanc || '').toUpperCase().trim();
  const f = ui.filtroLanc || 'todos';
  const ops = state.operacoes
    .filter((o) => (!q || o.ticker.includes(q)) && (f === 'todos' || o.tipo === f))
    .slice()
    .sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : (a.criadoEm || '') < (b.criadoEm || '') ? 1 : -1));
  const totC = ops.filter((o) => o.tipo === 'compra').reduce((x, o) => x + o.qtd * o.preco + (Number(o.taxas) || 0), 0);
  const totV = ops.filter((o) => o.tipo === 'venda').reduce((x, o) => x + o.qtd * o.preco - (Number(o.taxas) || 0), 0);
  let h = `<div class="campo"><input id="buscaLanc" placeholder="Filtrar por ticker (ex.: PETR4)" value="${esc(ui.buscaLanc || '')}" autocapitalize="characters"></div>
    <div class="seg">${[['todos', 'Todos'], ['compra', 'Compras'], ['venda', 'Vendas'], ['bonificacao', 'Bonificações'], ['desdobramento', 'Desdobr.']].map(([k, v]) => `<button class="${f === k ? 'ativo' : ''}" data-action="filtroLanc" data-f="${k}">${v}</button>`).join('')}</div>
    <div class="grade" style="margin-bottom:10px">
      <div class="mini"><div class="r">Compras</div><div class="v">${s(fmtBRL(totC))}</div><div class="s">${ops.filter((o) => o.tipo === 'compra').length} lançamentos</div></div>
      <div class="mini"><div class="r">Vendas</div><div class="v">${s(fmtBRL(totV))}</div><div class="s">${ops.filter((o) => o.tipo === 'venda').length} lançamentos</div></div></div>`;
  if (!ops.length) return { html: h + `<div class="card vazio">Nenhum lançamento encontrado.</div>` };
  const porMes = {};
  ops.slice(0, 600).forEach((o) => (porMes[mesOf(o.data)] ||= []).push(o));
  for (const [ym, lista] of Object.entries(porMes)) {
    h += `<div class="secao-titulo"><span>${fmtMes(ym)}</span><span>${lista.length}</span></div><div class="lista">${lista.map((o) => `
      <div class="item" data-action="operacao" data-id="${o.id}">
        ${avatar(state.ativos[o.ticker]?.tipo || 'acao', o.ticker.slice(0, 4))}
        <div class="meio"><div class="t1">${esc(o.ticker)} <span class="tag ${o.tipo === 'venda' ? 'am' : 'az'}">${TIPOS_OPERACAO[o.tipo] || o.tipo}</span>${o.importacaoId ? ' <span class="tag">B3</span>' : ''}</div>
          <div class="t2">${fmtData(o.data)} · ${o.tipo === 'desdobramento' ? textoFator(o.fator) : `${fmtNum(o.qtd, o.qtd % 1 ? 4 : 0)} × ${fmtBRL(o.preco)}`}${o.taxas ? ` · taxas ${fmtBRL(o.taxas)}` : ''}</div></div>
        <div class="dir"><div class="t1 ${o.tipo === 'venda' ? 'neg' : ''}">${o.tipo === 'desdobramento' ? '—' : s(fmtBRL(o.qtd * o.preco))}</div><div class="pequeno muted">›</div></div>
      </div>`).join('')}</div>`;
  }
  if (ops.length > 600) h += `<div class="pequeno muted" style="text-align:center">Mostrando 600 de ${ops.length}. Use o filtro por ticker.</div>`;
  return { html: h };
}
