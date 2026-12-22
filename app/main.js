const { app, BrowserWindow, Tray, Menu, screen, globalShortcut, ipcMain, nativeImage, dialog, shell } = require('electron');
const { spawn, execFile } = require('child_process');
const readline = require('readline');
const path = require('path');
const fs = require('fs');
const { sessoes } = require('./claude');
const criarPerguntas = require('./pergunta');
const integracao = require('./integracao');
const chat = require('./chat');
const { abrir: abrirNoClaude, abertaNoApp } = require('./abrir');

const LARGURA = 600, ALTURA = 244;
const GATILHO = 120;            // meia largura da faixa do topo que chama a ilha
const ESPERA_ABRIR = 80, ESPERA_FECHAR = 350;
const PS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File'];
const helper = (n) => path.join(__dirname, 'helpers', n);

let win, tray, media, visivel = false, fixada = false;
let desde = 0, foraDesde = 0, telaCheia = false;
const estado = { musica: null, bateria: null, claude: [] };
let perguntas, avisar = true, alertaAte = 0, estadosClaude = null;

if (!app.requestSingleInstanceLock()) app.quit();

const posicionar = () => {
  const { bounds } = screen.getPrimaryDisplay();
  win.setBounds({ x: Math.round(bounds.x + (bounds.width - LARGURA) / 2), y: bounds.y, width: LARGURA, height: ALTURA });
};
const enviar = (canal, dados) => win && !win.isDestroyed() && win.webContents.send(canal, dados);

const fechando = () => !win || win.isDestroyed();   // o app está saindo: a janela já se foi
function mostrar() {
  if (visivel || fechando()) return;
  visivel = true; foraDesde = 0; dentroDesde = 0; olhou = false;
  registrar('ilha abriu');
  mouse?.stdin.write('on\n');
  posicionar();
  if (!win.isVisible()) win.showInactive();
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(false);
  enviar('visivel', true);
  if (Date.now() - lidoEm > 20000) lerBateria();   // o mouse acabou de se mexer, está acordado
}
// A janela fica sempre aberta (transparente e sem capturar cliques): assim a animação não pisca.
function esconder() {
  if (!visivel || fechando()) return;
  visivel = false; fixada = false;
  mouse?.stdin.write('off\n');
  win.setIgnoreMouseEvents(true);
  enviar('visivel', false);
}

// Reserva do clique: em algumas situações (ex.: gravando a tela) o aperto não chega à janela.
// Se o Windows viu o botão descer em cima da ilha e a janela não, repassamos o clique por dentro.
let mouse, ultimoToque = 0;
function aoApertar(ponto = screen.getCursorScreenPoint()) {
  if (!visivel || fechando()) return;
  const w = win.getBounds(), x = ponto.x - w.x, y = ponto.y - w.y, quando = Date.now();
  if (x < 20 || x > w.width - 20 || y < 0 || y > w.height - 12) return;
  setTimeout(() => {
    if (!visivel || fechando() || ultimoToque > quando - 250) return;   // o clique normal chegou
    registrar('clique não chegou na janela; repassado');
    for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 });
  }, 180);
}
function ligarMouse() {
  mouse = spawn('powershell.exe', [...PS, helper('mouse.ps1')], { windowsHide: true });
  mouse.stdin.on('error', () => {});
  mouse.stderr.on('data', (d) => console.error('[mouse]', String(d)));
  readline.createInterface({ input: mouse.stdout }).on('line', () => aoApertar());
  if (visivel) mouse.stdin.write('on\n');
}

