// Abre no app do Claude a conversa de uma sessão da ilha. Só lê os registros do app e usa um link do próprio Claude.
const fs = require('fs');
const path = require('path');
const { app, shell } = require('electron');

const listar = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };

function pastas() {
  if (process.env.LUME_SESSOES_APP) return [process.env.LUME_SESSOES_APP];   // teste
  const local = process.env.LOCALAPPDATA || '', achadas = [path.join(process.env.APPDATA || '', 'Claude')];
  const perfis = (raiz) => listar(raiz).filter((d) => /^claude_/i.test(d.name)).map((d) => path.join(raiz, d.name));
  achadas.push(...perfis(path.join(local, 'Claude-Data')));
  for (const pacote of perfis(path.join(local, 'Packages'))) {
    achadas.push(path.join(pacote, 'LocalCache', 'Roaming', 'Claude'), ...perfis(path.join(pacote, 'LocalCache', 'Local', 'Claude-Data')));
  }
  return achadas.map((p) => path.join(p, 'claude-code-sessions'));
}

// O app guarda um arquivo local_*.json por conversa, que diz qual registro do Claude Code é dela.
function conversa(sessao) {
  let achada = null, antiga = null, arquivo = null;
  const anda = (dir, nivel) => {
    for (const e of listar(dir)) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (nivel < 4) anda(p, nivel + 1); continue; }
      if (!/^local_.*\.json$/.test(e.name)) continue;
      try {
        const texto = fs.readFileSync(p, 'utf8');
        if (!texto.includes(sessao)) continue;
        const o = JSON.parse(texto);
        if (!/^local_[A-Za-z0-9-]{1,64}$/.test(o.sessionId)) continue;
        if (o.cliSessionId === sessao) { achada = o.sessionId; arquivo = p; }
        else if ((o.cliSessionIdsLeftSinceAnswer || []).includes(sessao)) antiga = o.sessionId;
      } catch { /* arquivo em uso */ }
    }
  };
  for (const p of pastas()) { anda(p, 0); if (achada) break; }
  if (arquivo) arquivos.set(sessao, { arquivo });
  return achada || antiga;
}

// Quando a pessoa abriu essa conversa no app pela última vez (0 se não der para saber).
const arquivos = new Map(), procurada = new Map();
function abertaNoApp(sessao) {
  let a = arquivos.get(sessao);
  if (!a) {
    if (Date.now() - (procurada.get(sessao) || 0) < 300000) return 0;   // conversa do terminal: não procura toda hora
    procurada.set(sessao, Date.now());
    conversa(sessao);
    if (!(a = arquivos.get(sessao))) return 0;
  }
  try {
    const { mtimeMs } = fs.statSync(a.arquivo);
    if (a.mtime !== mtimeMs) { a.foco = Number(JSON.parse(fs.readFileSync(a.arquivo, 'utf8')).lastFocusedAt) || 0; a.mtime = mtimeMs; }
  } catch { /* arquivo em uso: fica com o último valor */ }
  return a.foco || 0;
}

// Devolve o que fez, para o registro: 'conversa', 'app' (não achou a conversa) ou 'sem app'.
async function abrir(sessao) {
  if (!app.getApplicationNameForProtocol('claude://')) return 'sem app';
  const id = /^[0-9a-f-]{36}$/i.test(sessao || '') ? conversa(sessao) : null;
  await shell.openExternal(id ? `claude://code/continue?session=${id}` : 'claude://code/main-window');
  return id ? 'conversa' : 'app';
}

module.exports = { abrir, conversa, abertaNoApp };
