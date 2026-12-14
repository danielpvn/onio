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
