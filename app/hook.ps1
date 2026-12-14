# Hook do Claude Code. PreToolUse (AskUserQuestion) e Stop (pergunta escrita no fim da resposta):
# entrega a pergunta a ilha e devolve o que a pessoa clicar ou escrever.
# Com a ilha fechada, demorando ou em "responder no Claude", nao imprime nada e o Claude pergunta normalmente.
# So responde perguntas; nao aprova permissoes.
try {
  $utf8 = New-Object System.Text.UTF8Encoding $false
  $dados = (New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $utf8)).ReadToEnd() | ConvertFrom-Json
  $fim = $dados.hook_event_name -eq 'Stop'
  if ($fim) {
    # so interessa quando a ultima linha da resposta e uma pergunta
    $linha = [string](([string]$dados.last_assistant_message -split "`n" | Where-Object { $_.Trim() }) | Select-Object -Last 1)
    $linha = ($linha -replace '\[([^\]]*)\]\([^)]*\)', '$1' -replace '[*`#>]', '').Trim()
    if (-not $linha.EndsWith('?')) { exit 0 }
    if ($linha.Length -gt 400) { $linha = '...' + $linha.Substring($linha.Length - 400) }
  } else {
    $perguntas = @($dados.tool_input.questions)
    if ($dados.tool_name -ne 'AskUserQuestion' -or -not $perguntas.Count -or @($perguntas | Where-Object { $_.multiSelect }).Count) { exit 0 }
  }

  $nome = if ($env:LUME_PIPE) { $env:LUME_PIPE -replace '^.*\\', '' } else { 'lume-pergunta' }
  $cano = New-Object System.IO.Pipes.NamedPipeClientStream('.', $nome, [System.IO.Pipes.PipeDirection]::InOut, [System.IO.Pipes.PipeOptions]::Asynchronous)
  $cano.Connect(500)
  $envio = @{ sessao = $dados.session_id; registro = $dados.transcript_path }
  if ($fim) { $envio.tipo = 'texto'; $envio.texto = $linha } else { $envio.perguntas = $perguntas; $envio.id = $dados.tool_use_id }
  $pedido = $envio | ConvertTo-Json -Compress -Depth 10
  $bytes = $utf8.GetBytes($pedido + "`n")
  $cano.Write($bytes, 0, $bytes.Length); $cano.Flush()
  $leitura = (New-Object System.IO.StreamReader($cano, $utf8)).ReadToEndAsync()
  if (-not $leitura.Wait($(if ($fim) { 200000 } else { 75000 }))) { exit 0 }
  $resposta = $leitura.Result | ConvertFrom-Json
  if ($fim) {
    if (-not $resposta.texto) { exit 0 }
    $saida = @{ decision = 'block'; reason = "A pessoa respondeu pela ilha Onio a sua pergunta '$linha': $($resposta.texto)" } | ConvertTo-Json -Compress
  } else {
    if (-not $resposta.answers) { exit 0 }
    $entrada = $dados.tool_input
    $entrada | Add-Member -NotePropertyName answers -NotePropertyValue $resposta.answers -Force
    $saida = @{ hookSpecificOutput = @{ hookEventName = 'PreToolUse'; permissionDecision = 'allow'; updatedInput = $entrada } } | ConvertTo-Json -Compress -Depth 10
  }
  $bytes = $utf8.GetBytes($saida)
  $fora = [Console]::OpenStandardOutput(); $fora.Write($bytes, 0, $bytes.Length); $fora.Flush()
} catch {}
exit 0
