# Le o que esta tocando no Windows e recebe comandos (tocar, proxima, anterior) pela entrada padrao.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
# Tela cheia de verdade: a janela em uso cobre o monitor inteiro e nao e a area de trabalho nem uma janela maximizada.
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class LumeTela {
  [StructLayout(LayoutKind.Sequential)] struct R { public int l, t, r, b; }
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  public static bool Cheia() {
    var h = GetForegroundWindow(); if (h == IntPtr.Zero || IsZoomed(h)) return false;
    var c = new StringBuilder(64); GetClassName(h, c, 64); var nome = c.ToString();
    if (nome == "Progman" || nome == "WorkerW" || nome == "Shell_TrayWnd") return false;
    R r; if (!GetWindowRect(h, out r)) return false;
    return r.l <= 0 && r.t <= 0 && r.r >= GetSystemMetrics(0) && r.b >= GetSystemMetrics(1);
  }
}
'@
$null = [LumeTela]::SetProcessDPIAware()

$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-Op($op, $tipo) { $t = $asTask.MakeGenericMethod($tipo).Invoke($null, @($op)); if (-not $t.Wait(3000)) { throw 'tempo esgotado' }; $t.Result }

$tipoGestor = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$gestor = Wait-Op ($tipoGestor::RequestAsync()) $tipoGestor
$entrada = New-Object System.IO.StreamReader ([Console]::OpenStandardInput())
$linha = $entrada.ReadLineAsync()
$ultima = ''
$faltaCapa = 0
$antes = @{}          # ultimo estado de cada player
$escolhido = $null    # id do player que a ilha esta mostrando
# A capa chega como objeto COM; o PowerShell so consegue converter chamando o metodo por reflexao.
$abrirStream = [System.IO.WindowsRuntimeStreamExtensions].GetMethod('AsStreamForRead', [type[]]@([Windows.Storage.Streams.IInputStream]))

function Get-Situacao($s) { "$($s.GetPlaybackInfo().PlaybackStatus)" }

# Quem acabou de dar play vence. Se o mostrado pausou e outro esta tocando, troca para o que toca.
function Select-Player {
  $todos = @($gestor.GetSessions())
  $novoPlay = $null
  foreach ($s in $todos) {
    $id = $s.SourceAppUserModelId; $st = Get-Situacao $s
    if ($st -eq 'Playing' -and $antes[$id] -ne 'Playing') { $novoPlay = $id }
    $antes[$id] = $st
  }
  if ($novoPlay) { $script:escolhido = $novoPlay }
  $atual = $todos | Where-Object { $_.SourceAppUserModelId -eq $script:escolhido } | Select-Object -First 1
  if (-not $atual -or (Get-Situacao $atual) -ne 'Playing') {
    $tocando = $todos | Where-Object { (Get-Situacao $_) -eq 'Playing' } | Select-Object -First 1
    if ($tocando) { $atual = $tocando }
  }
  if (-not $atual) { $atual = $gestor.GetCurrentSession() }
  if ($atual) { $script:escolhido = $atual.SourceAppUserModelId }
  $atual
}

while ($true) {
  if ($linha.IsCompleted) {
    $c = $linha.Result
    if ($null -eq $c) { break }
    try {
      $s = Select-Player
      if ($s) {
        $op = switch ($c) { 'tocar' { $s.TryTogglePlayPauseAsync() } 'proxima' { $s.TrySkipNextAsync() } 'anterior' { $s.TrySkipPreviousAsync() } }
        if ($op) { $null = Wait-Op $op ([bool]) }
      }
    } catch { [Console]::Error.WriteLine($_.Exception.Message) }
    $linha = $entrada.ReadLineAsync()
  }

  $o = @{ telaCheia = [LumeTela]::Cheia(); titulo = $null; artista = $null; tocando = $false; progresso = 0; podeAnterior = $false; podeProxima = $false }
  try {
    $s = Select-Player
    if ($s) {
      $p = Wait-Op ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      $o.titulo = $p.Title; $o.artista = $p.Artist
      $o.tocando = (Get-Situacao $s) -eq 'Playing'
      $ctl = $s.GetPlaybackInfo().Controls
      $o.podeAnterior = $ctl.IsPreviousEnabled; $o.podeProxima = $ctl.IsNextEnabled
      $t = $s.GetTimelineProperties()
      $fim = $t.EndTime.TotalSeconds
      if ($fim -gt 0) {
        # O player so informa a posicao de vez em quando; soma o tempo passado desde a ultima informacao.
        $pos = $t.Position.TotalSeconds
        if ($o.tocando) { $pos += ([DateTimeOffset]::Now - $t.LastUpdatedTime).TotalSeconds }
        $o.progresso = [math]::Round([math]::Max(0.0, [math]::Min(1.0, $pos / $fim)), 3)
      }
      $chave = "$($s.SourceAppUserModelId)|$($p.Title)|$($p.Artist)"
      if ($chave -ne $ultima) { $ultima = $chave; $faltaCapa = 10; $o.capa = $null }
      if ($faltaCapa -gt 0) {   # a capa as vezes chega um pouco depois do titulo
        $faltaCapa--
        try {
          if ($p.Thumbnail) {
            $f = Wait-Op ($p.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
            $net = $abrirStream.Invoke($null, @($f))
            $mem = New-Object System.IO.MemoryStream
            $copia = $net.CopyToAsync($mem)
            if (-not $copia.Wait(1500)) { throw 'leitura da capa demorou demais' }
            $net.Dispose()
            if ($mem.Length -gt 0 -and $mem.Length -lt 3MB) { $o.capa = 'data:image/png;base64,' + [Convert]::ToBase64String($mem.ToArray()); $faltaCapa = 0 }
          }
        } catch { [Console]::Error.WriteLine("capa: $($_.Exception.Message)") }
      }
    } else { $ultima = ''; $o.capa = $null }
  } catch { [Console]::Error.WriteLine($_.Exception.Message) }
  [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress))
  try { $null = $linha.Wait(250) } catch {}
}
