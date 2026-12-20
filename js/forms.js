// Formulários e folhas de detalhe
import * as store from './store.js';
import { uid, hojeISO, fmtBRL, fmtNum, fmtPct, fmtData, fmtMes, parseNum, esc, deepClone, addDias } from './util.js';
import { abrirFolha, fecharFolha, toast, confirmar } from './ui.js';
import { posicoes, qtdNaData, calcularProventos, avaliarRF, apuracaoIR, TIPOS_ATIVO, TIPOS_PROVENTO, TIPOS_BASE, TIPOS_OPERACAO, INDEXADORES } from './calc.js';

let app = null; // { buscarCotacao(ticker), resumo() }
export const initForms = (a) => { app = a; };

const st = () => store.get();
const val = (corpo, nome) => corpo.querySelector(`[name="${nome}"]`)?.value ?? '';
const setErro = (corpo, msg) => { corpo.querySelector('.erro').textContent = msg || ''; };
const seg = (nome, opcoes, atual) => `<div class="seg" data-seg="${nome}">${Object.entries(opcoes).map(([k, v]) => `<button type="button" class="${k === atual ? 'ativo' : ''}" data-v="${k}">${v}</button>`).join('')}</div><input type="hidden" name="${nome}" value="${atual}">`;
function ligarSegs(corpo, onChange) {
  corpo.querySelectorAll('[data-seg]').forEach((g) => {
    g.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-v]');
      if (!b) return;
      g.querySelectorAll('button').forEach((x) => x.classList.toggle('ativo', x === b));
      corpo.querySelector(`[name="${g.dataset.seg}"]`).value = b.dataset.v;
      onChange?.(g.dataset.seg, b.dataset.v);
    });
  });
}
const tickersConhecidos = () => [...new Set([...Object.keys(st().ativos), ...st().baseDividendos.map((b) => b.ticker)])].sort();
const datalist = (id, itens) => `<datalist id="${id}">${itens.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>`;

function opcoesClasse(classeId) {
  return st().config.classes.map((c) => `<option value="${c.id}" ${c.id === classeId ? 'selected' : ''}>${esc(c.nome)}</option>`).join('');
}
function opcoesSub(classeId, subId) {
  const c = st().config.classes.find((x) => x.id === classeId);
  return `<option value="">Sem subclasse</option>` + (c?.subclasses || []).map((s) => `<option value="${s.id}" ${s.id === subId ? 'selected' : ''}>${esc(s.nome)}</option>`).join('');
}
function ligarClasseSub(corpo) {
  const sc = corpo.querySelector('[name="classeId"]');
  const ss = corpo.querySelector('[name="subclasseId"]');
  sc?.addEventListener('change', () => { ss.innerHTML = opcoesSub(sc.value, ''); });
}
const adivinharTipo = (t) => (/11$/.test(t) ? 'fii' : 'acao');

// ============================================================ Menu "+"
export function menuNovo() {
  abrirFolha('Novo lançamento', `<div class="lista">
    <div class="menu-item" data-n="compra"><div class="ic">＋</div><div class="tx">Compra<small>Ação, FII ou ETF</small></div></div>
    <div class="menu-item" data-n="venda"><div class="ic">－</div><div class="tx">Venda<small>Ação, FII ou ETF</small></div></div>
    <div class="menu-item" data-n="bonificacao"><div class="ic">★</div><div class="tx">Bonificação em ações<small>Ações recebidas da empresa</small></div></div>
    <div class="menu-item" data-n="desdobramento"><div class="ic">÷</div><div class="tx">Desdobramento ou grupamento<small>Ex.: SNEL11 15:1</small></div></div>
    <div class="menu-item" data-n="provento"><div class="ic">$</div><div class="tx">Provento<small>Dividendo, JCP ou rendimento</small></div></div>
    <div class="menu-item" data-n="rf"><div class="ic">%</div><div class="tx">Aplicação em renda fixa<small>CDB pós, pré ou IPCA+</small></div></div>
    <div class="menu-item" data-n="resgate"><div class="ic">↩</div><div class="tx">Resgate de renda fixa<small>Total ou parcial</small></div></div>
  </div>`, (corpo) => {
    corpo.addEventListener('click', (e) => {
      const n = e.target.closest('[data-n]')?.dataset.n;
      if (!n) return;
      if (n === 'compra' || n === 'venda' || n === 'bonificacao' || n === 'desdobramento') formOperacao(null, { tipo: n });
      else if (n === 'provento') formProvento();
      else if (n === 'rf') formRF();
      else if (n === 'resgate') escolherRFParaResgate();
    });
  });
}

// ============================================================ Operação (compra/venda)
export function validarSequencia(ops) {
  const ord = ops.slice().sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : (a.criadoEm || '') < (b.criadoEm || '') ? -1 : 1));
  const q = {};
  for (const o of ord) {
    q[o.ticker] = q[o.ticker] || 0;
    if (o.tipo === 'desdobramento') q[o.ticker] *= Number(o.fator) || 1;
    else if (o.tipo !== 'venda') q[o.ticker] += o.qtd;
    else {
      if (o.qtd > q[o.ticker] + 1e-9) return `Venda de ${fmtNum(o.qtd, 0)} ${o.ticker} em ${fmtData(o.data)} maior que a quantidade disponível (${fmtNum(q[o.ticker], 0)}).`;
      q[o.ticker] -= o.qtd;
    }
  }
  return null;
}

