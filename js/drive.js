// Login Google (OAuth, só no navegador) e sincronização com pasta oculta do Google Drive (appDataFolder)
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const NOME_ARQUIVO = 'carteira.json';
const KEY_TOKEN = 'carteira.gtoken';
const KEY_SYNC = 'carteira.sync';
const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

let token = lerJSON(KEY_TOKEN);
let gisPromise = null;

function lerJSON(k) {
  try { return JSON.parse(localStorage.getItem(k)); } catch { return null; }
}
const salvarJSON = (k, v) => localStorage.setItem(k, JSON.stringify(v));

export const syncMeta = () => lerJSON(KEY_SYNC) || {};
const setSyncMeta = (m) => salvarJSON(KEY_SYNC, { ...syncMeta(), ...m });
export const limparSync = () => localStorage.removeItem(KEY_SYNC);

export const tokenValido = () => !!(token && token.access_token && Date.now() < token.expira - 60000);
export const expiraEm = () => token?.expira || null;

function guardarToken(access_token, expires_in) {
  token = { access_token, expira: Date.now() + Number(expires_in || 3600) * 1000 };
  salvarJSON(KEY_TOKEN, token);
}

export function desconectar() {
  if (token?.access_token && window.google?.accounts?.oauth2) {
    try { google.accounts.oauth2.revoke(token.access_token, () => {}); } catch {}
  }
  token = null;
  localStorage.removeItem(KEY_TOKEN);
}

const redirectUri = () => location.origin + location.pathname;

/** Captura o token quando o login volta pelo modo "redirecionamento" */
export function capturarRetornoRedirect() {
  if (!location.hash.includes('access_token=')) return false;
  const p = new URLSearchParams(location.hash.slice(1));
  const esperado = sessionStorage.getItem('carteira.oauthState');
  if (p.get('state') && esperado && p.get('state') !== esperado) return false;
  guardarToken(p.get('access_token'), p.get('expires_in'));
  history.replaceState(null, '', location.pathname + location.search);
  return true;
}

function carregarGIS() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((ok, erro) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => ok();
    s.onerror = () => { gisPromise = null; erro(new Error('Não foi possível carregar o login do Google (sem internet?)')); };
    document.head.appendChild(s);
  });
  return gisPromise;
}

/** Pré-carrega o script para que o clique em "Conectar" abra o popup sem atraso (exigência do iOS) */
export const preparar = () => carregarGIS().catch(() => {});

/** Login via popup (Google Identity Services). Deve ser chamado a partir de um toque do usuário. */
export function conectarPopup(clientId) {
  return new Promise((ok, erro) => {
    if (!clientId) return erro(new Error('Informe o Client ID do Google em Configurações'));
    if (!window.google?.accounts?.oauth2) return erro(new Error('Login do Google ainda carregando, tente novamente em instantes'));
    const client = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (resp) => {
        if (resp.error) return erro(new Error(resp.error_description || resp.error));
        guardarToken(resp.access_token, resp.expires_in);
        ok();
      },
      error_callback: (e) => erro(new Error(e?.message || e?.type || 'Login cancelado')),
    });
    client.requestAccessToken({ prompt: syncMeta().jaAutorizou ? '' : 'consent' });
  });
}

/** Login alternativo por redirecionamento de página inteira */
export function conectarRedirect(clientId) {
  const state = Math.random().toString(36).slice(2);
  sessionStorage.setItem('carteira.oauthState', state);
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('redirect_uri', redirectUri());
  u.searchParams.set('response_type', 'token');
  u.searchParams.set('scope', SCOPE);
  u.searchParams.set('include_granted_scopes', 'true');
  u.searchParams.set('state', state);
  location.href = u.toString();
}

export const marcarAutorizado = () => setSyncMeta({ jaAutorizou: true });

