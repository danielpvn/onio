// Liga e desliga, a pedido da pessoa, a ferramenta que deixa o chat do app do Claude usar a ilha.
const fs = require('fs');
const path = require('path');
const os = require('os');

const NOME = 'claude_desktop_config.json';
const subpastas = (pasta, filtro) => { try { return fs.readdirSync(pasta).filter((n) => filtro.test(n)).map((n) => path.join(pasta, n)); } catch { return []; } };

// O app guarda a configuração em lugares diferentes conforme a forma como foi instalado.
function pastas() {
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const roaming = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return [
    ...subpastas(path.join(local, 'Claude-Data'), /^claude_/i),
    ...subpastas(path.join(local, 'Packages'), /^Claude_/).map((p) => path.join(p, 'LocalCache', 'Roaming', 'Claude')),
    path.join(roaming, 'Claude'),
  ].filter((p) => fs.existsSync(p));
}
function arquivos() {
  if (process.env.LUME_CHAT_CONFIG) return [process.env.LUME_CHAT_CONFIG];
  const todas = pastas(), comArquivo = todas.map((p) => path.join(p, NOME)).filter((f) => fs.existsSync(f));
  return comArquivo.length ? comArquivo : todas.slice(0, 1).map((p) => path.join(p, NOME));
}

// Arquivo inexistente vale como vazio; arquivo quebrado gera erro, para nunca ser sobrescrito.
function ler(f) {
  let texto;
  try { texto = fs.readFileSync(f, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
  return JSON.parse(texto.replace(/^\uFEFF/, '').trim() || '{}');
}
function gravar(f, dados) {
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(dados, null, 2));
  fs.renameSync(`${f}.tmp`, f);
}

const ligado = () => arquivos().some((f) => { try { return !!ler(f).mcpServers?.onio; } catch { return false; } });

function ligar(comando) {
  const lista = arquivos();
  if (!lista.length) throw new Error('Não achei o app do Claude neste computador. Instale e abra o app uma vez e tente de novo.');
  const lidos = lista.map((f) => [f, ler(f)]);   // lê todos antes: se um estiver quebrado, nada muda
  for (const [f, dados] of lidos) {
    const copia = `${f}.backup-antes-do-onio`;
    if (fs.existsSync(f) && !fs.existsSync(copia)) fs.copyFileSync(f, copia);
    (dados.mcpServers ||= {}).onio = { command: comando, args: [path.join(__dirname, 'mcp.js')], env: { ELECTRON_RUN_AS_NODE: '1' } };
    gravar(f, dados);
  }
}

function desligar() {
  for (const [f, dados] of arquivos().filter((a) => fs.existsSync(a)).map((f) => [f, ler(f)])) {
    if (!dados.mcpServers?.onio) continue;
    delete dados.mcpServers.onio;
    if (!Object.keys(dados.mcpServers).length) delete dados.mcpServers;
    gravar(f, dados);
  }
}

module.exports = { arquivos, ligado, ligar, desligar };