export function formOperacao(id = null, pre = {}) {
  const s = st();
  const orig = id ? s.operacoes.find((o) => o.id === id) : null;
  const o = orig ? deepClone(orig) : { tipo: pre.tipo || 'compra', ticker: pre.ticker || '', data: pre.data || hojeISO(), qtd: pre.qtd ?? '', preco: pre.preco ?? '', taxas: '' };
  const novoTicker = (t) => t && !s.ativos[t];
  const html = `
    ${seg('tipo', { compra: 'Compra', venda: 'Venda', bonificacao: 'Bonificação', desdobramento: 'Desdobr.' }, o.tipo)}
    <div class="campo"><label>Ticker</label><input name="ticker" list="dlTickers" value="${esc(o.ticker)}" placeholder="Ex.: PETR4, MXRF11, IVVB11" autocapitalize="characters" autocomplete="off"></div>
    ${datalist('dlTickers', tickersConhecidos())}
    <div id="novoAtivo" style="display:none">
      <div class="aviso info"><div><b>Ativo novo</b>Informe o tipo e a classificação (pode alterar depois).</div></div>
      <div class="campo"><label>Tipo do ativo</label><select name="tipoAtivo">${Object.entries(TIPOS_ATIVO).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
      <div class="duas"><div class="campo"><label>Classe</label><select name="classeId"></select></div><div class="campo"><label>Subclasse</label><select name="subclasseId"></select></div></div>
    </div>
    <div class="campo"><label id="rotData">Data</label><input type="date" name="data" value="${o.data}"></div>
    <div id="boxBonif" style="display:none">
      <div class="duas"><div class="campo"><label>Data COM</label><input type="date" name="dataCom" value="${pre.dataCom || o.data}"></div>
        <div class="campo"><label>Proporção (ações por ação)</label><input name="proporcao" inputmode="decimal" value="${pre.proporcao != null ? fmtNum(pre.proporcao, 4).replace(/0+$/, '') : ''}" placeholder="Ex.: 0,05 = 5%"></div></div>
      <div class="ajuda" id="ajBonif" style="margin:-6px 0 10px"></div>
    </div>
    <div id="boxFator" style="display:none"><div class="campo"><label>Fator (novas ações para cada 1 antiga)</label><input name="fator" inputmode="decimal" value="${o.fator ? fmtNum(o.fator, 4).replace(/,?0+$/, '') : ''}" placeholder="Ex.: 15 para 15:1 · 0,1 para grupamento 10:1"><div class="ajuda" id="ajFator"></div></div></div>
    <div class="duas" id="boxQtdPreco">
      <div class="campo"><label>Quantidade</label><input name="qtd" inputmode="decimal" value="${o.qtd === '' ? '' : fmtNum(o.qtd, o.qtd % 1 ? 4 : 0)}"></div>
      <div class="campo"><label id="rotPreco">Preço unitário (R$)</label><input name="preco" inputmode="decimal" value="${o.preco === '' ? '' : fmtNum(o.preco, o.tipo === 'bonificacao' ? 4 : 2)}"></div>
    </div>
    <div class="campo" id="boxTaxas"><label>Taxas e emolumentos (R$)</label><input name="taxas" inputmode="decimal" value="${o.taxas ? fmtNum(o.taxas, 2) : ''}" placeholder="0,00"></div>
    <div class="resumo-form" id="resOp"></div>
    <div class="erro"></div>
    <button class="btn" data-salvar>${orig ? 'Salvar alterações' : 'Registrar'}</button>
    ${orig ? '<button class="btn perigo" data-excluir style="margin-top:10px">Excluir lançamento</button>' : ''}`;
  abrirFolha(orig ? 'Editar operação' : 'Nova operação', html, (corpo, fechar) => {
    let qtdBonifEditada = !!orig;
    corpo.querySelector('[name="qtd"]').addEventListener('input', () => { qtdBonifEditada = true; });
    ligarSegs(corpo, () => atualizar());
    const inT = corpo.querySelector('[name="ticker"]');
    const selTipo = corpo.querySelector('[name="tipoAtivo"]');
    const selC = corpo.querySelector('[name="classeId"]');
    const selS = corpo.querySelector('[name="subclasseId"]');
    const preencherClasse = () => {
      const cid = s.config.classePadrao[selTipo.value];
      selC.innerHTML = opcoesClasse(cid);
      selS.innerHTML = opcoesSub(cid, '');
    };
    selTipo.addEventListener('change', preencherClasse);
    ligarClasseSub(corpo);
    const atualizar = () => {
      const t = inT.value.trim().toUpperCase();
      const box = corpo.querySelector('#novoAtivo');
      const mostrar = novoTicker(t) && val(corpo, 'tipo') === 'compra';
      if (mostrar && box.style.display === 'none') { selTipo.value = adivinharTipo(t); preencherClasse(); }
      box.style.display = mostrar ? '' : 'none';
      const bonif = val(corpo, 'tipo') === 'bonificacao';
      const desd = val(corpo, 'tipo') === 'desdobramento';
      corpo.querySelector('#boxFator').style.display = desd ? '' : 'none';
      corpo.querySelector('#boxQtdPreco').style.display = desd ? 'none' : '';
      if (desd) {
        const f = parseNum(val(corpo, 'fator'));
        const q0 = t ? qtdNaData(s, t, addDias(val(corpo, 'data') || hojeISO(), -1)) : 0;
        corpo.querySelector('#ajFator').textContent = f > 0 && q0 ? `Antes: ${fmtNum(q0, 0)} ações → depois: ${fmtNum(q0 * f, f < 1 ? 2 : 0)}. O custo total não muda; o preço médio é recalculado.` : 'Desdobramento 15:1 → 15. Grupamento 10:1 → 0,1.';
      }
      corpo.querySelector('#boxBonif').style.display = bonif ? '' : 'none';
      corpo.querySelector('#boxTaxas').style.display = bonif || desd ? 'none' : '';
      corpo.querySelector('#rotPreco').textContent = bonif ? 'Custo atribuído por ação (R$)' : 'Preço unitário (R$)';
      corpo.querySelector('#rotData').textContent = bonif ? 'Data do crédito' : 'Data';
      if (bonif) {
        const prop = parseNum(val(corpo, 'proporcao'));
        const qCom = t ? qtdNaData(s, t, val(corpo, 'dataCom') || val(corpo, 'data')) : 0;
        const inQ = corpo.querySelector('[name="qtd"]');
        if (prop > 0 && qCom > 0 && !qtdBonifEditada) inQ.value = fmtNum(Math.floor(qCom * prop + 1e-9), 0);
        corpo.querySelector('#ajBonif').textContent = qCom ? `Na data COM: ${fmtNum(qCom, 0)} ações${prop > 0 ? ` × ${fmtNum(prop * 100, 2)}% = ${fmtNum(qCom * prop, 2)} (frações são vendidas em leilão pela empresa)` : ''}` : 'Informe o ticker e a data COM.';
      }
      const qtd = parseNum(val(corpo, 'qtd')), preco = parseNum(val(corpo, 'preco')), taxas = bonif ? 0 : parseNum(val(corpo, 'taxas')) || 0;
      const r = corpo.querySelector('#resOp');
      let txt = '';
      if (bonif && qtd > 0) txt += `<div class="l"><span>Valor da bonificação (custo)</span><b>${fmtBRL(qtd * (preco || 0))}</b></div>`;
      if (!bonif && qtd > 0 && preco > 0) {
        const tot = qtd * preco;
        txt += `<div class="l"><span>Valor da operação</span><b>${fmtBRL(tot)}</b></div>`;
        txt += `<div class="l"><span>${val(corpo, 'tipo') === 'compra' ? 'Custo total (com taxas)' : 'Líquido recebido'}</span><b>${fmtBRL(val(corpo, 'tipo') === 'compra' ? tot + taxas : tot - taxas)}</b></div>`;
      }
      if (t && s.ativos[t]) {
        const p = posicoes(s, val(corpo, 'data') || hojeISO())[t];
        if (p) txt += `<div class="l"><span>Posição na data</span><span>${fmtNum(p.qtd, 0)} · PM ${fmtBRL(p.pm)}</span></div>`;
        if (val(corpo, 'tipo') === 'venda' && p && qtd > 0 && preco > 0) txt += `<div class="l"><span>Resultado estimado</span><b class="${qtd * preco - taxas - p.pm * qtd >= 0 ? 'pos' : 'neg'}">${fmtBRL(qtd * preco - taxas - p.pm * qtd)}</b></div>`;
      }
      r.innerHTML = txt || '<span class="muted">Preencha quantidade e preço.</span>';
      r.style.display = '';
    };
    corpo.addEventListener('input', atualizar);
    corpo.addEventListener('change', atualizar);
    atualizar();

    corpo.querySelector('[data-salvar]').addEventListener('click', () => {
      const t = inT.value.trim().toUpperCase();
      const novo = {
        ...(orig?.importacaoId ? { importacaoId: orig.importacaoId } : {}),
        id: orig?.id || uid(), criadoEm: orig?.criadoEm || new Date().toISOString(),
        ticker: t, tipo: val(corpo, 'tipo'), data: val(corpo, 'data'),
        qtd: parseNum(val(corpo, 'qtd')), preco: parseNum(val(corpo, 'preco')), taxas: parseNum(val(corpo, 'taxas')) || 0,
      };
      if (novo.tipo === 'bonificacao') { novo.taxas = 0; if (isNaN(novo.preco)) novo.preco = 0; }
      if (novo.tipo === 'desdobramento') {
        novo.fator = parseNum(val(corpo, 'fator'));
        novo.qtd = 0; novo.preco = 0; novo.taxas = 0;
        if (!(novo.fator > 0) || novo.fator === 1) return setErro(corpo, 'Informe o fator (ex.: 15 para desdobramento 15:1, 0,1 para grupamento 10:1).');
      }
      if (!/^[A-Z0-9]{4,7}$/.test(t)) return setErro(corpo, 'Ticker inválido.');
      if (!novo.data) return setErro(corpo, 'Informe a data.');
      if (novo.data > hojeISO()) return setErro(corpo, 'A data não pode ser futura.');
      if (!(novo.qtd > 0) && novo.tipo !== 'desdobramento') return setErro(corpo, 'Quantidade inválida.');
      if (!(novo.preco > 0) && !((novo.tipo === 'bonificacao' || novo.tipo === 'desdobramento') && novo.preco >= 0)) return setErro(corpo, 'Preço inválido.');
      if (novo.taxas < 0) return setErro(corpo, 'Taxas inválidas.');
      if (novo.tipo !== 'compra' && !s.ativos[t]) return setErro(corpo, `Não há compras de ${t} registradas.`);
      const lista = s.operacoes.filter((x) => x.id !== novo.id).concat(novo);
      const e = validarSequencia(lista);
      if (e) return setErro(corpo, e);
      if (!s.ativos[t]) {
        const ativo = { ticker: t, tipo: selTipo.value, nome: '', classeId: selC.value, subclasseId: selS.value || null, meta: null };
        store.mutate((x) => { x.ativos[t] = ativo; }, { acao: 'inclusão', entidade: 'Ativo', ref: t, descricao: `Ativo ${t} cadastrado (${TIPOS_ATIVO[ativo.tipo]})`, depois: ativo });
      }
      const desc = novo.tipo === 'desdobramento' ? `${novo.fator >= 1 ? 'Desdobramento' : 'Grupamento'} de ${t} (fator ${fmtNum(novo.fator, 4).replace(/,?0+$/, '')}) em ${fmtData(novo.data)}` : `${TIPOS_OPERACAO[novo.tipo]} de ${fmtNum(novo.qtd, novo.qtd % 1 ? 4 : 0)} ${t} a ${fmtBRL(novo.preco)} em ${fmtData(novo.data)}`;
      store.mutate((x) => {
        if (orig) x.operacoes[x.operacoes.findIndex((y) => y.id === orig.id)] = novo;
        else x.operacoes.push(novo);
      }, { acao: orig ? 'alteração' : 'inclusão', entidade: 'Operação', ref: novo.id, descricao: desc, antes: orig, depois: novo });
      fechar();
      toast(orig ? 'Operação atualizada' : 'Operação registrada');
      if (!s.cotacoes[t]) app.buscarCotacao(t);
    });
    corpo.querySelector('[data-excluir]')?.addEventListener('click', async () => {
      const lista = s.operacoes.filter((x) => x.id !== orig.id);
      const e = validarSequencia(lista);
      if (e) return setErro(corpo, 'Não é possível excluir: ' + e);
      if (!(await confirmar('Excluir operação?', `${TIPOS_OPERACAO[orig.tipo]} de ${fmtNum(orig.qtd, 0)} ${orig.ticker} em ${fmtData(orig.data)}. A exclusão fica registrada no histórico.`, 'Excluir', true))) return;
      store.mutate((x) => { x.operacoes = x.operacoes.filter((y) => y.id !== orig.id); },
        { acao: 'exclusão', entidade: 'Operação', ref: orig.id, descricao: `Exclusão: ${orig.tipo} de ${fmtNum(orig.qtd, 0)} ${orig.ticker} em ${fmtData(orig.data)}`, antes: orig });
      toast('Operação excluída');
    });
  });
}

