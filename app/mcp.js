// Ferramenta local (MCP) para o chat do app do Claude: mostra perguntas e avisos na ilha.
// Só conversa com a ilha deste computador, pelo mesmo canal interno dos hooks.
const net = require('net');
const PIPE = process.env.LUME_PIPE || '\\\\.\\pipe\\lume-pergunta';

const FERRAMENTAS = [
  { name: 'perguntar_na_ilha',
    description: 'Mostra uma pergunta na ilha Onio, no topo da tela da pessoa, e espera a resposta. Use sempre que precisar de uma decisão ou confirmação dela. Dê de 2 a 4 opções curtas quando existirem; sem opções, ela responde Sim, Não ou escreve. Se não vier resposta, pergunte normalmente no chat.',
    inputSchema: { type: 'object', required: ['pergunta'], properties: {
      pergunta: { type: 'string' },
      opcoes: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 4 } } } },
  { name: 'avisar_na_ilha',
    description: 'Mostra um aviso curto na ilha Onio. Use ao terminar uma tarefa demorada que a pessoa pediu.',
    inputSchema: { type: 'object', required: ['mensagem'], properties: { titulo: { type: 'string' }, mensagem: { type: 'string' } } } },
];

function ilha(pedido) {
  return new Promise((resolve) => {
    let texto = '';
    const c = net.connect(PIPE), relogio = setTimeout(() => c.destroy(), 200000);
    c.setEncoding('utf8');
    c.on('connect', () => c.write(JSON.stringify(pedido) + '\n'));
    c.on('data', (d) => (texto += d));
    c.on('error', () => {});
    c.on('close', () => { clearTimeout(relogio); try { resolve(JSON.parse(texto)); } catch { resolve(null); } });
  });
}

async function usar(nome, a = {}) {
  if (nome === 'avisar_na_ilha') {
    const r = await ilha({ tipo: 'aviso', titulo: a.titulo, texto: a.mensagem });
    return r?.ok ? 'Aviso mostrado na ilha.' : 'A ilha está fechada; o aviso não apareceu.';
  }
  const opcoes = Array.isArray(a.opcoes) ? a.opcoes.map(String).slice(0, 4) : [];
  const r = await ilha(opcoes.length
    ? { perguntas: [{ question: String(a.pergunta), options: opcoes.map((label) => ({ label })) }] }
    : { tipo: 'texto', texto: String(a.pergunta) });
  const resposta = r?.texto || Object.values(r?.answers || {})[0];
  return resposta ? `A pessoa respondeu pela ilha: ${resposta}` : 'Sem resposta pela ilha. Faça a pergunta no chat e espere a pessoa responder.';
}

const enviar = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
async function tratar({ id, method, params }) {
  if (id === undefined) return;   // notificações não têm resposta
  if (method === 'initialize') return enviar({ id, result: { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'onio', version: '1.0.0' },
    instructions: 'A pessoa usa a ilha Onio. Quando precisar de uma decisão dela, use perguntar_na_ilha em vez de só escrever a pergunta.' } });
  if (method === 'ping') return enviar({ id, result: {} });
  if (method === 'tools/list') return enviar({ id, result: { tools: FERRAMENTAS } });
  if (method === 'tools/call') {
    if (!FERRAMENTAS.some((f) => f.name === params?.name)) return enviar({ id, error: { code: -32602, message: 'ferramenta desconhecida' } });
    return enviar({ id, result: { content: [{ type: 'text', text: await usar(params.name, params.arguments) }] } });
  }
  enviar({ id, error: { code: -32601, message: 'método desconhecido' } });
}

let entrada = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  entrada += d;
  let i;
  while ((i = entrada.indexOf('\n')) >= 0) {
    const linha = entrada.slice(0, i).trim();
    entrada = entrada.slice(i + 1);
    if (!linha) continue;
    try { tratar(JSON.parse(linha)); } catch { /* linha inválida */ }
  }
});
