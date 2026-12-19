// Tela de Configurações
import * as store from './store.js';
import * as drive from './drive.js';
import { configPadrao } from './store.js';
import { uid, fmtNum, fmtPct, fmtData, fmtDataHora, fmtMes, parseNum, esc, deepClone } from './util.js';
import { toast, confirmar } from './ui.js';
import { TIPOS_ATIVO } from './calc.js';

let app = null;
export const initConfig = (a) => { app = a; };

const nfPct = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 });
const pct = (v) => (v == null || isNaN(v) ? '' : nfPct.format(Number((v * 100).toFixed(6))));
const campoPct = (nome, rot, v, ajuda = '') => `<div class="campo"><label>${rot}</label><input name="${nome}" inputmode="decimal" value="${pct(v)}">${ajuda ? `<div class="ajuda">${ajuda}</div>` : ''}</div>`;
const campoNum = (nome, rot, v, ajuda = '') => `<div class="campo"><label>${rot}</label><input name="${nome}" inputmode="decimal" value="${fmtNum(v, 2)}">${ajuda ? `<div class="ajuda">${ajuda}</div>` : ''}</div>`;

export function telaConfig() {
  const s = store.get();
  const c = s.config;
  const al = c.aliquotas;
  const conectado = drive.tokenValido();
  const meta = drive.syncMeta();
  const endereco = location.origin + location.pathname;
  const ultCdi = Object.keys(s.indices.cdi).sort().pop();
  const ultIpca = Object.keys(s.indices.ipca).sort().pop();

  const html = `
  <div class="secao-titulo">Google Drive</div>
  <div class="card" id="cfgDrive">
    <div class="kv"><span>Status</span><span class="${conectado ? 'pos' : 'neg'}">${conectado ? `Conectado (renova às ${fmtDataHora(drive.expiraEm()).slice(6)})` : 'Desconectado'}</span></div>
    <div class="kv"><span>Última sincronização</span><span>${meta.remotoModified ? fmtDataHora(meta.remotoModified) : 'nunca'}</span></div>
    <div class="campo" style="margin-top:10px"><label>Client ID do Google (OAuth)</label><input name="googleClientId" type="password" value="${esc(c.googleClientId)}" placeholder="xxxxx.apps.googleusercontent.com" autocomplete="off"><div class="ajuda">Criado no Google Cloud Console (veja o guia). Fica salvo só neste aparelho e no seu Drive.</div></div>
    <div class="pequeno muted" style="margin-bottom:10px">Endereço deste app (cadastre no Google Cloud): <b>${esc(endereco)}</b></div>
    <button class="btn sec" data-c="salvarClient">Salvar Client ID</button>
    <div class="botoes">
      <button class="btn" data-c="conectar">${conectado ? 'Reconectar' : 'Conectar'}</button>
      <button class="btn sec" data-c="sync" ${conectado ? '' : 'disabled'}>Sincronizar agora</button>
    </div>
    <div class="botoes">
      <button class="btn sec" data-c="conectarAlt">Login alternativo</button>
      <button class="btn perigo" data-c="desconectar" ${conectado ? '' : 'disabled'}>Desconectar</button>
    </div>
    <div class="pequeno muted" style="margin-top:8px">Os dados ficam num arquivo JSON numa pasta oculta do app no seu Drive (não aparece na lista de arquivos). O Google pede para reconectar a cada ~1 hora de uso; o app funciona offline e sincroniza quando reconectar. Use "Login alternativo" se o popup não abrir no iPhone.</div>
  </div>

  <div class="secao-titulo">Cotações (brapi.dev)</div>
  <div class="card" id="cfgBrapi">
    <div class="campo"><label>Token da brapi</label><input name="brapiToken" type="password" value="${esc(c.brapiToken)}" autocomplete="off" placeholder="cole aqui o seu token"><div class="ajuda">Gerado em brapi.dev/dashboard. Plano gratuito: 1.000 requisições/mês, 1 ticker e 1 requisição por vez, atraso de ~30 min.</div></div>
    ${(() => { const u = app.resumoUsoBrapi(); return `<div class="kv"><span>Usadas neste mês (contadas pelo app)</span><span>${u.req} de ${u.limite} · hoje ${u.reqDia}</span></div>`; })()}
    <div class="campo" style="margin-top:10px"><label>Limite mensal de requisições do seu plano</label><input name="brapiLimiteMensal" inputmode="numeric" value="${c.brapiLimiteMensal || 1000}"><div class="ajuda">A atualização automática divide o que sobra do mês pelos dias restantes, para não esgotar a cota. O botão de atualizar no topo sempre funciona.</div></div>
    <label class="check"><input type="checkbox" name="atualizarForaPregao" ${c.atualizarForaPregao ? 'checked' : ''}> Atualizar automaticamente também fora do pregão</label>
    <div class="ajuda" style="margin:-6px 0 10px">Desligado: fora do horário da B3 (dias úteis, 10h–18h30) o app atualiza só uma vez após o fechamento, porque os preços não mudam.</div>
    <div class="campo"><label>Atualizar cotações a cada (minutos)</label><input name="intervaloMin" inputmode="numeric" value="${c.intervaloMin}"><div class="ajuda">Ao abrir o app e ao voltar para ele, o app confere se esse tempo já passou desde a última atualização (${fmtDataHora(s.ultimaAtualizacao)}).</div></div>
    <div class="botoes"><button class="btn sec" data-c="salvarBrapi">Salvar</button><button class="btn" data-c="atualizar">Atualizar agora</button></div>
  </div>

  <div class="secao-titulo">Alíquotas e regras de IR (%)</div>
  <div class="card" id="cfgAliq">
    <div class="duas">${campoPct('acoes', 'Ações (operações comuns)', al.acoes)}${campoPct('etf', 'ETF de renda variável', al.etf)}</div>
    <div class="duas">${campoPct('fii', 'Venda de cotas de FII', al.fii)}${campoNum('isencaoAcoes', 'Isenção mensal vendas de ações (R$)', al.isencaoAcoes)}</div>
    <div class="duas">${campoPct('irrfVenda', 'IRRF sobre vendas', al.irrfVenda)}${campoNum('darfMinimo', 'DARF mínimo (R$)', al.darfMinimo)}</div>
    <div class="duas">${campoPct('jcp', 'IRRF sobre JCP', al.jcp)}${campoPct('rendimentosFii', 'IR sobre rendimentos de FII', al.rendimentosFii)}</div>
    <div class="duas">${campoPct('dividendos', 'IRRF dividendos (acima do limite)', al.dividendos)}${campoNum('dividendosLimite', 'Limite mensal por empresa (R$)', al.dividendosLimite)}</div>
    <div class="duas">${campoPct('rendTrib', 'IRRF "Rend. tributável"', al.rendTrib ?? 0.175, 'Confira no informe da empresa')}${campoPct('bonificacao', 'IR sobre bonificação', al.bonificacao ?? 0, 'Isenta: vai ao custo de aquisição')}</div>
    <label class="pequeno muted" style="font-weight:600">Tabela regressiva da renda fixa</label>
    <div class="duas" style="margin-top:6px">${al.rfTabela.map((f, i) => campoPct(`rf${i}`, f.ate == null ? `Acima de ${al.rfTabela[i - 1]?.ate ?? 0} dias` : `Até ${f.ate} dias`, f.aliq)).join('')}</div>
    <div class="botoes"><button class="btn sec" data-c="padraoAliq">Restaurar padrão</button><button class="btn" data-c="salvarAliq">Salvar alíquotas</button></div>
  </div>

  <div class="secao-titulo">Classes, subclasses e metas (KRAKEN)</div>
  <div class="card" id="cfgClasses">
    <div class="pequeno muted" style="margin-bottom:10px">Meta da classe = % da carteira. Meta da subclasse = % dentro da classe (em branco divide igualmente).</div>
    <div id="listaClasses"></div>
    <button class="btn sec" data-c="addClasse">+ Adicionar classe</button>
    <label class="pequeno muted" style="font-weight:600;display:block;margin-top:14px">Classe padrão por tipo</label>
    <div class="duas" style="margin-top:6px" id="padroes"></div>
    <div class="erro"></div>
    <button class="btn" data-c="salvarClasses">Salvar classes</button>
  </div>

  <div class="secao-titulo">Índices (Banco Central)</div>
  <div class="card" id="cfgIdx">
    <div class="kv"><span>CDI diário — último</span><span>${ultCdi ? `${fmtData(ultCdi)} (${fmtNum(s.indices.cdi[ultCdi], 6)}% a.d.)` : 'não carregado'}</span></div>
    <div class="kv"><span>IPCA — último mês</span><span>${ultIpca ? `${fmtMes(ultIpca)} (${fmtNum(s.indices.ipca[ultIpca], 2)}%)` : 'não carregado'}</span></div>
    <div class="kv"><span>Atualizado em</span><span>${fmtDataHora(s.indices.atualizadoEm)}</span></div>
    <div class="duas" style="margin-top:10px">${campoPct('cdiReservaAnual', 'CDI de reserva (% a.a.)', c.cdiReservaAnual)}${campoPct('ipcaReservaMensal', 'IPCA de reserva (% a.m.)', c.ipcaReservaMensal)}</div>
    <div class="ajuda" style="margin:-4px 0 10px">Usados apenas se a API do Banco Central não responder.</div>
    <div class="botoes"><button class="btn sec" data-c="salvarIdx">Salvar</button><button class="btn" data-c="idx">Atualizar índices</button></div>
  </div>

  <div class="secao-titulo">Base de dividendos</div>
  <div class="card"><div class="kv"><span>Registros</span><span>${s.baseDividendos.length}</span></div>
    <button class="btn sec" data-c="reimportarBase">Reimportar da planilha</button></div>

  <div class="secao-titulo">Dados</div>
  <div class="card"><button class="btn perigo" data-c="apagarLocal">Apagar dados deste aparelho</button>
    <div class="pequeno muted" style="margin-top:8px">Remove os dados só deste iPhone (a cópia do Google Drive é mantida e pode ser baixada de novo ao conectar).</div></div>`;

  const montar = (raiz) => {
    let classes = deepClone(c.classes);
    let padrao = { ...c.classePadrao };
    const renderClasses = () => {
      raiz.querySelector('#listaClasses').innerHTML = classes.map((cl, i) => `
        <div class="card" style="background:var(--bg2)" data-ci="${i}">
          <div class="duas"><div class="campo"><label>Classe</label><input data-k="nome" value="${esc(cl.nome)}"></div><div class="campo"><label>Meta (%)</label><input data-k="meta" inputmode="decimal" value="${pct(cl.meta)}"></div></div>
          ${cl.subclasses.map((sb, j) => `<div class="duas" data-sj="${j}" style="grid-template-columns:1fr 90px 38px;align-items:end"><div class="campo"><label>${j === 0 ? 'Subclasses' : '&nbsp;'}</label><input data-k="snome" value="${esc(sb.nome)}"></div><div class="campo"><label>${j === 0 ? 'Meta %' : '&nbsp;'}</label><input data-k="smeta" inputmode="decimal" value="${pct(sb.meta)}" placeholder="auto"></div><button class="icone-btn" style="margin-bottom:12px" data-c="delSub" title="Remover">✕</button></div>`).join('')}
          <div style="display:flex;gap:8px"><button class="btn sec peq" data-c="addSub">+ Subclasse</button><button class="btn perigo peq" data-c="delClasse">Remover classe</button></div>
        </div>`).join('');
      const soma = classes.reduce((x, cl) => x + (Number(cl.meta) || 0), 0);
      raiz.querySelector('#cfgClasses .erro').textContent = Math.abs(soma - 1) > 0.001 ? `As metas das classes somam ${fmtPct(soma, 1)} (o ideal é 100%).` : '';
      raiz.querySelector('#padroes').innerHTML = [...Object.entries(TIPOS_ATIVO), ['rf', 'Renda fixa']].map(([k, v]) => `<div class="campo"><label>${v}</label><select data-pad="${k}">${classes.map((cl) => `<option value="${cl.id}" ${cl.id === padrao[k] ? 'selected' : ''}>${esc(cl.nome)}</option>`).join('')}</select></div>`).join('');
    };
    const lerClasses = () => {
      raiz.querySelectorAll('[data-ci]').forEach((el) => {
        const cl = classes[Number(el.dataset.ci)];
        cl.nome = el.querySelector('[data-k="nome"]').value.trim();
        const m = parseNum(el.querySelector('[data-k="meta"]').value);
        cl.meta = isNaN(m) ? 0 : m / 100;
        el.querySelectorAll('[data-sj]').forEach((sl) => {
          const sb = cl.subclasses[Number(sl.dataset.sj)];
          sb.nome = sl.querySelector('[data-k="snome"]').value.trim();
          const t = sl.querySelector('[data-k="smeta"]').value.trim();
          sb.meta = t === '' ? null : parseNum(t) / 100;
        });
      });
      raiz.querySelectorAll('[data-pad]').forEach((sel) => { padrao[sel.dataset.pad] = sel.value; });
    };
    renderClasses();
    raiz.querySelector('#cfgClasses').addEventListener('change', () => { lerClasses(); renderClasses(); });

    const v = (box, nome) => raiz.querySelector(`#${box} [name="${nome}"]`).value;
    const emUso = (classeId, subId) => {
      const st = store.get();
      return Object.values(st.ativos).some((a) => a.classeId === classeId && (subId == null || a.subclasseId === subId)) ||
        st.rendaFixa.some((r) => r.classeId === classeId && (subId == null || r.subclasseId === subId));
    };

    raiz.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-c]');
      if (!b) return;
      const cmd = b.dataset.c;
      const logCfg = (descricao, antes, depois) => ({ acao: 'alteração', entidade: 'Configuração', descricao, antes, depois });
      try {
        if (cmd === 'salvarClient') {
          const id = v('cfgDrive', 'googleClientId').trim();
          store.mutate((x) => { x.config.googleClientId = id; }, logCfg('Client ID do Google alterado', null, null));
          drive.preparar();
          toast('Client ID salvo');
        } else if (cmd === 'conectar') {
          const id = v('cfgDrive', 'googleClientId').trim() || store.get().config.googleClientId;
          if (id !== store.get().config.googleClientId) store.mutate((x) => { x.config.googleClientId = id; }, logCfg('Client ID do Google alterado'));
          await app.conectarDrive();
        } else if (cmd === 'conectarAlt') {
          const id = v('cfgDrive', 'googleClientId').trim() || store.get().config.googleClientId;
          if (!id) return toast('Informe o Client ID primeiro');
          if (id !== store.get().config.googleClientId) store.mutate((x) => { x.config.googleClientId = id; }, logCfg('Client ID do Google alterado'));
          drive.conectarRedirect(id);
        } else if (cmd === 'sync') {
          await app.sincronizar(true);
        } else if (cmd === 'desconectar') {
          drive.desconectar();
          app.render();
          toast('Desconectado do Google');
        } else if (cmd === 'salvarBrapi') {
          const tok = v('cfgBrapi', 'brapiToken').trim();
          const iv = Math.max(5, Math.round(parseNum(v('cfgBrapi', 'intervaloMin')) || 30));
          const lim = Math.max(1, Math.round(parseNum(v('cfgBrapi', 'brapiLimiteMensal')) || 1000));
          const fora = raiz.querySelector('#cfgBrapi [name="atualizarForaPregao"]').checked;
          const cc = store.get().config;
          const antes = { intervaloMin: cc.intervaloMin, brapiLimiteMensal: cc.brapiLimiteMensal, atualizarForaPregao: cc.atualizarForaPregao };
          store.mutate((x) => { x.config.brapiToken = tok; x.config.intervaloMin = iv; x.config.brapiLimiteMensal = lim; x.config.atualizarForaPregao = fora; }, logCfg('Configuração de cotações alterada', antes, { intervaloMin: iv, brapiLimiteMensal: lim, atualizarForaPregao: fora }));
          toast('Salvo');
        } else if (cmd === 'atualizar') {
          await app.atualizar(true);
        } else if (cmd === 'salvarAliq' || cmd === 'padraoAliq') {
          const antes = deepClone(store.get().config.aliquotas);
          let novo;
          if (cmd === 'padraoAliq') {
            if (!(await confirmar('Restaurar alíquotas padrão?', 'As alíquotas voltam aos valores iniciais do app.'))) return;
            novo = configPadrao().aliquotas;
          } else {
            const p = (n) => parseNum(v('cfgAliq', n)) / 100;
            const n = (k) => parseNum(v('cfgAliq', k));
            novo = {
              ...antes, acoes: p('acoes'), etf: p('etf'), fii: p('fii'), isencaoAcoes: n('isencaoAcoes'), irrfVenda: p('irrfVenda'), darfMinimo: n('darfMinimo'),
              jcp: p('jcp'), rendimentosFii: p('rendimentosFii'), rendTrib: p('rendTrib'), bonificacao: p('bonificacao'), dividendos: p('dividendos'), dividendosLimite: n('dividendosLimite'),
              rfTabela: antes.rfTabela.map((f, i) => ({ ...f, aliq: p(`rf${i}`) })),
            };
            const invalido = Object.entries(novo).some(([k, x]) => k !== 'rfTabela' && (isNaN(x) || x < 0)) || novo.rfTabela.some((f) => isNaN(f.aliq) || f.aliq < 0 || f.aliq > 1);
            if (invalido) return toast('Há valores inválidos');
          }
          store.mutate((x) => { x.config.aliquotas = novo; }, logCfg('Alíquotas alteradas', antes, novo));
          toast('Alíquotas salvas');
          app.render();
        } else if (cmd === 'addClasse') {
          lerClasses();
          classes.push({ id: uid(), nome: 'Nova classe', meta: 0, subclasses: [] });
          renderClasses();
        } else if (cmd === 'delClasse') {
          lerClasses();
          const i = Number(b.closest('[data-ci]').dataset.ci);
          if (emUso(classes[i].id, null)) return toast('Há ativos nesta classe. Mude-os de classe antes.');
          if (Object.values(padrao).includes(classes[i].id)) return toast('Classe usada como padrão de um tipo.');
          classes.splice(i, 1);
          renderClasses();
        } else if (cmd === 'addSub') {
          lerClasses();
          classes[Number(b.closest('[data-ci]').dataset.ci)].subclasses.push({ id: uid(), nome: 'Nova subclasse', meta: null });
          renderClasses();
        } else if (cmd === 'delSub') {
          lerClasses();
          const cl = classes[Number(b.closest('[data-ci]').dataset.ci)];
          const j = Number(b.closest('[data-sj]').dataset.sj);
          if (emUso(cl.id, cl.subclasses[j].id)) return toast('Há ativos nesta subclasse. Mude-os antes.');
          cl.subclasses.splice(j, 1);
          renderClasses();
        } else if (cmd === 'salvarClasses') {
          lerClasses();
          if (classes.some((cl) => !cl.nome || cl.subclasses.some((sb) => !sb.nome))) return toast('Há nomes em branco');
          if (classes.some((cl) => cl.subclasses.some((sb) => sb.meta != null && (isNaN(sb.meta) || sb.meta < 0)))) return toast('Meta de subclasse inválida');
          const antes = { classes: store.get().config.classes, classePadrao: store.get().config.classePadrao };
          store.mutate((x) => { x.config.classes = deepClone(classes); x.config.classePadrao = { ...padrao }; }, logCfg('Classes/subclasses/metas alteradas', antes, { classes, classePadrao: padrao }));
          toast('Classes salvas');
        } else if (cmd === 'salvarIdx') {
          const a = parseNum(v('cfgIdx', 'cdiReservaAnual')) / 100, m = parseNum(v('cfgIdx', 'ipcaReservaMensal')) / 100;
          if (isNaN(a) || isNaN(m)) return toast('Valores inválidos');
          store.mutate((x) => { x.config.cdiReservaAnual = a; x.config.ipcaReservaMensal = m; }, logCfg('Índices de reserva alterados', null, { cdiReservaAnual: a, ipcaReservaMensal: m }));
          toast('Salvo');
        } else if (cmd === 'idx') {
          await app.atualizarIndices(true);
        } else if (cmd === 'reimportarBase') {
          if (!(await confirmar('Reimportar base?', 'A base de dividendos volta a ser a da planilha original.'))) return;
          await app.importarBase(true);
        } else if (cmd === 'apagarLocal') {
          if (!(await confirmar('Apagar dados deste aparelho?', 'Os dados locais serão removidos. A cópia no Google Drive não é afetada.', 'Apagar', true))) return;
          store.resetar();
          drive.limparSync();
          await app.importarBase(false);
          toast('Dados locais apagados');
        }
      } catch (err) {
        console.error(err);
        toast(err.message || 'Erro');
      }
    });
  };
  return { html, montar };
}
