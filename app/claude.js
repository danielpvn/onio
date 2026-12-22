// Acompanha as sessões do Claude Code lendo os registros em ~/.claude/projects. Só leitura; nada sai do PC.
const fs = require('fs');
const path = require('path');
const os = require('os');

const RAIZ = process.env.LUME_CLAUDE_DIR || path.join(os.homedir(), '.claude', 'projects');
const JANELA = 2 * 3600e3;      // mostra sessões com atividade nas últimas 2 horas
const FINAL = 512 * 1024;       // lê só o fim de cada arquivo
const FINAL_GRANDE = 4 * 1024 * 1024;   // se o fim só tem anotações internas, olha mais para trás
const SEM_NOVIDADE = 20 * 60;   // "trabalhando" sem nenhuma mensagem nova há tanto tempo vira "parado"
const cache = new Map();

function lerFinal(arquivo, tamanho, limite = FINAL) {
  const n = Math.min(tamanho, limite), buf = Buffer.alloc(n), fd = fs.openSync(arquivo, 'r');
  try { fs.readSync(fd, buf, 0, n, tamanho - n); } finally { fs.closeSync(fd); }
  const linhas = buf.toString('utf8').split('\n');
  if (n < tamanho) linhas.shift();   // primeira linha veio cortada
  return linhas;
}

const curto = (t, n = 80) => { t = String(t || '').replace(/[*`#>]/g, '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

function descrever(nome, e = {}) {
  if (nome === 'Bash' || nome === 'PowerShell') return e.description || 'Rodando um comando';
  const arq = e.file_path ? path.basename(e.file_path) : '';
  if (nome === 'Read') return `Lendo ${arq}`;
  if (nome === 'Edit' || nome === 'Write') return `Editando ${arq}`;
  if (nome === 'Grep' || nome === 'Glob') return 'Procurando nos arquivos';
  if (nome === 'WebSearch') return 'Pesquisando na web';
  if (nome === 'Agent') return e.description || 'Usando um ajudante';
  if (/browser|chrome/i.test(nome)) return 'Usando o navegador';
  return `Usando ${nome.split('__').pop()}`;
}

function analisar(linhas) {
  const s = { titulo: '', pasta: '', estado: 'trabalhando', fazendo: 'Pensando', pergunta: '', opcoes: [], passo: null };
  const abertas = new Map();
  let plano = [], ultimoTexto = '';
  for (const linha of linhas) {
    let o; try { o = JSON.parse(linha); } catch { continue; }
    if (o.type === 'custom-title') s.titulo = o.customTitle;
    if (o.cwd) s.pasta = path.basename(o.cwd);
    // O horário vem da última mensagem, não do arquivo: o app anota coisas no arquivo mesmo sem ninguém trabalhando.
    if ((o.type === 'user' || o.type === 'assistant') && o.timestamp) s.ultimaMsg = Date.parse(o.timestamp) || s.ultimaMsg;
    if (o.isSidechain || !o.message || (o.type !== 'user' && o.type !== 'assistant')) continue;
    const blocos = typeof o.message.content === 'string' ? [{ type: 'text', text: o.message.content }] : o.message.content || [];
    for (const b of blocos) {
      if (b.type === 'tool_result') { abertas.delete(b.tool_use_id); s.fazendo = 'Pensando'; }
      else if (o.type === 'user' && b.type === 'text') {
        abertas.clear();
        const parou = b.text.startsWith('[Request interrupted');
        s.estado = parou ? 'parado' : 'trabalhando'; s.fazendo = parou ? 'Interrompido' : 'Pensando';
      } else if (b.type === 'tool_use') {
        s.estado = 'trabalhando';
        abertas.set(b.id, b);
        const e = b.input || {};
        if (/update_plan$|^TodoWrite$/.test(b.name)) {
          if (e.items || e.todos) plano = (e.items || e.todos).map((i) => ({ texto: i.content, estado: i.status }));
          if (e.advance) {
            const i = plano.findIndex((p) => p.estado === 'in_progress');
            if (i >= 0) { plano[i].estado = 'completed'; if (plano[i + 1]) plano[i + 1].estado = 'in_progress'; }
          }
          (e.done || []).forEach((n) => plano[n - 1] && (plano[n - 1].estado = 'completed'));
          if (e.start && plano[e.start - 1]) plano[e.start - 1].estado = 'in_progress';
        } else s.fazendo = descrever(b.name, e);
      } else if (b.type === 'text' && o.type === 'assistant') ultimoTexto = b.text;
    }
    if (o.type === 'assistant' && o.message.stop_reason === 'end_turn') {
      const fim = ultimoTexto.trim().split('\n').filter(Boolean).pop() || '';
      const perguntou = /\?["')*_ ]*$/.test(fim);
      s.estado = perguntou ? 'pergunta' : 'pronto';
      s.pergunta = perguntou ? curto(fim, 110) : '';
      s.fazendo = perguntou ? '' : 'Terminou';
      if (!perguntou) plano = [];
    }
  }
  for (const b of abertas.values()) if (b.name === 'AskUserQuestion' || b.name === 'ExitPlanMode') {
    s.estado = 'pergunta';
    s.perguntaId = b.id;
    s.pergunta = curto(b.input?.questions?.[0]?.question || 'Quer que você aprove um plano', 200);
    s.opcoes = (b.input?.questions?.[0]?.options || []).slice(0, 4).map((o) => curto(o.label, 40));
  }
  const i = plano.findIndex((p) => p.estado === 'in_progress');
  if (i >= 0) s.passo = { n: i + 1, de: plano.length, texto: curto(plano[i].texto, 50) };
  s.fazendo = curto(s.fazendo, 60);
  return s;
}

function sessoes() {
  const achadas = [];
  let pastas = [];
  try { pastas = fs.readdirSync(RAIZ, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { return []; }
  for (const d of pastas) {
    const dir = path.join(RAIZ, d.name);
    let nomes = [];
    try { nomes = fs.readdirSync(dir); } catch { continue; }
    for (const nome of nomes) {
      if (!nome.endsWith('.jsonl')) continue;
      try {
        const arquivo = path.join(dir, nome), st = fs.statSync(arquivo);
        if (Date.now() - st.mtimeMs > JANELA) continue;
        let c = cache.get(arquivo);
        if (!c || c.mtime !== st.mtimeMs) {
          let dados = analisar(lerFinal(arquivo, st.size));
          if (!dados.ultimaMsg && st.size > FINAL) dados = analisar(lerFinal(arquivo, st.size, FINAL_GRANDE));
          cache.set(arquivo, (c = { mtime: st.mtimeMs, dados }));
        }
        if (!c.dados.ultimaMsg || Date.now() - c.dados.ultimaMsg > JANELA) continue;
        const s = { ...c.dados, id: nome, parado_ha: Math.max(0, Math.round((Date.now() - c.dados.ultimaMsg) / 1000)) };
        if (s.estado === 'trabalhando' && s.parado_ha > SEM_NOVIDADE) { s.estado = 'parado'; s.fazendo = `Sem novidade há ${Math.round(s.parado_ha / 60)} min`; }
        s.titulo = curto(s.titulo || s.pasta || 'Sessão', 40);
        achadas.push(s);
      } catch { /* arquivo em uso: tenta na próxima volta */ }
    }
  }
  return achadas.sort((a, b) => a.parado_ha - b.parado_ha).slice(0, 3);
}

module.exports = { sessoes, analisar };
