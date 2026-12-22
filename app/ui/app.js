const $ = (id) => document.getElementById(id);

function relogio() {
  const d = new Date();
  $('hora').textContent = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
relogio(); setInterval(relogio, 1000);

lume.ouvir('visivel', (sim) => {
  $('ilha').classList.toggle('visivel', sim);
  // ao fechar, conta quais conversas estavam na tela; espera a animação para o cartão não sumir na sua frente
  if (!sim && !$('aba-claude').hidden) { const ids = [...document.querySelectorAll('.sessao')].map((c) => c.dataset.id); setTimeout(() => lume.mostradas(ids), 400); }
});

for (const id of ['bicho-topo', 'bicho-mini']) $(id).replaceWith(Object.assign($('molde-bicho').content.firstElementChild.cloneNode(true), { id }));

lume.ouvir('mouse', ({ x, y }) => {
  const b = $('bicho-topo'), r = b.getBoundingClientRect(), a = Math.atan2(y - r.y - r.height / 2, x - r.x - r.width / 2);
  b.querySelector('.olhar').style.transform = `translate(${Math.cos(a) * 1.4}px, ${Math.sin(a) * 1.4}px)`;
});

// A cara do bichinho segue o que está acontecendo.
let sessoesAgora = [], tocandoAgora = false, perguntaViva = false, miniLigada = true;
function humor() {
  const tem = (e) => sessoesAgora.find((s) => s.estado === e);
  const h = perguntaViva || tem('pergunta') ? 'perguntando' : tem('trabalhando') ? 'pensando'
    : sessoesAgora.some((s) => s.estado === 'pronto' && s.parado_ha < 20) ? 'feliz' : tocandoAgora ? 'dancando' : '';
  const b = $('bicho-topo'), classe = `bicho ${h}`;
  if (b.getAttribute('class') !== classe) b.setAttribute('class', classe);   // só troca quando muda, para não reiniciar a animação
  const ativas = sessoesAgora.filter((s) => s.estado === 'trabalhando');
  $('bicho-mini').setAttribute('class', 'bicho pensando');
  $('mini').classList.toggle('ligado', miniLigada && ativas.length > 0);
  if (!ativas.length) return;
  $('mini-nome').textContent = ativas[0].titulo;
  $('mini-mais').textContent = ativas.length > 1 ? `+${ativas.length - 1}` : '';
}
lume.ouvir('mini', (sim) => { miniLigada = sim; humor(); });

let faixa = '', pedidoEm = 0;
lume.ouvir('musica', (m) => {
  const nova = `${m.titulo}|${m.artista}`;
  if (nova !== faixa) {
    faixa = nova;
    const el = document.querySelector('.faixa');
    el.classList.remove('entra'); void el.offsetWidth; el.classList.add('entra');
  }
  $('titulo').textContent = m.titulo || 'Nada tocando';
  $('artista').textContent = m.titulo ? m.artista : 'Dê o play em qualquer lugar';
  $('progresso').style.transform = `scaleX(${Math.min(1, m.progresso)})`;
  if (Date.now() - pedidoEm > 700) icone(m.tocando);
  for (const [c, pode] of [['anterior', m.podeAnterior], ['proxima', m.podeProxima]]) {
    const b = document.querySelector(`[data-c="${c}"]`);
    b.disabled = !pode;
    b.title = pode ? '' : 'Este player não oferece essa opção agora';
  }
  tocandoAgora = m.tocando; humor();
  $('capa').style.backgroundImage = m.capa ? `url("${m.capa}")` : '';
});

// Um ícone por tipo de aparelho, no mesmo traço arredondado do app.
const ICONES = {
  fone: '<path d="M4 15v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="6" rx="1.8"/><rect x="17" y="14" width="4" height="6" rx="1.8"/>',
  mouse: '<rect x="6.5" y="3" width="11" height="18" rx="5.5"/><path d="M12 7v3.500"/>',
  teclado: '<rect x="2.500" y="6" width="19" height="12" rx="3"/><path d="M6.500 10h.01M10 10h.01M14 10h.01M17.500 10h.01M8 14h8"/>',
  outro: '<path d="M7 7.500l10 9-5 4.500V3l5 4.500-10 9"/>',
};

function cartao({ tipo, nome, nivel, info }) {
  const tem = nivel !== null && nivel !== undefined;
  const card = criar('div', 'card aparelho'), anel = criar('div', 'anel'), texto = criar('div', 'texto'), linha = criar('span', '');
  card.style.setProperty('--cor', !tem ? '#888' : nivel <= 20 ? '#ff6b6b' : nivel <= 50 ? '#ffc15d' : '#5df2a0');
  anel.style.setProperty('--v', tem ? nivel : 0);
  anel.innerHTML = `<svg viewBox="0 0 24 24">${ICONES[tipo] || ICONES.outro}</svg>`;   // só desenhos fixos daqui
  if (tem) linha.append(criar('b', '', `${nivel}%`), ' · ');
  linha.append(info);
  texto.append(criar('strong', '', nome), linha);
  card.title = `${nome}: ${tem ? `${nivel}% · ` : ''}${info}`;
  card.append(anel, texto);
  return card;
}

lume.ouvir('bateria', ({ mouse, fones, audioUsb }) => {
  const bt = fones.map((f) => ({ tipo: f.tipo, conectado: f.conectado, nivel: f.nivel, nome: f.nome.replace(/^Baseus AeQur /, 'Baseus '),
    info: f.conectado ? 'Bluetooth' : 'último valor' }));
  const itens = [];
  if (mouse.presente) itens.push({ tipo: 'mouse', nome: 'Darmoshark M3', nivel: mouse.nivel, info: mouse.nivel === null ? 'mexa o mouse' : mouse.antigo ? 'último valor' : 'dongle' });
  itens.push(...bt.filter((a) => a.conectado));
  // Fone ligado só por USB/dongle: avisa que o Bluetooth é o que traz a bateria.
  if (audioUsb && !bt.some((a) => a.conectado && a.tipo === 'fone')) {
    const ultimo = bt.find((a) => a.tipo === 'fone');
    if (ultimo) bt.splice(bt.indexOf(ultimo), 1);
    itens.push({ tipo: 'fone', nome: ultimo ? ultimo.nome : 'Fone no USB', nivel: ultimo ? ultimo.nivel : null, info: 'ligue o Bluetooth' });
  }
  itens.push(...bt.filter((a) => !a.conectado));
  if (!itens.length) itens.push({ tipo: 'outro', nome: 'Sem aparelhos', nivel: null, info: 'conecte por Bluetooth' });
  $('aparelhos').replaceChildren(...itens.slice(0, 2).map(cartao));
});

function icone(tocando) {
  $('icone').dataset.tocando = tocando ? '1' : '';
  $('icone').setAttribute('d', tocando ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M7 5l12 7-12 7z');
}
document.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => {
  if (b.dataset.c === 'tocar') { pedidoEm = Date.now(); icone(!$('icone').dataset.tocando); }   // responde na hora
  lume.comando(b.dataset.c);
}));

