# Le a bateria do mouse (receptor 2.4G do Darmoshark M3) e dos aparelhos Bluetooth. Imprime um JSON.
# No mouse so sao enviados dois pedidos de leitura (opcodes 3 e 6). Nenhuma configuracao e alterada.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -TypeDefinition @'
using System; using System.Diagnostics; using System.Runtime.InteropServices; using System.Threading;
using Microsoft.Win32.SafeHandles;
public static class M3 {
  [StructLayout(LayoutKind.Sequential)] public struct Caps {
    public ushort Usage, UsagePage, InLen, OutLen, FeatLen;
    [MarshalAs(UnmanagedType.ByValArray, SizeConst = 27)] public ushort[] Rest; }
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern SafeFileHandle CreateFile(string n, uint a, uint s, IntPtr sec, uint d, uint f, IntPtr t);
  [DllImport("hid.dll")] static extern bool HidD_GetPreparsedData(SafeFileHandle h, out IntPtr p);
  [DllImport("hid.dll")] static extern bool HidD_FreePreparsedData(IntPtr p);
  [DllImport("hid.dll")] static extern int HidP_GetCaps(IntPtr p, out Caps c);
  [DllImport("hid.dll")] static extern bool HidD_SetFeature(SafeFileHandle h, byte[] b, int n);
  [DllImport("hid.dll")] static extern bool HidD_GetFeature(SafeFileHandle h, byte[] b, int n);

  static byte[] Ask(SafeFileHandle h, int len, byte op) {
    var req = new byte[len]; req[0] = 0x51; req[1] = op;
    if (!HidD_SetFeature(h, req, len)) return null;
    var sw = Stopwatch.StartNew();
    while (sw.ElapsedMilliseconds < 600) {
      Thread.Sleep(20);
      var rep = new byte[len]; rep[0] = 0x51;
      if (HidD_GetFeature(h, rep, len) && rep[1] == op) return rep;
    }
    return null;
  }
  static int Id(byte[] b, int i) { return b[i] | (b[i + 1] << 8); }

  // -2 = esta nao e a interface certa; -1 = certa, mas sem resposta (mouse dormindo ou desligado)
  public static int Read(string path) {
    using (var h = CreateFile(path, 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
      if (h.IsInvalid) return -2;
      IntPtr pp; if (!HidD_GetPreparsedData(h, out pp)) return -2;
      Caps c; HidP_GetCaps(pp, out c); HidD_FreePreparsedData(pp);
      if (c.UsagePage != 0x008C || c.Usage != 1 || c.FeatLen < 21) return -2;
      for (int tentativa = 0; tentativa < 3; tentativa++) {
        var bond = Ask(h, c.FeatLen, 3);
        if (bond == null || Id(bond, 3) != 0x248A || Id(bond, 5) != 0xFF12 || bond[7] == 0) continue;
        var info = Ask(h, c.FeatLen, 6);
        if (info == null || info[2] != 1 || Id(info, 4) != 0x248A || Id(info, 6) != 0xFF12 || info[11] > 100) continue;
        return info[11];
      }
      return -1;
    }
  }
}
'@

$mouse = @{ presente = $false; nivel = $null }
foreach ($d in Get-PnpDevice -PresentOnly -Class HIDClass, Mouse, Keyboard -ErrorAction SilentlyContinue | Where-Object InstanceId -like 'HID\VID_248A&PID_FF30*') {
  $mouse.presente = $true
  $caminho = '\\?\' + $d.InstanceId.Replace('\', '#') + '#{4d1e55b2-f16f-11cf-88cb-001111000030}'
  $n = [M3]::Read($caminho)
  if ($n -ge 0) { $mouse.nivel = $n }
  if ($n -ne -2) { break }
}

$chaveBateria = '{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2'
$chaveConectado = '{83DA6326-97A6-4088-9453-A1923F573B29} 15'
# Sem -PresentOnly: com o fone desligado o Windows ainda guarda o ultimo valor.
$bt = @(Get-PnpDevice -Class System, Bluetooth -ErrorAction SilentlyContinue | Where-Object InstanceId -like 'BTH*')
# Tipo do aparelho: primeiro a categoria que o Windows da; se nao houver, a classe Bluetooth.
function Get-Tipo($id) {
  $cat = [string](Get-PnpDeviceProperty -InstanceId $id -KeyName 'DEVPKEY_DeviceContainer_Category' -ErrorAction SilentlyContinue).Data
  if ($cat -match 'Headset|Headphone|Speaker|Audio') { return 'fone' }
  if ($cat -match 'Keyboard') { return 'teclado' }
  if ($cat -match 'Mouse') { return 'mouse' }
  $cod = (Get-PnpDeviceProperty -InstanceId $id -KeyName 'DEVPKEY_Bluetooth_ClassOfDevice' -ErrorAction SilentlyContinue).Data
  if ($null -ne $cod) {
    $maior = ($cod -shr 8) -band 0x1F
    if ($maior -eq 4) { return 'fone' }
    if ($maior -eq 5) { switch (($cod -shr 6) -band 3) { 1 { return 'teclado' } 2 { return 'mouse' } 3 { return 'teclado' } } }
  }
  return 'outro'
}
$fones = @(foreach ($n in $bt) {
  $v = (Get-PnpDeviceProperty -InstanceId $n.InstanceId -KeyName $chaveBateria -ErrorAction SilentlyContinue).Data
  if ($null -eq $v) { continue }
  $nome = $n.FriendlyName -replace ' Hands-Free( AG)?$', ''
  $pai = $bt | Where-Object { $_.FriendlyName -eq $nome -and $_.InstanceId -like 'BTH*\DEV_*' } | Select-Object -First 1
  $con = if ($pai) { (Get-PnpDeviceProperty -InstanceId $pai.InstanceId -KeyName $chaveConectado -ErrorAction SilentlyContinue).Data }
  $id = if ($pai) { $pai.InstanceId } else { $n.InstanceId }
  @{ nome = $nome; nivel = [int]$v; conectado = [bool]($con -and $n.Present); tipo = (Get-Tipo $id) }
})

# Audio por USB (dongle 2.4G ou fio) nao informa bateria. Webcams tambem tem audio, entao ficam de fora.
$cameras = @(Get-PnpDevice -PresentOnly -Class Camera, Image -ErrorAction SilentlyContinue | ForEach-Object { if ($_.InstanceId -match 'VID_[0-9A-F]{4}&PID_[0-9A-F]{4}') { $Matches[0] } })
$audioUsb = @(Get-PnpDevice -PresentOnly -Class MEDIA -ErrorAction SilentlyContinue | Where-Object InstanceId -like 'USB\*' | Where-Object { $_.InstanceId -match 'VID_[0-9A-F]{4}&PID_[0-9A-F]{4}' -and $cameras -notcontains $Matches[0] }).Count -gt 0

@{ mouse = $mouse; fones = $fones; audioUsb = $audioUsb } | ConvertTo-Json -Compress -Depth 4
