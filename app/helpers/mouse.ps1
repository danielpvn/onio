# Avisa quando o botao esquerdo do mouse e apertado. So fica atento enquanto a ilha esta aberta ("on"/"off").
# Nao registra teclas, posicoes nem o que foi clicado.
$ErrorActionPreference = 'Stop'
Add-Type -Namespace Lume -Name Tecla -MemberDefinition '[DllImport("user32.dll")] public static extern short GetAsyncKeyState(int v);'
$entrada = New-Object System.IO.StreamReader ([Console]::OpenStandardInput())
$linha = $entrada.ReadLineAsync()
$atento = $false; $antes = $false
while ($true) {
  if ($linha.IsCompleted) {
    if ($null -eq $linha.Result) { break }
    $atento = $linha.Result -eq 'on'; $antes = $true
    $linha = $entrada.ReadLineAsync()
    continue
  }
  if ($atento) {
    $agora = ([Lume.Tecla]::GetAsyncKeyState(1) -band 0x8000) -ne 0
    if ($agora -and -not $antes) { [Console]::Out.WriteLine('p') }
    $antes = $agora
  }
  try { $null = $linha.Wait($(if ($atento) { 15 } else { 1000 })) } catch {}
}