// ============================================================ Provento
export function formProvento(id = null, pre = {}) {
  const s = st();
  const orig = id ? s.proventos.find((p) => p.id === id) : null;
  const ticker0 = orig?.ticker || pre.ticker || '';
  const p = orig ? deepClone(orig) : {
    ticker: ticker0, tipo: s.ativos[ticker0]?.tipo === 'fii' ? 'rendimento' : 'dividendo', modo: 'porCota',
    valorPorCota: '', qtd: '', valorTotal: '', informadoComo: 'bruto', aplicarIR: true, dataCom: hojeISO(), dataPag: hojeISO(),
  };
  const emCarteira = Object.keys(s.ativos).sort();
  const html = `
    <div class="campo"><label>Ticker</label><input name="ticker" list="dlProv" value="${esc(p.ticker)}" autocapitalize="characters" autocomplete="off" placeholder="Ex.: MXRF11"></div>
    ${datalist('dlProv', emCarteira)}
    <div class="campo"><label>Tipo</label><select name="tipo">${Object.entries(TIPOS_PROVENTO).map(([k, v]) => `<option value="${k}" ${k === p.tipo ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="duas"><div class="campo"><label>Data COM</label><input type="date" name="dataCom" value="${p.dataCom || ''}"></div>
      <div class="campo"><label>Data de pagamento</label><input type="date" name="dataPag" value="${p.dataPag || ''}"></div></div>
    <div id="sugBase"></div>
    <label class="pequeno muted" style="font-weight:600">Lançar por</label>
    ${seg('modo', { porCota: 'Valor por cota', total: 'Valor total' }, p.modo)}
    <div id="boxPorCota" class="duas"><div class="campo"><label>Valor por cota (R$)</label><input name="valorPorCota" inputmode="decimal" value="${p.valorPorCota !== '' ? fmtNum(Number(p.valorPorCota), 4).replace(/0{1,2}$/, '') : ''}"></div>
      <div class="campo"><label>Quantidade</label><input name="qtd" inputmode="decimal" value="${p.qtd !== '' ? fmtNum(Number(p.qtd), 0) : ''}"><div class="ajuda" id="ajQtd"></div></div></div>
    <div id="boxTotal" class="campo"><label>Valor total (R$)</label><input name="valorTotal" inputmode="decimal" value="${p.valorTotal !== '' ? fmtNum(Number(p.valorTotal), 2) : ''}"></div>
    <label class="pequeno muted" style="font-weight:600">O valor informado é</label>
    ${seg('informadoComo', { bruto: 'Bruto (app calcula o IR)', liquido: 'Líquido (já descontado)' }, p.informadoComo)}
    <label class="check"><input type="checkbox" name="aplicarIR" ${p.aplicarIR !== false ? 'checked' : ''}> Aplicar IR conforme Configurações</label>
    <div class="resumo-form" id="resProv"></div>
    <div class="erro"></div>
    <button class="btn" data-salvar>${orig ? 'Salvar alterações' : 'Registrar provento'}</button>
    ${orig ? '<button class="btn perigo" data-excluir style="margin-top:10px">Excluir provento</button>' : ''}`;
  abrirFolha(orig ? 'Editar provento' : 'Novo provento', html, (corpo, fechar) => {
    let qtdEditada = !!orig;
    let ultSugTicker = null;
    const montarObj = () => ({
      id: orig?.id || uid(), criadoEm: orig?.criadoEm || new Date().toISOString(),
      ticker: val(corpo, 'ticker').trim().toUpperCase(), tipo: val(corpo, 'tipo'), modo: val(corpo, 'modo'),
      valorPorCota: parseNum(val(corpo, 'valorPorCota')), qtd: parseNum(val(corpo, 'qtd')), valorTotal: parseNum(val(corpo, 'valorTotal')),
      informadoComo: val(corpo, 'informadoComo'), aplicarIR: corpo.querySelector('[name="aplicarIR"]').checked,
      dataCom: val(corpo, 'dataCom'), dataPag: val(corpo, 'dataPag'),
    });
    const atualizar = (origem) => {
      const o = montarObj();
      corpo.querySelector('#boxPorCota').style.display = o.modo === 'porCota' ? '' : 'none';
      corpo.querySelector('#boxTotal').style.display = o.modo === 'total' ? '' : 'none';
      if (o.ticker && o.dataCom) {
        const q = qtdNaData(s, o.ticker, o.dataCom);
        corpo.querySelector('#ajQtd').textContent = `Na data COM: ${fmtNum(q, 0)} cotas`;
        if (!qtdEditada && o.modo === 'porCota' && origem !== 'qtd') corpo.querySelector('[name="qtd"]').value = q ? fmtNum(q, 0) : '';
      }
      // sugestões da base (só redesenha quando o ticker muda, para não perder o toque no iPhone)
      if (o.ticker !== ultSugTicker) {
      ultSugTicker = o.ticker;
      const sug = s.baseDividendos.filter((b) => b.ticker === o.ticker && b.tipo !== 'bonificacao').sort((a, b) => ((b.dataPag || b.dataCom || '') > (a.dataPag || a.dataCom || '') ? 1 : -1)).slice(0, 6);
      corpo.querySelector('#sugBase').innerHTML = sug.length && !orig ? `<div class="pequeno muted" style="margin-bottom:6px">Da base de dividendos (toque para preencher):</div><div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px">${sug.map((b, i) => `<button type="button" class="tag az" data-sug="${i}">${fmtData(b.dataPag || b.dataCom)} · ${fmtNum(b.valor, 4)}${b.tipo && b.tipo !== 'dividendo' ? ' · ' + (TIPOS_BASE[b.tipo] || '') : ''}</button>`).join('')}</div>` : '';
      corpo.querySelectorAll('[data-sug]').forEach((b) => b.addEventListener('click', () => {
        const x = sug[Number(b.dataset.sug)];
        corpo.querySelector('[name="dataCom"]').value = x.dataCom || '';
        corpo.querySelector('[name="dataPag"]').value = x.dataPag || x.dataCom || '';
        corpo.querySelector('[name="valorPorCota"]').value = fmtNum(x.valor, 4);
        const tp = x.tipo === 'dividendo' && s.ativos[o.ticker]?.tipo === 'fii' ? 'rendimento' : x.tipo;
        if (tp && TIPOS_PROVENTO[tp]) { corpo.querySelector('[name="tipo"]').value = tp; tipoEditado = true; }
        qtdEditada = false;
        atualizar();
      }));
      }
      const calc = calcularProventos({ ...s, proventos: s.proventos.filter((x) => x.id !== o.id).concat(o) }).find((x) => x.id === o.id);
      corpo.querySelector('#resProv').innerHTML = calc && calc.bruto > 0
        ? `<div class="l"><span>Bruto</span><b>${fmtBRL(calc.bruto)}</b></div><div class="l"><span>IR (${fmtPct(calc.aliquota, 1)})</span><span>${fmtBRL(calc.ir)}</span></div><div class="l"><span>Líquido</span><b class="pos">${fmtBRL(calc.liquido)}</b></div>`
        : '<span class="muted">Informe os valores.</span>';
    };
    ligarSegs(corpo, () => atualizar());
    let tipoEditado = !!orig;
    corpo.querySelector('[name="tipo"]').addEventListener('change', () => { tipoEditado = true; });
    corpo.querySelector('[name="ticker"]').addEventListener('change', () => {
      const t = val(corpo, 'ticker').trim().toUpperCase();
      if (!tipoEditado && s.ativos[t]) corpo.querySelector('[name="tipo"]').value = s.ativos[t].tipo === 'fii' ? 'rendimento' : 'dividendo';
    });
    corpo.querySelector('[name="qtd"]').addEventListener('input', () => { qtdEditada = true; });
    corpo.addEventListener('input', (e) => atualizar(e.target.name));
    corpo.addEventListener('change', (e) => atualizar(e.target.name));
    atualizar();

    corpo.querySelector('[data-salvar]').addEventListener('click', () => {
      const o = montarObj();
      if (!/^[A-Z0-9]{4,7}$/.test(o.ticker)) return setErro(corpo, 'Ticker inválido.');
      if (!o.dataPag && !o.dataCom) return setErro(corpo, 'Informe ao menos a data de pagamento.');
      if (o.modo === 'porCota' && !(o.valorPorCota > 0 && o.qtd > 0)) return setErro(corpo, 'Informe valor por cota e quantidade.');
      if (o.modo === 'total' && !(o.valorTotal > 0)) return setErro(corpo, 'Informe o valor total.');
      if (o.modo === 'porCota') delete o.valorTotal; else { delete o.valorPorCota; delete o.qtd; }
      store.mutate((x) => {
        if (orig) x.proventos[x.proventos.findIndex((y) => y.id === orig.id)] = o;
        else x.proventos.push(o);
      }, { acao: orig ? 'alteração' : 'inclusão', entidade: 'Provento', ref: o.id, descricao: `${TIPOS_PROVENTO[o.tipo]} de ${o.ticker} (pag. ${fmtData(o.dataPag)})`, antes: orig, depois: o });
      fechar();
      toast(orig ? 'Provento atualizado' : 'Provento registrado');
    });
    corpo.querySelector('[data-excluir]')?.addEventListener('click', async () => {
      if (!(await confirmar('Excluir provento?', `${TIPOS_PROVENTO[orig.tipo]} de ${orig.ticker} pago em ${fmtData(orig.dataPag)}.`, 'Excluir', true))) return;
      store.mutate((x) => { x.proventos = x.proventos.filter((y) => y.id !== orig.id); },
        { acao: 'exclusão', entidade: 'Provento', ref: orig.id, descricao: `Exclusão: ${TIPOS_PROVENTO[orig.tipo]} de ${orig.ticker} (pag. ${fmtData(orig.dataPag)})`, antes: orig });
      toast('Provento excluído');
    });
  });
}