let ultimoMouse = '', dentroDesde = 0, olhou = false;   // olhou: o mouse ficou um instante na ilha
function vigiarMouse() {
  if (fechando()) return;
  const p = screen.getCursorScreenPoint();
  const b = screen.getPrimaryDisplay().bounds;
  const agora = Date.now();
  if (!visivel) {
    const noTopo = p.y <= b.y + 2 && Math.abs(p.x - (b.x + b.width / 2)) <= GATILHO;
    if (!noTopo || telaCheia) { desde = 0; return; }
    desde ||= agora;
    if (agora - desde >= ESPERA_ABRIR) { desde = 0; mostrar(); }
    return;
  }
  const w = win.getBounds();
  const pos = { x: p.x - w.x, y: p.y - w.y };
  if (`${pos.x},${pos.y}` !== ultimoMouse) { ultimoMouse = `${pos.x},${pos.y}`; enviar('mouse', pos); }
  const dentro = p.x >= w.x && p.x <= w.x + w.width && p.y >= w.y && p.y <= w.y + w.height;
  if (dentro) {
    fixada = false; perguntaAberta = null; foraDesde = 0;
    dentroDesde ||= agora;
    if (agora - dentroDesde > 1000) olhou = true;
    return;
  }
  dentroDesde = 0;
  if (fixada || perguntaAberta || perguntas?.atual() || agora < alertaAte) return;             // aberta pelo atalho: espera o mouse passar por ela
  foraDesde ||= agora;
  if (agora - foraDesde >= ESPERA_FECHAR) esconder();
}

// Se o programa que lê a música parar de responder ou fechar, ele é reiniciado sozinho.
let ultimaLinha = 0;
function ligarMusica() {
  ultimaLinha = Date.now() + 8000;   // folga para iniciar
  media = spawn('powershell.exe', [...PS, helper('media.ps1')], { windowsHide: true });
  media.stderr.on('data', (d) => console.error('[media]', String(d)));
  media.stdin.on('error', () => {});
  readline.createInterface({ input: media.stdout }).on('line', (linha) => {
    ultimaLinha = Date.now();
    try {
      const m = JSON.parse(linha);
      telaCheia = m.telaCheia;
      if (m.capa === undefined && estado.musica) m.capa = estado.musica.capa;
      estado.musica = m;
      enviar('musica', m);
    } catch { console.error('[media]', linha); }
  });
}
function vigiarMusica() {
  if (Date.now() - ultimaLinha < 3500) return;
  console.error('[media] sem resposta, reiniciando');
  media.kill();
  ligarMusica();
}

// Opções da bandeja que precisam sobreviver ao reinício.
const opcoes = { mini: true };
const arquivoOpcoes = () => path.join(app.getPath('userData'), 'opcoes.json');

let lendo = false, lidoEm = 0;
// Registro curto em lume.log (só estados, sem conteúdo) para descobrir por que um aviso não apareceu.
const LOG = path.join(__dirname, 'lume.log');
const registrar = (t) => { try { if (fs.existsSync(LOG) && fs.statSync(LOG).size > 200000) fs.unlinkSync(LOG); fs.appendFileSync(LOG, `${new Date().toLocaleTimeString('pt-BR')} ${t}\n`); } catch {} };

// O registro do Claude demora um instante para anotar a resposta; até lá, não mostre a pergunta de novo.
const respondidas = new Set();
function semRespondidas(lista) {
  return lista.map((s) => (s.estado === 'pergunta' && respondidas.has(s.perguntaId)
    ? { ...s, estado: 'trabalhando', pergunta: '', opcoes: [], fazendo: 'Pensando' } : s));
}