function abrirAba(nome) {
  document.querySelectorAll('[data-aba]').forEach((b) => b.classList.toggle('ativa', b.dataset.aba === nome));
  $('aba-inicio').hidden = nome !== 'inicio';
  $('aba-claude').hidden = nome !== 'claude';
}
document.querySelectorAll('[data-aba]').forEach((b) => (b.onclick = () => abrirAba(b.dataset.aba)));
lume.ouvir('aba', abrirAba);

const tempo = (s) => (s < 60 ? 'agora' : s < 3600 ? `há ${Math.floor(s / 60)} min` : `há ${Math.floor(s / 3600)} h`);
const criar = (tag, classe, texto) => { const e = document.createElement(tag); e.className = classe; if (texto) e.textContent = texto; return e; };

// Pergunta entregue pelo hook: aqui os botões respondem de verdade.
let viva = null, ultimaLista = [];
function desenharPergunta() {
  const card = criar('div', 'card pergunta-card'), cabeca = criar('div', 'cabeca'), opcoes = criar('div', 'opcoes');
  const sair = criar('button', 'sair', 'responder no Claude');
  sair.onpointerdown = (e) => { if (e.button === 0) lume.passar(true); };   // abre a conversa que perguntou
  cabeca.append(criar('i', 'bolinha pergunta'), criar('strong', '', viva.de > 1 ? `Pergunta ${viva.n} de ${viva.de}` : 'O Claude perguntou'), sair);
  opcoes.append(...viva.opcoes.map((o, i) => {
    const b = criar('button', 'opcao', o), n = viva.n;
    b.title = o;
    b.onpointerdown = (e) => { if (e.button === 0) lume.responder(n, i); };   // responde já no apertar
    return b;
  }));
  const texto = criar('p', '', viva.texto);
  texto.title = viva.texto;
  if (viva.tipo === 'texto') {
    const n = viva.n, linha = criar('div', 'resposta'), campo = criar('input', 'campo');
    campo.placeholder = 'escreva sua resposta…';
    campo.onpointerdown = () => { lume.teclado(); setTimeout(() => campo.focus(), 30); };
    campo.oninput = () => lume.digitando();
    campo.onkeydown = (e) => { if (e.key === 'Enter') lume.escrever(n, campo.value); if (e.key === 'Escape') lume.passar(); };
    for (const [rotulo, valor] of [['Sim', () => 'Sim'], ['Não', () => 'Não'], ['Enviar', () => campo.value]]) {
      const b = criar('button', 'opcao', rotulo);
      b.onpointerdown = (e) => { if (e.button === 0) lume.escrever(n, valor()); };
      linha.append(b);
    }
    linha.insertBefore(campo, linha.lastChild);
    opcoes.replaceWith(linha);
    card.append(cabeca, texto, linha);
  } else card.append(cabeca, texto, opcoes);
  $('aba-claude').replaceChildren(card);
}
lume.ouvir('pergunta', (q) => { viva = q; perguntaViva = !!q; humor(); if (q) desenharPergunta(); else desenharSessoes(ultimaLista); });