// ============================================================ Renda fixa
export function formRF(id = null) {
  const s = st();
  const orig = id ? s.rendaFixa.find((r) => r.id === id) : null;
  const r = orig ? deepClone(orig) : { nome: '', emissor: '', indexador: 'pos', taxa: '', dataAplicacao: hojeISO(), vencimento: '', valorAplicado: '', classeId: s.config.classePadrao.rf, subclasseId: '', resgates: [] };
  const rotTaxa = { pos: 'Percentual do CDI (%)', pre: 'Taxa prefixada (% ao ano)', ipca: 'Taxa acima do IPCA (% ao ano)' };
  const html = `
    <div class="campo"><label>Nome do título</label><input name="nome" value="${esc(r.nome)}" placeholder="Ex.: CDB Nubank 110% CDI"></div>
    <div class="campo"><label>Emissor / banco</label><input name="emissor" value="${esc(r.emissor)}" placeholder="Ex.: Nu Financeira"></div>
    <div class="campo"><label>Indexador</label><select name="indexador">${Object.entries(INDEXADORES).map(([k, v]) => `<option value="${k}" ${k === r.indexador ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="campo"><label id="rotTaxa">${rotTaxa[r.indexador]}</label><input name="taxa" inputmode="decimal" value="${r.taxa !== '' ? fmtNum(Number(r.taxa), 2) : ''}"><div class="ajuda" id="ajTaxa"></div></div>
    <div class="duas"><div class="campo"><label>Data da aplicação</label><input type="date" name="dataAplicacao" value="${r.dataAplicacao}"></div>
      <div class="campo"><label>Vencimento</label><input type="date" name="vencimento" value="${r.vencimento || ''}"></div></div>
    <div class="campo"><label>Valor aplicado (R$)</label><input name="valorAplicado" inputmode="decimal" value="${r.valorAplicado !== '' ? fmtNum(Number(r.valorAplicado), 2) : ''}"></div>
    <div class="duas"><div class="campo"><label>Classe</label><select name="classeId">${opcoesClasse(r.classeId)}</select></div>
      <div class="campo"><label>Subclasse</label><select name="subclasseId">${opcoesSub(r.classeId, r.subclasseId)}</select></div></div>
    <div class="resumo-form" id="resRF"></div>
    <div class="erro"></div>
    <button class="btn" data-salvar>${orig ? 'Salvar alterações' : 'Registrar aplicação'}</button>
    ${orig ? '<button class="btn perigo" data-excluir style="margin-top:10px">Excluir título</button>' : ''}`;
  abrirFolha(orig ? 'Editar renda fixa' : 'Nova aplicação', html, (corpo, fechar) => {
    ligarClasseSub(corpo);
    const montar = () => ({
      ...r, id: orig?.id || uid(), criadoEm: orig?.criadoEm || new Date().toISOString(),
      nome: val(corpo, 'nome').trim(), emissor: val(corpo, 'emissor').trim(), indexador: val(corpo, 'indexador'),
      taxa: parseNum(val(corpo, 'taxa')), dataAplicacao: val(corpo, 'dataAplicacao'), vencimento: val(corpo, 'vencimento'),
      valorAplicado: parseNum(val(corpo, 'valorAplicado')), classeId: val(corpo, 'classeId'), subclasseId: val(corpo, 'subclasseId') || null,
      resgates: r.resgates || [],
    });
    const atualizar = () => {
      const o = montar();
      corpo.querySelector('#rotTaxa').textContent = rotTaxa[o.indexador];
      corpo.querySelector('#ajTaxa').textContent = o.indexador === 'pos' ? 'Ex.: 110 para 110% do CDI. O CDI diário vem do Banco Central.' : o.indexador === 'ipca' ? 'Ex.: 6,5 para IPCA + 6,5% a.a. O IPCA vem do Banco Central.' : 'Ex.: 12,5 para 12,5% ao ano.';
      if (o.valorAplicado > 0 && o.taxa >= 0 && o.dataAplicacao && o.dataAplicacao <= hojeISO()) {
        const av = avaliarRF(s, o, hojeISO());
        corpo.querySelector('#resRF').innerHTML = `<div class="l"><span>Valor bruto hoje</span><b>${fmtBRL(av.valorBruto)}</b></div><div class="l"><span>IR (${fmtPct(av.aliquota, 1)} · ${av.dias} dias)</span><span>${fmtBRL(av.ir)}</span></div><div class="l"><span>Valor líquido hoje</span><b class="pos">${fmtBRL(av.valorLiquido)}</b></div>`;
      } else corpo.querySelector('#resRF').innerHTML = '<span class="muted">Preencha taxa, data e valor para ver o valor atual.</span>';
    };
    corpo.addEventListener('input', atualizar);
    corpo.addEventListener('change', atualizar);
    atualizar();
    corpo.querySelector('[data-salvar]').addEventListener('click', () => {
      const o = montar();
      if (!o.nome) return setErro(corpo, 'Informe o nome do título.');
      if (!(o.taxa >= 0)) return setErro(corpo, 'Taxa inválida.');
      if (!o.dataAplicacao || o.dataAplicacao > hojeISO()) return setErro(corpo, 'Data da aplicação inválida.');
      if (o.vencimento && o.vencimento <= o.dataAplicacao) return setErro(corpo, 'Vencimento deve ser após a aplicação.');
      if (!(o.valorAplicado > 0)) return setErro(corpo, 'Valor aplicado inválido.');
      store.mutate((x) => {
        if (orig) x.rendaFixa[x.rendaFixa.findIndex((y) => y.id === orig.id)] = o;
        else x.rendaFixa.push(o);
      }, { acao: orig ? 'alteração' : 'inclusão', entidade: 'Renda fixa', ref: o.id, descricao: `${orig ? 'Alteração' : 'Aplicação'}: ${o.nome} — ${fmtBRL(o.valorAplicado)} em ${fmtData(o.dataAplicacao)}`, antes: orig, depois: o });
      fechar();
      toast(orig ? 'Título atualizado' : 'Aplicação registrada');
      app.atualizarIndices?.();
    });
    corpo.querySelector('[data-excluir]')?.addEventListener('click', async () => {
      if (!(await confirmar('Excluir título?', `${orig.nome} e todos os seus resgates serão excluídos (fica registrado no histórico).`, 'Excluir', true))) return;
      store.mutate((x) => { x.rendaFixa = x.rendaFixa.filter((y) => y.id !== orig.id); },
        { acao: 'exclusão', entidade: 'Renda fixa', ref: orig.id, descricao: `Exclusão: ${orig.nome}`, antes: orig });
      toast('Título excluído');
    });
  });
}

function escolherRFParaResgate() {
  const s = st();
  const hoje = hojeISO();
  const lista = s.rendaFixa.map((r) => ({ r, av: avaliarRF(s, r, hoje) })).filter((x) => x.av.valorBruto > 0.005);
  if (!lista.length) { toast('Nenhum título de renda fixa com saldo'); return; }
  abrirFolha('Resgatar de qual título?', `<div class="lista">${lista.map(({ r, av }) => `<div class="item" data-id="${r.id}"><div class="meio"><div class="t1">${esc(r.nome)}</div><div class="t2">${esc(r.emissor || '')}</div></div><div class="dir"><div class="t1">${fmtBRL(av.valorBruto)}</div><div class="pequeno muted">bruto</div></div></div>`).join('')}</div>`, (corpo) => {
    corpo.addEventListener('click', (e) => { const id = e.target.closest('[data-id]')?.dataset.id; if (id) formResgate(id); });
  });
}

export function formResgate(rfId, resgateId = null) {
  const s = st();
  const rf = s.rendaFixa.find((r) => r.id === rfId);
  const orig = resgateId ? rf.resgates.find((x) => x.id === resgateId) : null;
  const html = `
    <div class="kv"><span>Título</span><b>${esc(rf.nome)}</b></div>
    <div class="duas" style="margin-top:10px"><div class="campo"><label>Data do resgate</label><input type="date" name="data" value="${orig?.data || hojeISO()}"></div>
      <div class="campo"><label>Valor bruto resgatado (R$)</label><input name="valor" inputmode="decimal" value="${orig ? fmtNum(orig.valor, 2) : ''}"></div></div>
    <button type="button" class="btn sec peq" data-total>Resgatar tudo</button>
    <div class="resumo-form" id="resRes" style="margin-top:12px"></div>
    <div class="erro"></div>
    <button class="btn" data-salvar>${orig ? 'Salvar alterações' : 'Registrar resgate'}</button>
    ${orig ? '<button class="btn perigo" data-excluir style="margin-top:10px">Excluir resgate</button>' : ''}`;
  abrirFolha(orig ? 'Editar resgate' : 'Resgate', html, (corpo, fechar) => {
    const base = { ...rf, resgates: rf.resgates.filter((x) => x.id !== orig?.id) };
    const disponivel = (data) => avaliarRF(s, base, data).valorBruto;
    const atualizar = () => {
      const data = val(corpo, 'data'), valor = parseNum(val(corpo, 'valor'));
      if (!data) return;
      const disp = disponivel(data);
      let h = `<div class="l"><span>Saldo bruto na data</span><b>${fmtBRL(disp)}</b></div>`;
      if (valor > 0) {
        const tmp = { ...base, resgates: [...base.resgates, { id: 'tmp', data, valor }] };
        const rr = avaliarRF(s, tmp, data).resgates.find((x) => x.id === 'tmp');
        if (rr) h += `<div class="l"><span>Rendimento no resgate</span><span>${fmtBRL(rr.rendimento)}</span></div><div class="l"><span>IR (${fmtPct(rr.aliquota, 1)})</span><span>${fmtBRL(rr.ir)}</span></div><div class="l"><span>Líquido a receber</span><b class="pos">${fmtBRL(rr.liquido)}</b></div>`;
      }
      corpo.querySelector('#resRes').innerHTML = h;
    };
    corpo.addEventListener('input', atualizar);
    corpo.addEventListener('change', atualizar);
    corpo.querySelector('[data-total]').addEventListener('click', () => {
      corpo.querySelector('[name="valor"]').value = fmtNum(Math.floor(disponivel(val(corpo, 'data')) * 100) / 100, 2);
      atualizar();
    });
    atualizar();
    corpo.querySelector('[data-salvar]').addEventListener('click', () => {
      const data = val(corpo, 'data'), valor = parseNum(val(corpo, 'valor'));
      if (!data || data < rf.dataAplicacao || data > hojeISO()) return setErro(corpo, 'Data inválida.');
      if (!(valor > 0)) return setErro(corpo, 'Valor inválido.');
      if (valor > disponivel(data) + 0.01) return setErro(corpo, 'Valor maior que o saldo bruto na data.');
      const novo = { id: orig?.id || uid(), data, valor, criadoEm: orig?.criadoEm || new Date().toISOString() };
      store.mutate((x) => {
        const t = x.rendaFixa.find((y) => y.id === rf.id);
        t.resgates = t.resgates.filter((y) => y.id !== novo.id).concat(novo);
      }, { acao: orig ? 'alteração' : 'inclusão', entidade: 'Resgate', ref: novo.id, descricao: `Resgate de ${fmtBRL(valor)} de ${rf.nome} em ${fmtData(data)}`, antes: orig, depois: novo });
      fechar();
      toast('Resgate registrado');
    });
    corpo.querySelector('[data-excluir]')?.addEventListener('click', async () => {
      if (!(await confirmar('Excluir resgate?', `Resgate de ${fmtBRL(orig.valor)} em ${fmtData(orig.data)}.`, 'Excluir', true))) return;
      store.mutate((x) => { const t = x.rendaFixa.find((y) => y.id === rf.id); t.resgates = t.resgates.filter((y) => y.id !== orig.id); },
        { acao: 'exclusão', entidade: 'Resgate', ref: orig.id, descricao: `Exclusão de resgate de ${rf.nome} (${fmtBRL(orig.valor)} em ${fmtData(orig.data)})`, antes: orig });
      toast('Resgate excluído');
    });
  });
}

// ============================================================ Detalhes
export function detalheAtivo(ticker) {
  const s = st();
  const res = app.resumo();
  const a = res.ativos.find((x) => x.ticker === ticker);
  const cad = s.ativos[ticker] || {};
  const pos = posicoes(s)[ticker];
  const ops = s.operacoes.filter((o) => o.ticker === ticker).sort((x, y) => (y.data > x.data ? 1 : -1));
  const provs = res.proventos.filter((p) => p.ticker === ticker).sort((x, y) => ((y.dataPag || '') > (x.dataPag || '') ? 1 : -1));
  const kv = (k, v) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`;
  const html = `
    <div class="muted" style="margin-bottom:10px">${esc(cad.nome || s.cotacoes[ticker]?.nome || '')} · ${TIPOS_ATIVO[cad.tipo] || ''}</div>
    <div class="card">
      ${a ? kv('Quantidade', fmtNum(a.qtd, a.qtd % 1 ? 4 : 0)) + kv('Preço médio', fmtBRL(a.pm)) + kv('Custo total', fmtBRL(a.custo)) + kv('Cotação', `${fmtBRL(a.preco)}${a.semCotacao ? ' (sem cotação)' : ''}`) + kv('Valor atual', `<b>${fmtBRL(a.valor)}</b>`) + kv('Resultado', `<span class="${a.lucro >= 0 ? 'pos' : 'neg'}">${fmtBRL(a.lucro)} (${fmtPct(a.lucroPct)})</span>`) + kv('DY 12m / YoC', `${fmtPct(a.dy12m)} / ${fmtPct(a.yoc)}`) + kv('Proventos 12m', fmtBRL(a.proventos12m)) + kv('% da carteira', fmtPct(a.pctCarteira)) : kv('Posição', 'zerada')}
      ${pos ? kv('Lucro realizado (vendas)', fmtBRL(pos.lucroRealizado)) : ''}
      ${kv('Classe / subclasse', `${esc(a?.classeNome || '')} / ${esc(a?.subclasseNome || '')}`)}
      ${kv('Meta dentro da subclasse', cad.meta == null ? 'auto' : fmtPct(cad.meta, 1))}
    </div>
    <div class="botoes"><button class="btn sec" data-a="compra">Comprar</button><button class="btn sec" data-a="venda">Vender</button></div>
    <div class="botoes"><button class="btn sec" data-a="provento">Lançar provento</button><button class="btn sec" data-a="editar">Editar ativo</button></div>
    <div class="secao-titulo">Operações</div>
    <div class="lista">${ops.map((o) => `<div class="item" data-op="${o.id}"><div class="meio"><div class="t1">${TIPOS_OPERACAO[o.tipo]}</div><div class="t2">${fmtData(o.data)} · ${fmtNum(o.qtd, o.qtd % 1 ? 4 : 0)} × ${fmtBRL(o.preco)}${o.taxas ? ` + taxas ${fmtBRL(o.taxas)}` : ''}</div></div><div class="dir"><b class="${o.tipo === 'venda' ? 'neg' : ''}">${fmtBRL(o.qtd * o.preco)}</b></div></div>`).join('') || '<div class="vazio">Sem operações</div>'}</div>
    <div class="secao-titulo">Proventos</div>
    <div class="lista">${provs.map((p) => `<div class="item" data-prov="${p.id}"><div class="meio"><div class="t1">${TIPOS_PROVENTO[p.tipo]}</div><div class="t2">Pag. ${fmtData(p.dataPag)}</div></div><div class="dir"><b class="pos">${fmtBRL(p.liquido)}</b></div></div>`).join('') || '<div class="vazio">Sem proventos</div>'}</div>`;
  abrirFolha(esc(ticker), html, (corpo) => {
    corpo.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]')?.dataset.a;
      const op = e.target.closest('[data-op]')?.dataset.op;
      const pv = e.target.closest('[data-prov]')?.dataset.prov;
      if (b === 'compra' || b === 'venda') formOperacao(null, { tipo: b, ticker });
      else if (b === 'provento') formProvento(null, { ticker });
      else if (b === 'editar') formAtivo(ticker);
      else if (op) formOperacao(op);
      else if (pv) formProvento(pv);
    });
  });
}