// Conversa terminada sai da ilha depois de vista: clicada, vista aqui ou aberta no app. Se trabalhar de novo, volta.
const vistas = new Map();   // id -> horário da última mensagem que a pessoa já viu
const quieta = (s) => s.estado === 'pronto' || s.estado === 'parado';
const jaVista = (s) => quieta(s) && (vistas.get(s.id) >= s.ultimaMsg || abertaNoApp(path.basename(s.id, '.jsonl')) > s.ultimaMsg);
// Cabem 3: a que terminou por último e as perguntas têm lugar garantido; na tela, a mais recente vem primeiro.
function naIlha(lista) {
  const novas = lista.filter((s) => !jaVista(s));
  const ordem = new Set([novas.find(quieta), ...novas.filter((s) => s.estado === 'pergunta'), ...novas].filter(Boolean));
  return [...ordem].slice(0, 3).sort((a, b) => a.parado_ha - b.parado_ha);
}
function marcarVistas(ids) {
  for (const s of estado.claude) if (ids.includes(s.id) && quieta(s)) vistas.set(s.id, s.ultimaMsg);
  estado.claude = naIlha(estado.claude);
  enviar('claude', estado.claude);
}

// Pergunta: a ilha desce e fica até você responder (ou passar o mouse por ela). Terminou: só alguns segundos.
let perguntaAberta = null;
function lerClaude() {
  perguntas?.conferir();
  const lista = semRespondidas(sessoes());
  for (const s of lista) {
    const antes = estadosClaude?.get(s.id);
    if (!estadosClaude || antes === s.estado) continue;
    registrar(`claude ${s.id.slice(0, 8)}: ${antes || 'nova'} -> ${s.estado} (telaCheia=${telaCheia}, visivel=${visivel})`);
    if (!avisar || !['pergunta', 'pronto'].includes(s.estado) || (s.estado === 'pronto' && antes !== 'trabalhando')) continue;
    if (s.estado === 'pergunta') perguntaAberta = s.id;
    else if (telaCheia) continue;
    alertaAte = Date.now() + 6000;
    enviar('aba', 'claude'); mostrar();
  }
  if (perguntaAberta && lista.find((s) => s.id === perguntaAberta)?.estado !== 'pergunta') perguntaAberta = null;
  estadosClaude = new Map(lista.map((s) => [s.id, s.estado]));
  estado.claude = naIlha(lista);
  enviar('claude', estado.claude);
  enviar('mini', opcoes.mini && !telaCheia);
}

function lerBateria() {
  if (lendo) return;
  lendo = true;
  execFile('powershell.exe', [...PS, helper('battery.ps1')], { windowsHide: true, timeout: 45000, encoding: 'utf8' }, (erro, saida) => {
    lendo = false; lidoEm = Date.now();
    if (erro) return console.error('[bateria]', erro.message);
    try {
      const nova = JSON.parse(saida), antes = estado.bateria?.mouse.nivel;
      nova.mouse.antigo = nova.mouse.presente && nova.mouse.nivel === null && antes != null;
      if (nova.mouse.antigo) nova.mouse.nivel = antes;   // mouse dormindo: mantém o último valor
      estado.bateria = nova; enviar('bateria', nova);
    }
    catch { console.error('[bateria]', saida); }
  });
}

// Responder o Claude pela ilha mexe nas configurações dele: só com confirmação da pessoa.
async function alternarResposta(item) {
  const ligar = item.checked;
  item.checked = !ligar;   // só muda a marca depois de dar certo
  const { response } = await dialog.showMessageBox({
    type: 'question', title: 'Onio', buttons: [ligar ? 'Ativar' : 'Desativar', 'Cancelar'], defaultId: 1, cancelId: 1,
    message: ligar ? 'Responder as perguntas do Claude Code pela ilha?' : 'Parar de responder pela ilha?',
    detail: ligar
      ? `O Onio vai adicionar um hook em:\n${integracao.ARQUIVO}\n\nEle roda um script do próprio Onio (PowerShell) quando o Claude faz uma pergunta, com opções ou escrita no fim da resposta, e devolve o que você clicar ou digitar. Nas perguntas escritas, o chat espera até 1 minuto. Ele não aprova permissões nem responde sozinho.\n\nUma cópia do arquivo é guardada antes.`
      : `O hook do Onio será removido de:\n${integracao.ARQUIVO}`,
  });
  if (response !== 0) return;
  try { ligar ? integracao.ativar() : integracao.desativar(); item.checked = ligar; }
  catch (e) { dialog.showErrorBox('Onio', `Nada foi alterado. Não consegui ler ou gravar as configurações do Claude:\n${e.message}`); }
}