async function api(url, opts = {}) {
  if (!tokenValido()) throw Object.assign(new Error('Conexão com o Google expirou'), { codigo: 'auth' });
  const r = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${token.access_token}` } });
  if (r.status === 401 || r.status === 403) {
    if (r.status === 401) { token = null; localStorage.removeItem(KEY_TOKEN); }
    throw Object.assign(new Error(r.status === 401 ? 'Conexão com o Google expirou' : 'Sem permissão no Google Drive'), { codigo: 'auth' });
  }
  if (!r.ok) throw new Error(`Google Drive respondeu ${r.status}`);
  return r;
}

async function acharArquivo() {
  const q = encodeURIComponent(`name='${NOME_ARQUIVO}'`);
  const r = await api(`${API}?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)&orderBy=modifiedTime desc`);
  const j = await r.json();
  return j.files?.[0] || null;
}

async function baixar(id) {
  const r = await api(`${API}/${id}?alt=media`);
  return r.json();
}

async function enviar(estado, id) {
  const corpo = JSON.stringify(estado);
  if (id) {
    const r = await api(`${UPLOAD}/${id}?uploadType=media&fields=id,modifiedTime`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: corpo,
    });
    return r.json();
  }
  const limite = 'carteira' + Math.random().toString(36).slice(2);
  const meta = { name: NOME_ARQUIVO, parents: ['appDataFolder'], mimeType: 'application/json' };
  const body = `--${limite}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${limite}\r\nContent-Type: application/json\r\n\r\n${corpo}\r\n--${limite}--`;
  const r = await api(`${UPLOAD}?uploadType=multipart&fields=id,modifiedTime`, {
    method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${limite}` }, body,
  });
  return r.json();
}

const temDados = (s) => s.operacoes.length || s.proventos.length || s.rendaFixa.length || Object.keys(s.ativos).length;

/**
 * Sincroniza o estado local com o Drive.
 * Retorna { status: 'ok'|'baixado'|'enviado'|'conflito'|'desconectado', remoto? }
 */
export async function sincronizar(store, { resolver = null } = {}) {
  if (!tokenValido()) return { status: 'desconectado' };
  const local = store.get();
  const meta = syncMeta();
  const arq = await acharArquivo();

  if (!arq) {
    const r = await enviar(local, null);
    setSyncMeta({ fileId: r.id, remotoModified: r.modifiedTime, revSincronizada: local.rev, logSincronizado: local.log.length });
    return { status: 'enviado' };
  }

  const remotoMudou = arq.modifiedTime !== meta.remotoModified;
  const localMudou = local.rev !== meta.revSincronizada;

  if (resolver === 'local') {
    const r = await enviar(local, arq.id);
    setSyncMeta({ fileId: r.id, remotoModified: r.modifiedTime, revSincronizada: local.rev, logSincronizado: local.log.length });
    return { status: 'enviado' };
  }
  if (resolver === 'remoto' || (remotoMudou && (!localMudou || (meta.revSincronizada == null && !temDados(local))))) {
    const remoto = await baixar(arq.id);
    store.replace(remoto);
    setSyncMeta({ fileId: arq.id, remotoModified: arq.modifiedTime, revSincronizada: store.get().rev, logSincronizado: store.get().log.length });
    return { status: 'baixado' };
  }
  if (remotoMudou && localMudou) {
    const remoto = await baixar(arq.id);
    const base = meta.logSincronizado;
    const localSoAuto = base != null && local.log.length === base;
    const remotoSoAuto = base != null && (remoto.log?.length || 0) === base;
    if (localSoAuto) { // aqui só mudaram cotações/registros automáticos: fica a versão do Drive
      store.replace(remoto);
      setSyncMeta({ fileId: arq.id, remotoModified: arq.modifiedTime, revSincronizada: store.get().rev, logSincronizado: store.get().log.length });
      return { status: 'baixado' };
    }
    if (remotoSoAuto) { // no Drive só mudaram dados automáticos: envia a versão deste aparelho
      const r = await enviar(local, arq.id);
      setSyncMeta({ fileId: r.id, remotoModified: r.modifiedTime, revSincronizada: local.rev, logSincronizado: local.log.length });
      return { status: 'enviado' };
    }
    return { status: 'conflito', remoto };
  }
  if (localMudou) {
    const r = await enviar(local, arq.id);
    setSyncMeta({ fileId: r.id, remotoModified: r.modifiedTime, revSincronizada: local.rev, logSincronizado: local.log.length });
    return { status: 'enviado' };
  }
  return { status: 'ok' };
}