export function formAtivo(ticker) {
  const s = st();
  const orig = s.ativos[ticker];
  const a = deepClone(orig);
  const html = `
    <div class="campo"><label>Nome</label><input name="nome" value="${esc(a.nome || s.cotacoes[ticker]?.nome || '')}"></div>
    <div class="campo"><label>Tipo</label><select name="tipo">${Object.entries(TIPOS_ATIVO).map(([k, v]) => `<option value="${k}" ${k === a.tipo ? 'selected' : ''}>${v}</option>`).join('')}</select><div class="ajuda">O tipo define a regra de IR (ação, FII ou ETF).</div></div>
    <div class="duas"><div class="campo"><label>Classe</label><select name="classeId">${opcoesClasse(a.classeId)}</select></div>
      <div class="campo"><label>Subclasse</label><select name="subclasseId">${opcoesSub(a.classeId, a.subclasseId)}</select></div></div>
    <div class="campo"><label>Meta dentro da subclasse (%)</label><input name="meta" inputmode="decimal" value="${a.meta == null ? '' : fmtNum(a.meta * 100, 1)}" placeholder="em branco = divide igualmente"><div class="ajuda">Use 0 para não receber novos aportes.</div></div>
    <div class="erro"></div>
    <button class="btn" data-salvar>Salvar</button>`;
  abrirFolha(`Editar ${esc(ticker)}`, html, (corpo, fechar) => {
    ligarClasseSub(corpo);
    corpo.querySelector('[data-salvar]').addEventListener('click', () => {
      const metaTxt = val(corpo, 'meta').trim();
      const meta = metaTxt === '' ? null : parseNum(metaTxt) / 100;
      if (meta != null && !(meta >= 0 && meta <= 1)) return setErro(corpo, 'Meta deve estar entre 0 e 100%.');
      const novo = { ...a, nome: val(corpo, 'nome').trim(), tipo: val(corpo, 'tipo'), classeId: val(corpo, 'classeId'), subclasseId: val(corpo, 'subclasseId') || null, meta };
      store.mutate((x) => { x.ativos[ticker] = novo; }, { acao: 'alteração', entidade: 'Ativo', ref: ticker, descricao: `Cadastro de ${ticker} alterado`, antes: orig, depois: novo });
      fechar();
      toast('Ativo atualizado');
    });
  });
}