async function alternarChat(item) {
  const ligar = item.checked;
  item.checked = !ligar;
  const { response } = await dialog.showMessageBox({
    type: 'question', title: 'Onio', buttons: [ligar ? 'Ligar' : 'Desligar', 'Cancelar'], defaultId: 1, cancelId: 1,
    message: ligar ? 'Ligar o chat do app do Claude à ilha?' : 'Desligar o chat do app da ilha?',
    detail: ligar
      ? `O Onio vai adicionar uma ferramenta local em:\n${chat.arquivos().join('\n') || '(app do Claude não encontrado)'}\n\nCom ela, o chat pode mostrar perguntas e avisos na ilha, quando o Claude decidir usar ou você pedir. Uma cópia do arquivo é guardada antes.\n\nDepois, feche o app do Claude por completo (Sair) e abra de novo.`
      : `A ferramenta do Onio será removida de:\n${chat.arquivos().join('\n')}\n\nReabra o app do Claude para aplicar.`,
  });
  if (response !== 0) return;
  try { ligar ? chat.ligar(process.execPath) : chat.desligar(); item.checked = ligar; }
  catch (e) { dialog.showErrorBox('Onio', `Não consegui mudar a configuração do app do Claude:\n${e.message}`); }
}

const atalhoInicio = () => path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Onio.lnk');
function iniciarComWindows(item) {
  try {
    if (!item.checked) return fs.rmSync(atalhoInicio(), { force: true });
    shell.writeShortcutLink(atalhoInicio(), { target: process.execPath, args: app.isPackaged ? '' : `"${__dirname}"`, cwd: path.dirname(process.execPath), description: 'Ilha Onio' });
  } catch (e) { console.error('[inicio]', e.message); }
}

// Atualização automática (só no app instalado): baixa sozinha e instala quando a ilha está quieta.
// Pelo menu ("Procurar atualização") a pessoa não espera: a ilha conta o que está acontecendo e instala ao terminar.
let versaoNova = null, atualizador = null, pediuAtualizar = false;
function recado(titulo, texto) {
  enviar('aviso', { titulo, texto }); enviar('aba', 'claude'); alertaAte = Date.now() + 8000; mostrar();
}
function instalarJa() {
  pediuAtualizar = false;
  if (perguntas.atual()) return;   // tem pergunta esperando: instala depois, quando a ilha ficar quieta
  recado(`Instalando o Onio ${versaoNova}`, 'A ilha fecha e volta sozinha em alguns segundos.');
  setTimeout(() => atualizador.quitAndInstall(true, true), 3000);
}
function procurarAgora() {
  if (versaoNova) return instalarJa();
  pediuAtualizar = true;
  recado('Procurando atualização', 'Só um instante...');
  atualizador.checkForUpdates().catch(() => {});   // o resultado chega pelos avisos abaixo
}
function ligarAtualizacao() {
  if (!app.isPackaged) return;
  atualizador = require('electron-updater').autoUpdater;
  const soBaixar = !!process.env.LUME_SEM_INSTALAR;   // teste
  atualizador.autoInstallOnAppQuit = !soBaixar;
  atualizador.on('error', (e) => {
    registrar(`atualização: ${String(e.message).split('\n')[0].slice(0, 150)}`);
    if (pediuAtualizar) recado('Não deu para atualizar', 'Confira a internet e tente de novo pelo menu do Onio.');
    pediuAtualizar = false;
  });
  atualizador.on('update-available', (i) => {
    registrar(`atualização: baixando ${i.version}`);
    if (pediuAtualizar) recado(`Baixando o Onio ${i.version}`, 'Pode continuar usando o PC. Ele instala sozinho quando terminar.');
  });
  atualizador.on('update-not-available', () => {
    registrar('atualização: já é a mais recente');
    if (pediuAtualizar) recado('Tudo certo', `Você já está na versão mais recente (${app.getVersion()}).`);
    pediuAtualizar = false;
  });
  atualizador.on('update-downloaded', (i) => {
    registrar(`atualização: ${i.version} baixada`);
    if (versaoNova || soBaixar) return;
    versaoNova = i.version;
    if (pediuAtualizar) instalarJa();
    setInterval(() => { if (!visivel && !telaCheia && !perguntas.atual()) atualizador.quitAndInstall(true, true); }, 30000);
  });
  const procurar = () => atualizador.checkForUpdates().catch(() => {});
  setTimeout(procurar, 10000);
  setInterval(procurar, 4 * 3600 * 1000);
}