lume.ouvir('claude', desenharSessoes);

// Aviso mandado pelo chat do app (ferramenta MCP): fica um pouco na aba Claude.
let recadoAte = 0;
lume.ouvir('aviso', (a) => {
  if (viva) return;
  recadoAte = Date.now() + 8000;
  const card = criar('div', 'card pergunta-card'), cabeca = criar('div', 'cabeca');
  cabeca.append(criar('i', 'bolinha pronto'), criar('strong', '', a.titulo));
  card.append(cabeca, criar('p', '', a.texto));
  $('aba-claude').replaceChildren(card);
});
// Clique no cartão abre aquela conversa. Já no apertar: a lista é redesenhada e o clique completo pode se perder.
function abrivel(card, s) {
  card.classList.add('abrivel');
  card.onpointerdown = (e) => { if (e.button === 0) lume.abrir(s.id); };
  return card;
}
function desenharSessoes(lista) {
  ultimaLista = lista; sessoesAgora = lista; humor();
  const geral = ['pergunta', 'trabalhando', 'pronto', 'parado'].find((e) => lista.some((s) => s.estado === e));
  $('luz').className = viva ? 'pergunta' : geral || '';
  if (viva || Date.now() < recadoAte) return;
  // Pergunta recente (ou sozinha) ocupa a aba inteira, com o texto e as opções. Antiga vira uma linha, para não esconder as outras.
  const quieta = lista.find((s) => s.estado !== 'trabalhando');
  const q = quieta?.estado === 'pergunta' && (lista.length === 1 || quieta.parado_ha < 120) ? quieta : null;
  if (q) {
    const card = criar('div', 'card pergunta-card'), cabeca = criar('div', 'cabeca'), opcoes = criar('div', 'opcoes');
    cabeca.append(criar('i', 'bolinha pergunta'), criar('strong', '', q.titulo), criar('em', '', 'responder no Claude ›'));
    opcoes.append(...q.opcoes.map((o, i) => criar('span', 'opcao', `${i + 1}. ${o}`)));
    card.append(cabeca, criar('p', '', q.pergunta), opcoes);
    $('aba-claude').replaceChildren(abrivel(card, q));
    return;
  }
  const itens = lista.map((s) => {
    let linha;
    if (s.estado === 'pergunta') linha = `Te perguntou: ${s.pergunta}`;
    else if (s.estado !== 'trabalhando') linha = s.fazendo;
    else {
      linha = s.passo ? `Passo ${s.passo.n} de ${s.passo.de} · ${s.fazendo}` : s.fazendo;
      if (s.parado_ha > 90) linha = `Sem novidade há um tempo, pode estar te esperando · ${linha}`;
    }
    const card = criar('div', 'card sessao'), texto = criar('div', 'texto');
    card.dataset.id = s.id;
    texto.append(criar('strong', '', s.titulo), criar('span', '', linha));
    card.title = `${linha}\nClique para abrir no Claude`;
    card.append(criar('i', `bolinha ${s.estado}`), texto, criar('em', '', tempo(s.parado_ha)));
    if (s.estado === 'trabalhando') {
      const barra = criar('i', 'carregando');
      barra.style.setProperty('--atraso', `-${Date.now() % 1400}ms`);   // a lista é redesenhada: a barra continua de onde estava
      card.append(barra);
    }
    return abrivel(card, s);
  });
  $('aba-claude').replaceChildren(...(itens.length ? itens : [criar('p', 'vazio', 'Nada novo no Claude')]));
}
addEventListener('pointerdown', (e) => lume.toque(e.target.className || e.target.tagName), true);