export function detalheRF(id) {
  const s = st();
  const rf = s.rendaFixa.find((r) => r.id === id);
  const av = avaliarRF(s, rf, hojeISO());
  const kv = (k, v) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`;
  const html = `
    <div class="card">
      ${kv('Emissor', esc(rf.emissor || '—'))}${kv('Indexador', `${INDEXADORES[rf.indexador]} ${fmtNum(Number(rf.taxa), 2)}${rf.indexador === 'pos' ? '% do CDI' : '% a.a.'}`)}
      ${kv('Aplicação', `${fmtData(rf.dataAplicacao)} · ${fmtBRL(rf.valorAplicado)}`)}${kv('Vencimento', fmtData(rf.vencimento))}
      ${kv('Principal remanescente', fmtBRL(av.principal))}${kv('Valor bruto', fmtBRL(av.valorBruto))}
      ${kv(`IR (${fmtPct(av.aliquota, 1)} · ${av.dias} dias)`, fmtBRL(av.ir))}${kv('Valor líquido', `<b class="pos">${fmtBRL(av.valorLiquido)}</b>`)}
      ${kv('Rendimento líquido', fmtBRL(av.rendimentoLiquido))}
    </div>
    <div class="botoes"><button class="btn sec" data-a="resgate">Registrar resgate</button><button class="btn sec" data-a="editar">Editar título</button></div>
    <div class="secao-titulo">Resgates</div>
    <div class="lista">${av.resgates.map((r) => `<div class="item" data-res="${r.id}"><div class="meio"><div class="t1">${fmtData(r.data)}</div><div class="t2">Rendimento ${fmtBRL(r.rendimento)} · IR ${fmtBRL(r.ir)}</div></div><div class="dir"><b>${fmtBRL(r.valor)}</b><div class="pequeno pos">líq. ${fmtBRL(r.liquido)}</div></div></div>`).join('') || '<div class="vazio">Sem resgates</div>'}</div>
    ${Object.keys(s.indices.cdi).length ? '' : '<div class="aviso alerta" style="margin-top:10px"><div><b>Índices ainda não carregados</b>Os valores usam CDI/IPCA de reserva até a atualização com o Banco Central.</div></div>'}`;
  abrirFolha(esc(rf.nome), html, (corpo) => {
    corpo.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]')?.dataset.a;
      const r = e.target.closest('[data-res]')?.dataset.res;
      if (b === 'resgate') formResgate(id);
      else if (b === 'editar') formRF(id);
      else if (r) formResgate(id, r);
    });
  });
}

export function detalheIRMes(ym) {
  const s = st();
  const m = apuracaoIR(s, hojeISO()).find((x) => x.ym === ym);
  if (!m) return;
  const kv = (k, v) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`;
  const html = `
    <div class="card">
      ${kv('Total vendido em ações', fmtBRL(m.vendasAcoes))}${kv('Isenção (vendas ações ≤ limite)', m.isento ? 'Sim' : 'Não')}
      ${kv('Resultado ações', fmtBRL(m.lucroAcoes))}${kv('Resultado ETF', fmtBRL(m.lucroEtf))}${kv('Resultado FII', fmtBRL(m.lucroFii))}
      ${kv('Base tributável ações+ETF (após compensação)', fmtBRL(m.baseComum))}${kv('Base tributável FII (após compensação)', fmtBRL(m.baseFii))}
      ${kv('Imposto do mês', fmtBRL(m.impComum + m.impFii))}${kv('IRRF retido (0,005%)', fmtBRL(m.irrf))}
      ${kv('Imposto acumulado de meses anteriores', fmtBRL(m.acumuladoAnterior))}
      ${kv('<b>DARF a pagar (código 6015)</b>', `<b>${fmtBRL(m.darf)}</b>`)}${m.vencimento ? kv('Vencimento', fmtData(m.vencimento)) : ''}
      ${kv('Prejuízo a compensar — ações/ETF', fmtBRL(m.prejComumSaldo))}${kv('Prejuízo a compensar — FII', fmtBRL(m.prejFiiSaldo))}
    </div>
    <div class="secao-titulo">Vendas do mês</div>
    <div class="card rolavel"><table class="tabela"><thead><tr><th>Data</th><th>Ativo</th><th class="n">Valor</th><th class="n">Resultado</th></tr></thead><tbody>
    ${m.vendas.map((v) => `<tr><td>${fmtData(v.data)}</td><td>${esc(v.ticker)} <span class="tag">${TIPOS_ATIVO[v.tipo]}</span></td><td class="n">${fmtBRL(v.valorBruto)}</td><td class="n ${v.lucro >= 0 ? 'pos' : 'neg'}">${fmtBRL(v.lucro)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Sem vendas (apenas imposto acumulado)</td></tr>'}
    </tbody></table></div>`;
  abrirFolha(`IR — ${fmtMes(ym)}`, html);
}

// ============================================================ Base de dividendos (registro)
export function formBase(id = null) {
  const s = st();
  const orig = id ? s.baseDividendos.find((b) => b.id === id) : null;
  const b = orig ? deepClone(orig) : { ticker: '', tipo: 'dividendo', dataRef: '', valor: '', dataCom: hojeISO(), dataPag: hojeISO() };
  const html = `
    <div class="campo"><label>Ticker</label><input name="ticker" list="dlBase" value="${esc(b.ticker)}" autocapitalize="characters" autocomplete="off"></div>
    ${datalist('dlBase', tickersConhecidos())}
    <div class="campo"><label>Tipo</label><select name="tipo">${Object.entries(TIPOS_BASE).map(([k, v]) => `<option value="${k}" ${k === (b.tipo || 'dividendo') ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="campo"><label id="rotValorBase">${b.tipo === 'bonificacao' ? 'Proporção (ações recebidas por ação)' : 'Valor por cota (R$)'}</label><input name="valor" inputmode="decimal" value="${b.valor !== '' ? fmtNum(Number(b.valor), 6).replace(/0+$/, '').replace(/,$/, ',00') : ''}"></div>
    <div class="duas"><div class="campo"><label>Data COM</label><input type="date" name="dataCom" value="${b.dataCom || ''}"></div>
      <div class="campo"><label>Data de pagamento</label><input type="date" name="dataPag" value="${b.dataPag || ''}"></div></div>
    <div class="erro"></div>
    ${orig && b.tipo === 'bonificacao' ? '<button class="btn sec" data-bonif style="margin-bottom:8px">Lançar esta bonificação na carteira</button>' : ''}
    <button class="btn" data-salvar>${orig ? 'Salvar alterações' : 'Adicionar registro'}</button>
    ${orig ? '<button class="btn perigo" data-excluir style="margin-top:10px">Excluir registro</button>' : ''}`;
  abrirFolha(orig ? 'Editar registro da base' : 'Novo registro da base', html, (corpo, fechar) => {
    corpo.querySelector('[name="tipo"]').addEventListener('change', (e) => {
      corpo.querySelector('#rotValorBase').textContent = e.target.value === 'bonificacao' ? 'Proporção (ações recebidas por ação)' : 'Valor por cota (R$)';
    });
    corpo.querySelector('[data-bonif]')?.addEventListener('click', () => {
      formOperacao(null, { tipo: 'bonificacao', ticker: orig.ticker, data: orig.dataPag || orig.dataCom, dataCom: orig.dataCom || orig.dataPag, proporcao: orig.valor });
    });
    corpo.querySelector('[data-salvar]').addEventListener('click', () => {
      const novo = {
        id: orig?.id || uid(), ticker: val(corpo, 'ticker').trim().toUpperCase(), valor: parseNum(val(corpo, 'valor')),
        dataCom: val(corpo, 'dataCom') || null, dataPag: val(corpo, 'dataPag') || null, tipo: val(corpo, 'tipo'),
        ...(orig?.dataRef ? { dataRef: orig.dataRef } : {}),
      };
      if (orig && orig.tipo !== novo.tipo) novo.tipoEditado = true;
      else if (orig?.tipoEditado) novo.tipoEditado = true;
      if (!/^[A-Z0-9]{4,7}$/.test(novo.ticker)) return setErro(corpo, 'Ticker inválido.');
      if (!(novo.valor > 0)) return setErro(corpo, novo.tipo === 'bonificacao' ? 'Proporção inválida.' : 'Valor por cota inválido.');
      if (!novo.dataCom && !novo.dataPag) return setErro(corpo, 'Informe a data COM ou a de pagamento.');
      store.mutate((x) => {
        if (orig) x.baseDividendos[x.baseDividendos.findIndex((y) => y.id === orig.id)] = novo;
        else x.baseDividendos.push(novo);
      }, { acao: orig ? 'alteração' : 'inclusão', entidade: 'Base de dividendos', ref: novo.id, descricao: `Base: ${novo.ticker} ${fmtNum(novo.valor, 4)}/cota (COM ${fmtData(novo.dataCom)})`, antes: orig, depois: novo });
      fechar();
      toast(orig ? 'Registro atualizado' : 'Registro adicionado');
    });
    corpo.querySelector('[data-excluir]')?.addEventListener('click', async () => {
      if (!(await confirmar('Excluir registro?', `${orig.ticker} — ${fmtNum(orig.valor, 4)} por cota (COM ${fmtData(orig.dataCom)}).`, 'Excluir', true))) return;
      store.mutate((x) => { x.baseDividendos = x.baseDividendos.filter((y) => y.id !== orig.id); },
        { acao: 'exclusão', entidade: 'Base de dividendos', ref: orig.id, descricao: `Base: exclusão de ${orig.ticker} (COM ${fmtData(orig.dataCom)})`, antes: orig });
      toast('Registro excluído');
    });
  });
}

export { fecharFolha };