// Ícone da bandeja desenhado no código: a carinha do Onio.
function icone() {
  const n = 32, px = Buffer.alloc(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const corpo = ((x - 16) / 14) ** 2 + ((y - 19) / 12) ** 2 <= 1 || (y >= 2 && y < 12 && Math.abs(x - 17) <= (y - 2) * 0.8);
    if (!corpo) continue;
    const olho = [10.5, 21.5].some((cx) => ((x - cx) / 3.2) ** 2 + ((y - 19) / 4) ** 2 <= 1);
    px.set(olho ? [48, 24, 42, 255] : [138, 192, 255, 255], (y * n + x) * 4);   // ordem BGRA
  }
  return nativeImage.createFromBitmap(px, { width: n, height: n, scaleFactor: 2 });
}

app.whenReady().then(() => {
  try { Object.assign(opcoes, JSON.parse(fs.readFileSync(arquivoOpcoes(), 'utf8'))); } catch { /* primeira vez */ }
  win = new BrowserWindow({
    width: LARGURA, height: ALTURA, show: false, frame: false, transparent: true, resizable: false,
    movable: false, skipTaskbar: true, focusable: false, hasShadow: false, fullscreenable: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false },
  });
  win.setIgnoreMouseEvents(true);
  win.once('ready-to-show', () => { posicionar(); win.showInactive(); win.setAlwaysOnTop(true, 'screen-saver'); });
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.webContents.on('did-finish-load', () => {
    if (estado.musica) enviar('musica', estado.musica);
    if (estado.bateria) enviar('bateria', estado.bateria);
    enviar('claude', estado.claude);
    enviar('pergunta', perguntas?.atual() || null);
  });

  ipcMain.on('comando', (_e, c) => {
    if (['tocar', 'proxima', 'anterior'].includes(c)) media?.stdin.write(c + '\n');
  });

  perguntas = criarPerguntas({ aoAvisar: (a) => {
    registrar('aviso recebido do chat');
    enviar('aviso', a); enviar('aba', 'claude'); alertaAte = Date.now() + 8000; mostrar();
  }, aoMudar: (q, respondida) => {
    if (respondida) { respondidas.add(respondida); estado.claude = semRespondidas(estado.claude); enviar('claude', estado.claude); }
    registrar(q ? `pergunta recebida do hook ${q.n}/${q.de}` : 'pergunta encerrada');
    enviar('pergunta', q);
    if (!q && win.isFocusable()) { win.blur(); win.setFocusable(false); win.setSkipTaskbar(true); }
    if (q) { enviar('aba', 'claude'); mostrar(); } else alertaAte = Date.now() + 1200;
  } });
  ipcMain.on('responder', (_e, n, i) => { registrar(`clique na opção ${i + 1}`); perguntas.escolher(n, i); });
  ipcMain.on('toque', (_e, onde) => (ultimoToque = Date.now()) && registrar(`toque na ilha em ${String(onde).slice(0, 30)}`));
  // Leva para a conversa no app do Claude e sai da frente.
  const irParaClaude = (sessao) => {
    alertaAte = 0; perguntaAberta = null; esconder();
    abrirNoClaude(sessao).then((r) => registrar(`abrir no Claude: ${r}`), (e) => registrar(`abrir no Claude falhou: ${String(e.message).slice(0, 100)}`));
  };
  ipcMain.on('abrir', (_e, id) => { irParaClaude(path.basename(String(id), '.jsonl')); marcarVistas([String(id)]); });
  // A ilha fechou: a tela conta quais conversas terminadas estavam aparecendo.
  ipcMain.on('mostradas', (_e, ids) => { if (olhou && !visivel && Array.isArray(ids)) marcarVistas(ids); });
  ipcMain.on('passar', (_e, irAoClaude) => {
    const sessao = perguntas.sessao();
    perguntas.passar();
    if (irAoClaude === true) irParaClaude(sessao);
  });
  ipcMain.on('escrever', (_e, n, t) => { registrar('respondeu por escrito na ilha'); perguntas.escrever(n, t); });
  ipcMain.on('digitando', () => perguntas.digitando());
  // A ilha não pega o teclado; só enquanto a pessoa clica no campo de resposta.
  ipcMain.on('teclado', () => { win.setFocusable(true); win.setSkipTaskbar(true); win.focus(); });

  tray = new Tray(icone());
  tray.setToolTip('Onio');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Mostrar a ilha (Ctrl+Alt+L)', click: () => { fixada = true; mostrar(); } },
    { label: 'Atualizar bateria', click: lerBateria },
    ...(app.isPackaged ? [{ label: 'Procurar atualização', click: procurarAgora }] : []),   // a cópia de desenvolvimento não se atualiza
    { label: 'Avisar quando o Claude perguntar ou terminar', type: 'checkbox', checked: true, click: (i) => (avisar = i.checked) },
    { label: 'Mostrar no topo quando o Claude estiver trabalhando', type: 'checkbox', checked: opcoes.mini, click: (i) => {
      opcoes.mini = i.checked; fs.writeFileSync(arquivoOpcoes(), JSON.stringify(opcoes)); enviar('mini', opcoes.mini && !telaCheia);
    } },
    { label: 'Responder o Claude pela ilha', type: 'checkbox', checked: integracao.ativa(), click: alternarResposta },
    { label: 'Ligar o chat do app do Claude', type: 'checkbox', checked: chat.ligado(), click: alternarChat },
    { label: 'Abrir junto com o Windows', type: 'checkbox', checked: fs.existsSync(atalhoInicio()), click: iniciarComWindows },
    { type: 'separator' },
    { label: `Onio ${app.getVersion()}`, enabled: false },
    { label: 'Sair', click: () => app.quit() },
  ]));
  globalShortcut.register('Control+Alt+L', () => (visivel ? esconder() : (fixada = true, mostrar())));

  integracao.atualizarScript();
  ligarAtualizacao();
  ligarMusica();
  ligarMouse();
  lerClaude();
  setInterval(lerClaude, 1500);
  lerBateria();
  setInterval(lerBateria, 60000);
  setInterval(vigiarMouse, 16);
  setInterval(vigiarMusica, 1000);

  // Modo de teste: abre a ilha, salva uma imagem dela e fecha.
  if (process.env.LUME_FOTO) {
    setTimeout(() => { fixada = true; mostrar(); enviar('aba', process.env.LUME_ABA || 'inicio'); }, 9000);
    setTimeout(async () => {
      fs.writeFileSync(process.env.LUME_FOTO, (await win.webContents.capturePage()).toPNG());
      console.log(JSON.stringify({ claude: estado.claude.map((s) => s.estado), musica: estado.musica && { ...estado.musica, capa: !!estado.musica.capa } }));
      app.quit();
    }, 11000);
  }
});

app.on('will-quit', () => { globalShortcut.unregisterAll(); media?.kill(); mouse?.kill(); });
