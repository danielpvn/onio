// Recebe as perguntas do hook e espera o clique na ilha. Uma pergunta por vez.
const net = require('net');
const fs = require('fs');
const path = require('path');
const PIPE = process.env.LUME_PIPE || '\\\\.\\pipe\\lume-pergunta';
const ESPERA = 60000;
const ESPERA_ESCREVENDO = 180000;   // começou a digitar: dá mais tempo
const tamanho = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };

module.exports = function criarPerguntas({ aoMudar, aoAvisar }) {
  let atual = null;

  function encerrar(resposta) {
    if (!atual) return;
    const { conexao, relogio, id } = atual;
    atual = null;
    clearTimeout(relogio);
    if (!conexao.destroyed) conexao.end(JSON.stringify(resposta));
    aoMudar(null, resposta.answers ? id || null : null);   // id só quando foi respondida aqui
  }
  const vista = () => (atual.tipo === 'texto' ? { tipo: 'texto', n: atual.vez, de: 1, texto: atual.texto, opcoes: [] } : { n: atual.i + 1, de: atual.perguntas.length, texto: atual.perguntas[atual.i].question,
    opcoes: atual.perguntas[atual.i].options.map((o) => o.label) });
  let vez = 0;

  const servidor = net.createServer((conexao) => {
    let texto = '';
    conexao.setEncoding('utf8');
    conexao.on('error', () => {});
    conexao.on('close', () => { if (atual?.conexao === conexao) encerrar({ passar: true }); });
    conexao.on('data', (d) => {
      texto += d;
      if (!texto.includes('\n')) return;
      let pedido;
      try { pedido = JSON.parse(texto); } catch { return conexao.end(); }
      texto = '';
      if (pedido.tipo === 'aviso') {
        aoAvisar?.({ titulo: String(pedido.titulo || 'Chat do Claude').slice(0, 80), texto: String(pedido.texto || '').slice(0, 300) });
        return conexao.end(JSON.stringify({ ok: true }));
      }
      if (atual || !api.ativo()) return conexao.end(JSON.stringify({ passar: true }));
      if (pedido.tipo === 'texto') {
        atual = { conexao, tipo: 'texto', texto: String(pedido.texto), vez: ++vez, registro: pedido.registro, inicio: tamanho(pedido.registro), relogio: setTimeout(() => encerrar({ passar: true }), ESPERA) };
        return aoMudar(vista());
      }
      atual = { conexao, id: pedido.id, registro: pedido.registro, perguntas: pedido.perguntas, i: 0, respostas: {}, relogio: setTimeout(() => encerrar({ passar: true }), ESPERA) };
      aoMudar(vista());
    });
  });
  servidor.on('error', (e) => console.error('[pergunta]', e.message));
  servidor.listen(PIPE);

  const api = {
    ativo: () => true,
    atual: () => (atual ? vista() : null),
    sessao: () => (atual?.registro ? path.basename(atual.registro, '.jsonl') : null),   // de qual conversa veio
    escolher(n, indice) {   // n evita que um clique atrasado responda a pergunta seguinte
      if (!atual || atual.tipo === 'texto' || n !== atual.i + 1) return;
      const q = atual.perguntas[atual.i], o = q.options[indice];
      if (!o) return;
      atual.respostas[q.question] = o.label;
      if (++atual.i < atual.perguntas.length) return aoMudar(vista());
      encerrar({ answers: atual.respostas });
    },
    passar: () => encerrar({ passar: true }),
    // Pergunta escrita: a resposta é o que a pessoa clicou ou digitou.
    escrever(n, texto) {
      const t = String(texto || '').trim().slice(0, 2000);
      if (atual?.tipo === 'texto' && n === atual.vez && t) encerrar({ texto: t });
    },
    digitando() {
      if (atual?.tipo !== 'texto') return;
      clearTimeout(atual.relogio);
      atual.relogio = setTimeout(() => encerrar({ passar: true }), ESPERA_ESCREVENDO);
    },
    // Se a pergunta já foi respondida ou fechada no próprio Claude, tira o cartão da ilha.
    conferir() {
      // escreveu no próprio Claude enquanto a ilha esperava: libera na hora
      if (atual?.tipo === 'texto') {
        try {
          const n = tamanho(atual.registro) - atual.inicio;
          if (n <= 0) return;
          const buf = Buffer.alloc(Math.min(n, 262144)), fd = fs.openSync(atual.registro, 'r');
          try { fs.readSync(fd, buf, 0, buf.length, atual.inicio); } finally { fs.closeSync(fd); }
          if (buf.includes('"operation":"enqueue"')) encerrar({ passar: true });
        } catch { /* confere na próxima */ }
        return;
      }
      if (!atual?.id || !atual.registro) return;
      try {
        const { size } = fs.statSync(atual.registro), n = Math.min(size, 262144), buf = Buffer.alloc(n);
        const fd = fs.openSync(atual.registro, 'r');
        try { fs.readSync(fd, buf, 0, n, size - n); } finally { fs.closeSync(fd); }
        if (buf.includes(`"tool_use_id":"${atual.id}"`)) encerrar({ passar: true });
      } catch { /* arquivo em uso: confere na próxima */ }
    },
  };
  return api;
};
