# Onio

Uma ilha no topo da tela do Windows 10/11: música, bateria de aparelhos e o que o Claude Code está fazendo.

## Instalar

Baixe o `Onio-Instalar.exe` na [versão mais recente](https://github.com/danielpvn/onio/releases/latest) e abra.
O app não tem assinatura digital, então o Windows pode avisar que ele é desconhecido.
As próximas versões são baixadas e instaladas sozinhas.

## Usar

- Encoste o mouse no meio da borda de cima da tela (ou Ctrl+Alt+L).
- No ícone perto do relógio: abrir junto com o Windows, responder o Claude pela ilha, ligar o chat do app do Claude, sair.

## O que ele acessa

- Os registros locais do Claude Code (`~/.claude`), só para mostrar o andamento.
- A música tocando e a bateria dos aparelhos, pelo próprio Windows.
- A internet, apenas para procurar versão nova no GitHub.
- "Responder o Claude pela ilha" adiciona hooks ao `settings.json` do Claude Code, só depois de você confirmar.

- "Ligar o chat do app do Claude" adiciona uma ferramenta local (MCP) à configuração do app, também só com confirmação.

Bateria: aparelhos Bluetooth que informam a carga ao Windows e o mouse Darmoshark M3 pelo dongle.

## Quer melhorar? Faça um fork

O projeto é aberto (licença MIT): você pode copiar, mudar e distribuir, inclusive uma versão sua.

```powershell
git clone https://github.com/SEU-USUARIO/onio
cd onio
npm install
cd app
npm install
cd ..
npm run abrir
```

- `npm run abrir` abre a ilha direto do código, sem instalar.
- `npm run instalador` gera o `Onio-Instalar.exe` em `saida\`.

### Onde fica cada coisa (pasta `app`)

| Arquivo | O que faz |
|---|---|
| `main.js` | janela, ícone da bandeja, gatilho do topo da tela, alertas |
| `ui/` | a aparência da ilha (HTML, CSS e JS) |
| `helpers/` | scripts do PowerShell: música, bateria e clique do mouse |
| `claude.js` | lê os registros do Claude Code para mostrar as sessões |
| `pergunta.js`, `hook.ps1` | perguntas do Claude respondidas pela ilha |
| `mcp.js`, `chat.js` | ferramenta para o chat do app do Claude |
| `integracao.js` | liga e desliga os hooks nas configurações do Claude Code |

### Se for publicar a sua versão

O instalador procura atualizações em `danielpvn/onio`. No seu fork, troque `owner` e `repo` em `electron-builder.json` (seção `publish`); senão quem instalar a sua versão receberia as atualizações da original. Para publicar, aumente `version` em `app/package.json`, faça o commit e rode `publicar.ps1` (precisa do `gh` logado).

Ideias que ficaram de fora: Permitir/Negar permissões do Claude pela ilha, aviso do Muse, desfoque de vidro de verdade, aviso de bateria baixa, troca de saída de áudio, ícones para mais tipos de aparelho e leitura de bateria de outras marcas de dongle.
