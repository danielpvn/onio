// Liga e desliga, a pedido da pessoa, o hook que deixa responder as perguntas do Claude Code pela ilha.
const fs = require('fs');
const path = require('path');
const os = require('os');

const PASTA = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const ARQUIVO = process.env.LUME_SETTINGS || path.join(PASTA, 'settings.json');
const SCRIPT = path.join(path.dirname(ARQUIVO), 'onio', 'hook.ps1');
const nosso = (h) => /[\\/](lume[\\/]hook\.js|onio[\\/]hook\.ps1)/i.test(h?.command || '');

// Arquivo inexistente vale como vazio; arquivo quebrado gera erro, para nunca ser sobrescrito.
function ler() {
  let texto;
  try { texto = fs.readFileSync(ARQUIVO, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
  return JSON.parse(texto.replace(/^﻿/, ''));
}
function gravar(dados) {
  fs.mkdirSync(path.dirname(ARQUIVO), { recursive: true });
  fs.writeFileSync(`${ARQUIVO}.tmp`, JSON.stringify(dados, null, 2) + '\n');
  fs.renameSync(`${ARQUIVO}.tmp`, ARQUIVO);
}
const ativa = () => { try { return !!ler().hooks?.PreToolUse?.some((g) => g.hooks?.some(nosso)); } catch { return false; } };

function ativar() {
  const dados = ler();
  const tem = (evento) => dados.hooks?.[evento]?.some((g) => g.hooks?.some(nosso));
  if (tem('PreToolUse') && tem('Stop')) return;
  const copia = path.join(path.dirname(ARQUIVO), 'settings.backup-antes-do-onio.json');
  if (fs.existsSync(ARQUIVO) && !fs.existsSync(copia)) fs.copyFileSync(ARQUIVO, copia);
  fs.mkdirSync(path.dirname(SCRIPT), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'hook.ps1'), SCRIPT);
  dados.hooks ||= {};
  const comando = `powershell -NoProfile -ExecutionPolicy Bypass -File "${SCRIPT.replace(/\\/g, '/')}"`;
  if (!tem('PreToolUse')) (dados.hooks.PreToolUse ||= []).push({ matcher: 'AskUserQuestion', hooks: [{ type: 'command', timeout: 90, command: comando }] });
  if (!tem('Stop')) (dados.hooks.Stop ||= []).push({ hooks: [{ type: 'command', timeout: 210, command: comando }] });
  gravar(dados);
}

function desativar() {
  const dados = ler();
  if (!dados.hooks) return;
  for (const evento of ['PreToolUse', 'Stop']) {
    if (!dados.hooks[evento]) continue;
    dados.hooks[evento] = dados.hooks[evento].map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !nosso(h)) })).filter((g) => g.hooks.length);
    if (!dados.hooks[evento].length) delete dados.hooks[evento];
  }
  if (!Object.keys(dados.hooks).length) delete dados.hooks;
  gravar(dados);
}

// Depois de uma atualização, leva o script novo para quem já tinha ativado (não mexe nas configurações).
function atualizarScript() {
  try {
    const novo = path.join(__dirname, 'hook.ps1');
    if (fs.existsSync(SCRIPT) && !fs.readFileSync(SCRIPT).equals(fs.readFileSync(novo))) fs.copyFileSync(novo, SCRIPT);
  } catch (e) { console.error('[hook]', e.message); }
}

module.exports = { atualizarScript, ativa, ativar, desativar, ARQUIVO };
