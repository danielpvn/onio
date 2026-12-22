const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('lume', {
  ouvir: (canal, fn) => ['visivel', 'mouse', 'musica', 'bateria', 'claude', 'aba', 'pergunta', 'mini', 'aviso'].includes(canal) && ipcRenderer.on(canal, (_e, d) => fn(d)),
  comando: (c) => ipcRenderer.send('comando', c),
  responder: (n, i) => ipcRenderer.send('responder', n, i),
  passar: (irAoClaude) => ipcRenderer.send('passar', irAoClaude === true),
  abrir: (id) => ipcRenderer.send('abrir', id),
  mostradas: (ids) => ipcRenderer.send('mostradas', ids),
  escrever: (n, t) => ipcRenderer.send('escrever', n, t),
  digitando: () => ipcRenderer.send('digitando'),
  teclado: () => ipcRenderer.send('teclado'),
  toque: (onde) => ipcRenderer.send('toque', onde),
});
