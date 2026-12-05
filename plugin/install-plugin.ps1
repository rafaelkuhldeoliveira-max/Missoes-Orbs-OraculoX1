[CmdletBinding()]
param(
    [ValidateSet('gui', 'install', 'repair', 'uninstall', 'none')]
    [string]$Action = 'gui',
    [string[]]$Root,
    [string]$InstallDir,
    [switch]$NoRestart,
    [switch]$NoDiscordConfig,
    [switch]$SelfTest,
    [string]$Repo = 'rafaelkuhldeoliveira-max/Missoes-Orbs-OraculoX1',
    [string]$Branch = 'main',
    [string]$LicenseCode,
    [string]$DiscordId
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

$script:SelfPath = $null
try { $script:SelfPath = $MyInvocation.MyCommand.Path } catch { $script:SelfPath = $null }
$script:IsPiped = -not $script:SelfPath

$ScriptDir = $PSScriptRoot
if (-not $ScriptDir -and $script:SelfPath) {
    try { $ScriptDir = Split-Path -Parent $script:SelfPath } catch { $ScriptDir = $null }
}

$script:PluginSrc = $null
if ($ScriptDir) {
    if (Test-Path (Join-Path $ScriptDir 'renderer.js')) {
        $script:PluginSrc = $ScriptDir
    } elseif (Test-Path (Join-Path $ScriptDir 'plugin' | Join-Path -ChildPath 'renderer.js')) {
        $script:PluginSrc = Join-Path $ScriptDir 'plugin'
    }
}
$script:FromRepo = -not $script:PluginSrc

$Install     = if ($InstallDir) { $InstallDir } else { Join-Path $env:APPDATA 'DiscordUtils' }
$InjectFile  = Join-Path $Install 'inject.js'
$MarkerStart = '/* === DiscordUtils inject start === */'
$MarkerEnd   = '/* === DiscordUtils inject end === */'
$DevFlag     = 'DANGEROUS_ENABLE_DEVTOOLS_ONLY_ENABLE_IF_YOU_KNOW_WHAT_YOURE_DOING'
$DisblockUrl = 'https://allpurposemat.codeberg.page/Disblock-Origin/DisblockOrigin.theme.css'
$LicenseApi  = 'https://painel-acessos-site-monitoramento.vercel.app/api/licenses/validate'
$LicenseDir  = Join-Path $env:LOCALAPPDATA 'OraculoX'
$LicenseFile = Join-Path $LicenseDir 'license-device.id'
$LicenseCodePattern = '^(?=(?:\D*\d){4}\D*$)(?=(?:[^a-z]*[a-z]){4}[^a-z]*$)[a-z0-9]{8}$'
$DiscordIdPattern = '^\d{17,20}$'
$GitHubApiBase = 'https://api.github.com/repos'
$script:GuiMode = $false
$script:LicenseCode = $LicenseCode
$script:DiscordId = $DiscordId
$script:RemoteCommitSha = $null


Add-Type -Namespace DiscordUtils -Name NativeConsole -MemberDefinition @'
[DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();
[DllImport("kernel32.dll")] public static extern bool FreeConsole();
[DllImport("kernel32.dll")] public static extern uint GetConsoleProcessList(uint[] buffer, uint count);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
'@

function Get-LicenseDeviceId {
    if (Test-Path -LiteralPath $LicenseFile) {
        $saved = ([string](Get-Content -LiteralPath $LicenseFile -Raw -ErrorAction SilentlyContinue)).Trim()
        if ($saved -match '^[0-9a-fA-F-]{36}$') { return $saved.ToLowerInvariant() }
    }
    New-Item -ItemType Directory -Force -Path $LicenseDir | Out-Null
    $id = [guid]::NewGuid().ToString('D')
    Set-Content -LiteralPath $LicenseFile -Value $id -Encoding ASCII -Force
    return $id
}

function Get-LicenseCode {
    if ($script:GuiMode) {
        if (-not $script:InstallerUi) { throw 'Menu de instalacao indisponivel.' }
        return $script:InstallerUi.KeyBox.Text.Trim().ToLowerInvariant()
    }
    return ([string](Read-Host 'Digite a chave de acesso (4 letras e 4 numeros)')).Trim().ToLowerInvariant()
}

function Get-DiscordId {
    if ($script:GuiMode) {
        if (-not $script:InstallerUi) { throw 'Menu de instalacao indisponivel.' }
        return $script:InstallerUi.DiscordBox.Text.Trim()
    }
    return ([string](Read-Host 'Digite o Discord ID vinculado a chave')).Trim()
}

function Ensure-License([string]$operation) {
    $code = $script:LicenseCode
    if ([string]::IsNullOrWhiteSpace($code)) { $code = Get-LicenseCode }
    if ([string]::IsNullOrWhiteSpace($code)) {
        if ($script:GuiMode) { Write-Log 'Operacao cancelada: nenhuma chave foi informada.' 'warn'; return $false }
        throw 'Operacao cancelada: nenhuma chave foi informada.'
    }
    if ($code -notmatch $LicenseCodePattern) {
        if ($script:GuiMode) { Write-Log 'Chave invalida: use exatamente 4 letras e 4 numeros.' 'err'; return $false }
        throw 'Chave invalida: use exatamente 4 letras e 4 numeros.'
    }

    $discordId = $script:DiscordId
    if ([string]::IsNullOrWhiteSpace($discordId)) { $discordId = Get-DiscordId }
    if ([string]::IsNullOrWhiteSpace($discordId) -or $discordId -notmatch $DiscordIdPattern) {
        if ($script:GuiMode) { Write-Log 'Discord ID invalido: use o ID numerico de 17 a 20 digitos.' 'err'; return $false }
        throw 'Discord ID invalido: use o ID numerico de 17 a 20 digitos.'
    }

    $payload = @{ code = $code; deviceId = (Get-LicenseDeviceId); discordId = $discordId } | ConvertTo-Json -Compress
    try {
        $answer = Invoke-RestMethod -UseBasicParsing -Method Post -Uri $LicenseApi `
            -ContentType 'application/json' -Body $payload -TimeoutSec 20 -ErrorAction Stop
        $expires = [DateTimeOffset]::Parse([string]$answer.expiresAt)
        if ($answer.active -ne $true -or $expires -le [DateTimeOffset]::UtcNow -or [string]::IsNullOrWhiteSpace([string]$answer.sessionToken)) {
            throw 'A chave foi recusada ou esta vencida.'
        }
        $script:LicenseCode = $code
        $script:DiscordId = $discordId
        Write-Log ("Chave validada para $operation; expira em " + $expires.ToLocalTime().ToString('dd/MM/yyyy HH:mm')) 'ok'
        return $true
    } catch {
        $message = $_.ErrorDetails.Message
        if ([string]::IsNullOrWhiteSpace($message)) { $message = $_.Exception.Message }
        if ($script:GuiMode) { Write-Log ("Falha na validacao da chave: " + $message) 'err'; return $false }
        throw ("Falha na validacao da chave: " + $message)
    }
}

function Get-RemoteCommitSha {
    if (-not $script:FromRepo) { return $null }
    if ($script:RemoteCommitSha) { return $script:RemoteCommitSha }
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
        $headers = @{ 'User-Agent' = 'OraculoX-Installer' }
        $uri = "$GitHubApiBase/$Repo/commits/$Branch"
        $commit = Invoke-RestMethod -UseBasicParsing -Headers $headers -Uri $uri -TimeoutSec 8 -ErrorAction Stop
        if ($commit.sha -match '^[0-9a-fA-F]{40}$') { $script:RemoteCommitSha = $commit.sha.ToLowerInvariant() }
    } catch { }
    return $script:RemoteCommitSha
}

function Get-InstalledCommitSha {
    $file = Join-Path $Install 'settings.json'
    if (-not (Test-Path -LiteralPath $file)) { return $null }
    try {
        $cfg = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
        if ($cfg.sourceCommit -match '^[0-9a-fA-F]{40}$') { return $cfg.sourceCommit.ToLowerInvariant() }
    } catch { }
    return $null
}

function Get-UpdateNotice {
    $remote = Get-RemoteCommitSha
    $local = Get-InstalledCommitSha
    if ($remote -and $local -and $remote -ne $local) {
        return ('Atualizacao disponivel: ' + $remote.Substring(0, 7) + '. Clique em Instalar / Atualizar.')
    }
    return $null
}

function Start-DedicatedGui {
    $dir = Join-Path $env:TEMP 'DiscordUtils-boot'
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $self = Join-Path $dir 'install-plugin.ps1'
    try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }
    try {
        $downloadRef = Get-RemoteCommitSha
        if (-not $downloadRef) { $downloadRef = $Branch }
        $cacheKey = [DateTime]::UtcNow.Ticks
        Invoke-WebRequest -UseBasicParsing -OutFile $self -Uri "https://raw.githubusercontent.com/$Repo/$downloadRef/plugin/install-plugin.ps1?nocache=$cacheKey"
    } catch {
        Write-Host "  Nao consegui baixar o instalador de $Repo ($Branch):" -ForegroundColor Red
        Write-Host "  $($_.Exception.Message)" -ForegroundColor DarkGray
        return
    }
    Start-Process powershell -WindowStyle Hidden -ArgumentList @(
        '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', "`"$self`"",
        '-Action', 'gui', '-Repo', $Repo, '-Branch', $Branch
    )
    Write-Host ''
        Write-Host '  Abrindo o OraculoX...' -ForegroundColor Red
    Write-Host '  Use a janela para instalar.' -ForegroundColor DarkGray
    Write-Host ''
}

function Hide-Console {
    if ($script:IsPiped) { return }
    try {
        $h = [DiscordUtils.NativeConsole]::GetConsoleWindow()
        $buf = New-Object uint32[] 8
        $n = [DiscordUtils.NativeConsole]::GetConsoleProcessList($buf, 8)
        if ($h -ne [IntPtr]::Zero -and $n -le 1) {
            [void][DiscordUtils.NativeConsole]::ShowWindow($h, 0)
        }
        [void][DiscordUtils.NativeConsole]::FreeConsole()
    } catch { }
}

$script:LogSink = { param($m, $k)
    $color = switch ($k) { 'ok' { 'Green' } 'warn' { 'Yellow' } 'err' { 'Red' } default { 'Cyan' } }
    Write-Host "  $m" -ForegroundColor $color
}
function Write-Log([string]$m, [string]$k = 'info') { & $script:LogSink $m $k }

function Write-StatusLine {
    $st = Get-PatchStatus
    if (-not $st.Installed) { Write-Log 'Status: nao instalado' 'warn' }
    elseif ($st.Active) { Write-Log 'Status: instalado e ativo' 'ok' }
    else { Write-Log 'Status: instalado - rode Reparar' 'warn' }
}

function Get-DiscordRoots {
    if ($Root) { return , @($Root | Where-Object { Test-Path $_ }) }
    $out = @()
    foreach ($n in @('Discord', 'DiscordCanary', 'DiscordPTB')) {
        $p = Join-Path $env:LOCALAPPDATA $n
        if (Test-Path $p) { $out += $p }
    }
    return , $out
}

function Get-CoreTargets {
    $targets = @()
    foreach ($root in (Get-DiscordRoots)) {
        $apps = Get-ChildItem -Path $root -Directory -Filter 'app-*' -ErrorAction SilentlyContinue | Sort-Object Name -Descending
        foreach ($app in $apps) {
            $modules = Join-Path $app.FullName 'modules'
            if (-not (Test-Path $modules)) { continue }
            $core = Get-ChildItem -Path $modules -Directory -Filter 'discord_desktop_core-*' -ErrorAction SilentlyContinue |
                    Sort-Object Name -Descending | Select-Object -First 1
            if (-not $core) { continue }
            $idx = Join-Path $core.FullName 'discord_desktop_core\index.js'
            if (Test-Path $idx) {
                $targets += [pscustomobject]@{ Index = $idx; AppDir = $app.FullName; Root = $root }
            }
        }
    }
    return , $targets
}

function Find-DiscordExe {
    foreach ($root in (Get-DiscordRoots)) {
        $apps = Get-ChildItem -Path $root -Directory -Filter 'app-*' -ErrorAction SilentlyContinue | Sort-Object Name -Descending
        foreach ($app in $apps) {
            foreach ($n in @('Discord.exe', 'DiscordCanary.exe', 'DiscordPTB.exe')) {
                $exe = Join-Path $app.FullName $n
                if (Test-Path $exe) { return $exe }
            }
        }
    }
    return $null
}

function Get-PatchStatus {
    $script:AllTargets = Get-CoreTargets
    $active = $true
    $seen = $false
    foreach ($root in (Get-DiscordRoots)) {
        $newest = Get-ChildItem -Path $root -Directory -Filter 'app-*' -ErrorAction SilentlyContinue |
                  Sort-Object Name -Descending | Select-Object -First 1
        if (-not $newest) { continue }
        $idx = ($script:AllTargets | Where-Object { $_.AppDir -eq $newest.FullName } | Select-Object -First 1)
        if (-not $idx) { continue }
        $seen = $true
        try { if (-not ([System.IO.File]::ReadAllText($idx.Index).Contains($MarkerStart))) { $active = $false } }
        catch { $active = $false }
    }
    return [pscustomobject]@{ Active = ($seen -and $active); Installed = (Test-Path $InjectFile) }
}

function Stop-Discord {
    if ($NoRestart) { return }
    $found = $false
    foreach ($n in @('Discord', 'DiscordCanary', 'DiscordPTB')) {
        Get-Process -Name $n -ErrorAction SilentlyContinue | ForEach-Object {
            $found = $true
            try { $_ | Stop-Process -Force -ErrorAction SilentlyContinue } catch { }
        }
    }
    if ($found) { Start-Sleep -Seconds 2; Write-Log 'Discord fechado' }
}

function Start-Discord {
    if ($NoRestart) { return }
    $exe = Find-DiscordExe
    if ($exe) { Start-Process -FilePath $exe; Write-Log 'Discord reiniciado' 'ok'; return }
    foreach ($root in (Get-DiscordRoots)) {
        $upd = Join-Path $root 'Update.exe'
        if (Test-Path $upd) { Start-Process -FilePath $upd -ArgumentList '--processStart', 'Discord.exe'; Write-Log 'Discord reiniciado' 'ok'; return }
    }
    Write-Log 'Abra o Discord manualmente.' 'warn'
}

function Get-PluginFromRepo {
    $dir = Join-Path $env:TEMP 'DiscordUtils-src'
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }
    $ProgressPreference = 'SilentlyContinue'
    [void](Get-RemoteCommitSha)
    $base = "https://raw.githubusercontent.com/$Repo/$Branch/plugin"
    foreach ($f in @('inject.js', 'renderer.js')) {
        Write-Log "Baixando $f do GitHub..."
        try {
            Invoke-WebRequest -Uri "$base/$f" -OutFile (Join-Path $dir $f) -UseBasicParsing
        } catch {
            throw "Nao consegui baixar $f de $Repo ($Branch): $($_.Exception.Message)"
        }
    }
    Write-Log 'Plugin baixado' 'ok'
    return $dir
}

function Resolve-PluginSrc {
    if ($script:PluginSrc) { return $script:PluginSrc }
    $script:PluginSrc = Get-PluginFromRepo
    $script:FromRepo = $true
    return $script:PluginSrc
}

function Copy-PluginFiles {
    $src = Resolve-PluginSrc
    if (-not (Test-Path (Join-Path $src 'inject.js')) -or -not (Test-Path (Join-Path $src 'renderer.js'))) {
        throw "Nao achei inject.js e renderer.js em: $src"
    }
    New-Item -ItemType Directory -Force -Path $Install | Out-Null
    Copy-Item -LiteralPath (Join-Path $src 'inject.js')   -Destination $InjectFile -Force
    Copy-Item -LiteralPath (Join-Path $src 'renderer.js') -Destination (Join-Path $Install 'renderer.js') -Force
    Write-Log 'Arquivos do plugin copiados' 'ok'
}

function Get-DisblockCss {
    $file = Join-Path $Install 'disblock.css'
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        $ProgressPreference = 'SilentlyContinue'
        Invoke-WebRequest -Uri $DisblockUrl -OutFile $file -UseBasicParsing
        Write-Log 'Tema Disblock Origin baixado' 'ok'
    } catch {
        Write-Log 'Disblock nao baixou agora (o plugin tenta de novo ao abrir)' 'warn'
    }
}

function Sync-PluginSettings {
    $file = Join-Path $Install 'settings.json'
    $cfg = $null
    if (Test-Path $file) { try { $cfg = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json } catch { $cfg = $null } }
    if ($null -eq $cfg) { $cfg = [pscustomobject]@{} }

    $cfg | Add-Member -NotePropertyName 'devtools' -NotePropertyValue $true -Force
    if ($script:FromRepo) {
        $cfg | Add-Member -NotePropertyName 'repo' -NotePropertyValue $Repo -Force
        $cfg | Add-Member -NotePropertyName 'branch' -NotePropertyValue $Branch -Force
        $cfg.PSObject.Properties.Remove('sourceDir')
    } else {
        $cfg | Add-Member -NotePropertyName 'sourceDir' -NotePropertyValue $script:PluginSrc -Force
        $cfg.PSObject.Properties.Remove('repo')
        $cfg.PSObject.Properties.Remove('branch')
    }
    if (-not ($cfg.PSObject.Properties.Name -contains 'autoUpdate')) {
        $cfg | Add-Member -NotePropertyName 'autoUpdate' -NotePropertyValue $true -Force
    }
    $cfg | Add-Member -NotePropertyName 'autoPatch' -NotePropertyValue $true -Force
    if ($script:FromRepo -and $script:RemoteCommitSha) {
        $cfg | Add-Member -NotePropertyName 'sourceCommit' -NotePropertyValue $script:RemoteCommitSha -Force
    }

    [System.IO.File]::WriteAllText($file, ($cfg | ConvertTo-Json -Depth 10))
    return [bool]$cfg.devtools
}

function Sync-DiscordDevToolsFlag([bool]$want) {
    if ($NoDiscordConfig) { return }
    foreach ($dir in @('discord', 'discordcanary', 'discordptb')) {
        $file = Join-Path $env:APPDATA (Join-Path $dir 'settings.json')
        if (-not (Test-Path $file)) { continue }
        try { $json = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json } catch { $json = $null }
        if ($null -eq $json) { $json = [pscustomobject]@{} }
        if ($json.PSObject.Properties.Name -contains $DevFlag) { $json.$DevFlag = $want }
        else { $json | Add-Member -NotePropertyName $DevFlag -NotePropertyValue $want -Force }
        [System.IO.File]::WriteAllText($file, ($json | ConvertTo-Json -Depth 20))
    }
}

function Add-CorePatch {
    $targets = Get-CoreTargets
    if ($targets.Count -eq 0) { throw 'Nao achei discord_desktop_core\index.js. Abra o Discord uma vez, feche e tente de novo.' }
    $escaped = $InjectFile.Replace('\', '\\').Replace("'", "\'")
    $block = "$MarkerStart`r`ntry { require('$escaped'); } catch (e) { console.error('[DiscordUtils] inject failed', e); }`r`n$MarkerEnd"
    foreach ($t in $targets) {
        $raw = [System.IO.File]::ReadAllText($t.Index)
        if ($raw.Contains($MarkerStart)) {
            $pattern = [regex]::Escape($MarkerStart) + '[\s\S]*?' + [regex]::Escape($MarkerEnd)
            $raw = [regex]::Replace($raw, $pattern, $block)
        } else {
            $bak = $t.Index + '.discordutils.bak'
            if (-not (Test-Path $bak)) { Copy-Item -LiteralPath $t.Index -Destination $bak -Force }
            $raw = $block + "`r`n" + $raw
        }
        [System.IO.File]::WriteAllText($t.Index, $raw)
        Write-Log ("Patch aplicado: " + (Split-Path -Leaf $t.AppDir))
    }
    return $targets.Count
}

function Remove-CorePatch {
    $n = 0
    foreach ($t in (Get-CoreTargets)) {
        $bak = $t.Index + '.discordutils.bak'
        if (Test-Path $bak) {
            Copy-Item -LiteralPath $bak -Destination $t.Index -Force
            Remove-Item -LiteralPath $bak -Force -ErrorAction SilentlyContinue
            $n++
        } else {
            $raw = [System.IO.File]::ReadAllText($t.Index)
            if ($raw.Contains($MarkerStart)) {
                $pattern = [regex]::Escape($MarkerStart) + '[\s\S]*?' + [regex]::Escape($MarkerEnd) + '\r?\n?'
                [System.IO.File]::WriteAllText($t.Index, [regex]::Replace($raw, $pattern, ''))
                $n++
            }
        }
        Write-Log ("Restaurado: " + (Split-Path -Leaf $t.AppDir))
    }
    return $n
}

function Invoke-Install {
    $notice = Get-UpdateNotice
    if ($notice) { Write-Log $notice 'warn' }
    if (-not (Ensure-License 'instalacao')) { return }
    Write-Log 'Instalando OraculoX...'
    Copy-PluginFiles
    Get-DisblockCss
    $dev = Sync-PluginSettings
    Sync-DiscordDevToolsFlag $dev
    Stop-Discord
    $n = Add-CorePatch
    Write-Log "Plugin injetado em $n versao(oes) do Discord" 'ok'
    Start-Discord
    Write-StatusLine
    Write-Log 'Pronto. Procure "OraculoX" na barra lateral.' 'ok'
    Write-Log 'A partir de agora ele se reinstala sozinho quando o Discord atualizar.' 'ok'
}

function Invoke-Repair {
    if (-not (Ensure-License 'reparo')) { return }
    Write-Log 'Reparando instalacao...'
    Copy-PluginFiles
    Get-DisblockCss
    $dev = Sync-PluginSettings
    Sync-DiscordDevToolsFlag $dev
    $n = Add-CorePatch
    Write-Log "Patch reaplicado em $n versao(oes)" 'ok'
    Write-StatusLine
    Write-Log 'Reinicie o Discord (ou de Ctrl+R) para carregar.' 'ok'
}

function Invoke-Uninstall {
    Write-Log 'Removendo OraculoX...'
    Stop-Discord
    $n = Remove-CorePatch
    if (Test-Path $Install) {
        Remove-Item -LiteralPath $Install -Recurse -Force -ErrorAction SilentlyContinue
        Write-Log 'Pasta do plugin removida' 'ok'
    }
    Write-Log "Patch removido de $n versao(oes)" 'ok'
    Write-Log 'O Discord volta ao normal. O inspecionar continua liberado nas configuracoes dele.' 'warn'
}

function New-RoundPath([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $r * 2
    if ($d -gt $w) { $d = $w }
    if ($d -gt $h) { $d = $h }
    if ($d -le 0) { $p.AddRectangle((New-Object System.Drawing.RectangleF($x, $y, $w, $h))); return $p }
    $p.AddArc($x, $y, $d, $d, 180, 90)
    $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $p.CloseFigure()
    return $p
}

function Split-LogLine([string]$text, [int]$cols) {

    if ($cols -lt 8) { return , @($text) }
    if ([string]::IsNullOrEmpty($text)) { return , @('') }
    $out = New-Object System.Collections.ArrayList
    $line = ''
    foreach ($word in ($text -split ' ')) {
        $w = $word

        while ($w.Length -gt $cols) {
            if ($line.Length -gt 0) { [void]$out.Add($line); $line = '' }
            [void]$out.Add($w.Substring(0, $cols))
            $w = $w.Substring($cols)
        }
        if ($line.Length -eq 0) { $line = $w }
        elseif (($line.Length + 1 + $w.Length) -le $cols) { $line = "$line $w" }
        else { [void]$out.Add($line); $line = $w }
    }
    [void]$out.Add($line)
    return , $out.ToArray()
}

function Set-DoubleBuffered($ctl) {
    try {
        $prop = [System.Windows.Forms.Control].GetProperty('DoubleBuffered',
            [System.Reflection.BindingFlags]'Instance,NonPublic')
        $prop.SetValue($ctl, $true, $null)
    } catch { }
}

function New-InstallerLabel($parent, [string]$text, [int]$x, [int]$y, [int]$width, [int]$height, [float]$size = 9, [string]$color = '#969BA9', [bool]$bold = $false) {
    $label = New-Object System.Windows.Forms.Label
    $label.Text = $text
    $label.SetBounds($x, $y, $width, $height)
    $label.ForeColor = [System.Drawing.ColorTranslator]::FromHtml($color)
    $style = if ($bold) { [System.Drawing.FontStyle]::Bold } else { [System.Drawing.FontStyle]::Regular }
    $label.Font = New-Object System.Drawing.Font('Segoe UI', $size, $style)
    $parent.Controls.Add($label)
    return $label
}

function New-InstallerButton($parent, [string]$text, [int]$x, [int]$y, [int]$width, [string]$fill, [string]$foreground = '#F4F5F7') {
    $button = New-Object System.Windows.Forms.Button
    $button.Text = $text
    $button.SetBounds($x, $y, $width, 42)
    $button.FlatStyle = 'Flat'
    $button.FlatAppearance.BorderSize = 0
    $button.BackColor = [System.Drawing.ColorTranslator]::FromHtml($fill)
    $button.ForeColor = [System.Drawing.ColorTranslator]::FromHtml($foreground)
    $button.Font = New-Object System.Drawing.Font('Segoe UI', 9, ([System.Drawing.FontStyle]::Bold))
    $button.Cursor = [System.Windows.Forms.Cursors]::Hand
    $button.UseVisualStyleBackColor = $false
    $parent.Controls.Add($button)
    return $button
}

function Update-InstallerStatus {
    $ui = $script:InstallerUi
    if (-not $ui -or $ui.Form.IsDisposed) { return }
    $state = Get-PatchStatus
    if (-not $state.Installed) {
        $ui.Status.Text = 'PRONTO PARA INSTALAR'
        $ui.Status.ForeColor = [System.Drawing.ColorTranslator]::FromHtml('#969BA9')
    } elseif ($state.Active) {
        $ui.Status.Text = 'INSTALADO E ATIVO'
        $ui.Status.ForeColor = [System.Drawing.ColorTranslator]::FromHtml('#76D5A8')
    } else {
        $ui.Status.Text = 'INSTALADO - REPARO DISPONIVEL'
        $ui.Status.ForeColor = [System.Drawing.ColorTranslator]::FromHtml('#F2B879')
    }
}

function Invoke-InstallerOperation([string]$operation) {
    $ui = $script:InstallerUi
    if (-not $ui -or $ui.Busy) { return }
    if ($operation -eq 'uninstall') {
        $answer = [System.Windows.Forms.MessageBox]::Show($ui.Form,
            'Remover o OraculoX e restaurar o Discord?', 'OraculoX - Desinstalar',
            [System.Windows.Forms.MessageBoxButtons]::YesNo, [System.Windows.Forms.MessageBoxIcon]::Question)
        if ($answer -ne [System.Windows.Forms.DialogResult]::Yes) { return }
    }
    $script:LicenseCode = $ui.KeyBox.Text.Trim().ToLowerInvariant()
    $script:DiscordId = $ui.DiscordBox.Text.Trim()
    $ui.Busy = $true
    $ui.Progress.Style = 'Marquee'
    $ui.State.Text = 'Processando...'
    foreach ($button in $ui.Buttons) { $button.Enabled = $false }
    $ui.KeyBox.Enabled = $false
    $ui.DiscordBox.Enabled = $false
    try {
        switch ($operation) {
            'install' { Invoke-Install }
            'repair' { Invoke-Repair }
            'uninstall' { Invoke-Uninstall }
            default { throw 'Operacao desconhecida.' }
        }
        $ui.State.Text = 'Consulte o resultado abaixo.'
    } catch {
        Write-Log ('Erro: ' + $_.Exception.Message) 'err'
        $ui.State.Text = 'Nao foi possivel concluir. Veja os detalhes.'
    } finally {
        $ui.Busy = $false
        $ui.Progress.Style = 'Blocks'
        $ui.Progress.Value = 0
        foreach ($button in $ui.Buttons) { $button.Enabled = $true }
        $ui.KeyBox.Enabled = $true
        $ui.DiscordBox.Enabled = $true
        Update-InstallerStatus
    }
}

function Show-Gui {
    $script:GuiMode = $true
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    [System.Windows.Forms.Application]::EnableVisualStyles()
    $form = New-Object System.Windows.Forms.Form
    $form.Text = 'OraculoX - Instalador'
    $form.ClientSize = New-Object System.Drawing.Size(880, 640)
    $form.StartPosition = 'CenterScreen'
    $form.FormBorderStyle = 'FixedSingle'
    $form.MaximizeBox = $false
    $form.BackColor = [System.Drawing.ColorTranslator]::FromHtml('#0B0C10')
    $form.ForeColor = [System.Drawing.ColorTranslator]::FromHtml('#F4F5F7')
    $form.Font = New-Object System.Drawing.Font('Segoe UI', 9)
    $form.AutoScaleMode = 'Dpi'
    Set-DoubleBuffered $form
    $rail = New-Object System.Windows.Forms.Panel
    $rail.SetBounds(0, 0, 238, 640)
    $rail.BackColor = [System.Drawing.ColorTranslator]::FromHtml('#111217')
    $form.Controls.Add($rail)
    $accent = New-Object System.Windows.Forms.Panel
    $accent.SetBounds(0, 0, 5, 640)
    $accent.BackColor = [System.Drawing.ColorTranslator]::FromHtml('#F04452')
    $rail.Controls.Add($accent)
    [void](New-InstallerLabel $rail 'Oraculo' 24 30 155 42 25 '#F4F5F7' $true)
    [void](New-InstallerLabel $rail 'X' 149 30 45 42 25 '#F04452' $true)
    [void](New-InstallerLabel $rail 'CENTRAL DE INSTALACAO' 27 81 200 20 8 '#777E90' $true)
    [void](New-InstallerLabel $rail 'Seu painel.' 26 145 200 43 23 '#F4F5F7' $true)
    [void](New-InstallerLabel $rail 'Seu controle.' 26 188 206 43 21 '#F04452' $true)
    [void](New-InstallerLabel $rail 'Instale e gerencie o OraculoX com tudo em um so lugar.' 28 249 184 65 10 '#969BA9')
    [void](New-InstallerLabel $rail '01   INFORME SEU ACESSO' 28 361 195 25 8 '#B3BAC8' $true)
    [void](New-InstallerLabel $rail '02   ESCOLHA A OPERACAO' 28 400 195 25 8 '#B3BAC8' $true)
    [void](New-InstallerLabel $rail '03   ACOMPANHE O STATUS' 28 439 195 25 8 '#B3BAC8' $true)
    [void](New-InstallerLabel $rail 'WINDOWS / DISCORD' 28 580 195 22 8 '#666F81')
    [void](New-InstallerLabel $form 'Configure seu OraculoX' 270 26 580 38 21 '#F4F5F7' $true)
    [void](New-InstallerLabel $form 'Insira sua chave e escolha como deseja continuar.' 272 71 565 24 10)
    $status = New-InstallerLabel $form 'VERIFICANDO INSTALACAO...' 272 108 565 24 8 '#76D5A8' $true
    $access = New-Object System.Windows.Forms.Panel
    $access.SetBounds(272, 145, 576, 126)
    $access.BackColor = [System.Drawing.ColorTranslator]::FromHtml('#15171E')
    $form.Controls.Add($access)
    [void](New-InstallerLabel $access 'SEU ACESSO' 18 12 520 20 8 '#D1D5DF' $true)
    [void](New-InstallerLabel $access 'Chave de acesso' 18 42 235 20 9)
    [void](New-InstallerLabel $access 'Discord ID vinculado' 278 42 280 20 9)
    $keyBox = New-Object System.Windows.Forms.TextBox
    $keyBox.Name = 'AccessKey'
    $keyBox.AccessibleName = 'Chave de acesso'
    $keyBox.SetBounds(18, 67, 242, 29)
    $keyBox.Font = New-Object System.Drawing.Font('Segoe UI', 12)
    $keyBox.BackColor = [System.Drawing.ColorTranslator]::FromHtml('#22252F')
    $keyBox.ForeColor = [System.Drawing.Color]::White
    $keyBox.BorderStyle = 'FixedSingle'
    $keyBox.UseSystemPasswordChar = $true
    $keyBox.MaxLength = 8
    $access.Controls.Add($keyBox)
    $discordBox = New-Object System.Windows.Forms.TextBox
    $discordBox.Name = 'DiscordId'
    $discordBox.AccessibleName = 'Discord ID vinculado'
    $discordBox.SetBounds(278, 67, 278, 29)
    $discordBox.Font = $keyBox.Font
    $discordBox.BackColor = $keyBox.BackColor
    $discordBox.ForeColor = $keyBox.ForeColor
    $discordBox.BorderStyle = 'FixedSingle'
    $discordBox.MaxLength = 20
    $access.Controls.Add($discordBox)
    $installButton = New-InstallerButton $form 'Instalar / Atualizar' 272 290 242 '#F04452'
    $repairButton = New-InstallerButton $form 'Reparar' 526 290 154 '#262A36'
    $removeButton = New-InstallerButton $form 'Remover' 692 290 156 '#251B24' '#F4A1A8'
    $installButton.Add_Click({ Invoke-InstallerOperation 'install' })
    $repairButton.Add_Click({ Invoke-InstallerOperation 'repair' })
    $removeButton.Add_Click({ Invoke-InstallerOperation 'uninstall' })
    $state = New-InstallerLabel $form 'Aguardando sua escolha.' 272 350 576 22 9
    $progress = New-Object System.Windows.Forms.ProgressBar
    $progress.SetBounds(272, 379, 576, 4)
    $progress.MarqueeAnimationSpeed = 25
    $form.Controls.Add($progress)
    [void](New-InstallerLabel $form 'REGISTRO DE ATIVIDADE' 272 402 576 20 8 '#777E90' $true)
    $logBox = New-Object System.Windows.Forms.RichTextBox
    $logBox.SetBounds(272, 431, 576, 155)
    $logBox.BackColor = [System.Drawing.ColorTranslator]::FromHtml('#101116')
    $logBox.ForeColor = [System.Drawing.ColorTranslator]::FromHtml('#969BA9')
    $logBox.Font = New-Object System.Drawing.Font('Consolas', 9)
    $logBox.BorderStyle = 'None'
    $logBox.ReadOnly = $true
    $logBox.DetectUrls = $false
    $logBox.AccessibleName = 'Registro de atividade'
    $logBox.TabStop = $false
    $form.Controls.Add($logBox)
    [void](New-InstallerLabel $form 'Chave e Discord ID sao validados antes de instalar ou reparar.' 272 604 576 22 8 '#686F80')
    $script:InstallerUi = [pscustomobject]@{
        Form = $form; KeyBox = $keyBox; DiscordBox = $discordBox
        Status = $status; State = $state; Log = $logBox; Progress = $progress
        Buttons = @($installButton, $repairButton, $removeButton); Busy = $false
    }
    $previousSink = $script:LogSink
    $script:LogSink = {
        param($message, $kind)
        $ui = $script:InstallerUi
        if (-not $ui -or $ui.Log.IsDisposed) { return }
        $color = switch ($kind) {
            'ok' { '#76D5A8' }
            'warn' { '#F2B879' }
            'err' { '#FF858F' }
            default { '#969BA9' }
        }
        $ui.Log.SelectionStart = $ui.Log.TextLength
        $ui.Log.SelectionLength = 0
        $ui.Log.SelectionColor = [System.Drawing.ColorTranslator]::FromHtml($color)
        $ui.Log.AppendText(('[' + (Get-Date -Format 'HH:mm:ss') + '] ' + [string]$message + [Environment]::NewLine))
        $ui.Log.ScrollToCaret()
        $ui.Log.Refresh()
    }
    $form.Add_FormClosing({
        param($sender, $eventArgs)
        if ($script:InstallerUi.Busy) { $eventArgs.Cancel = $true }
    })
    $form.Add_Shown({
        param($sender, $eventArgs)
        try {
            Update-InstallerStatus
            $script:InstallerUi.KeyBox.Focus() | Out-Null
            Write-Log 'Informe a chave de 4 letras + 4 numeros e seu Discord ID.'
            Write-Log 'Instalar / Atualizar: fecha e reinicia o Discord.'
            Write-Log 'Reparar: reaplica a instalacao. Remover: restaura o cliente.'
            if ($SelfTest) {
                # UI-only test: no installation or changes to Discord.
                $script:InstallerUi.KeyBox.Text = ''
                $script:InstallerUi.Buttons[0].PerformClick()
                if ($script:InstallerUi.Log.Text -notmatch 'nenhuma chave') { throw 'Chave vazia nao foi recusada.' }
                $script:InstallerUi.KeyBox.Text = 'bad'
                $script:InstallerUi.Buttons[0].PerformClick()
                if ($script:InstallerUi.Log.Text -notmatch 'Chave invalida') { throw 'Chave invalida nao foi recusada.' }
                if ($script:InstallerUi.Busy) { throw 'Botoes permaneceram bloqueados.' }
                Write-Host 'UI_VALIDATION_OK empty_key invalid_key buttons_restored'
                $script:InstallerUi.KeyBox.Text = 'test1234'
                $script:InstallerUi.DiscordBox.Text = '123456789012345678'
                if ($script:InstallerUi.KeyBox.Text -ne 'test1234') { throw 'Campo de chave indisponivel.' }
                if ($script:InstallerUi.DiscordBox.Text.Length -ne 18) { throw 'Campo de Discord ID indisponivel.' }
                $image = New-Object System.Drawing.Bitmap($sender.Width, $sender.Height)
                try {
                    $sender.DrawToBitmap($image, (New-Object System.Drawing.Rectangle(0, 0, $sender.Width, $sender.Height)))
                    $preview = Join-Path $env:TEMP 'OraculoX-installer-preview.png'
                    $image.Save($preview, [System.Drawing.Imaging.ImageFormat]::Png)
                    Write-Host ('UI_SMOKE_OK ' + $preview)
                } finally { $image.Dispose() }
                $sender.Close()
            }
        } catch {
            Write-Log ('Erro ao iniciar o menu: ' + $_.Exception.Message) 'err'
            if ($SelfTest) { Write-Host ('UI_SMOKE_FAILED ' + $_.Exception.Message); $sender.Close() }
        }
    })
    try { [void]$form.ShowDialog() }
    finally {
        $script:LogSink = $previousSink
        $script:InstallerUi = $null
        $form.Dispose()
    }
}

switch ($Action) {
    'gui' {
        
        if ($script:IsPiped -and -not $SelfTest) { Start-DedicatedGui; return }
        if (-not $SelfTest) { Hide-Console }
        try {
            Show-Gui
        } catch {

            try {
                Add-Type -AssemblyName System.Windows.Forms
                [void][System.Windows.Forms.MessageBox]::Show(
                    $_.Exception.Message, 'OraculoX - Instalador',
                    [System.Windows.Forms.MessageBoxButtons]::OK,
                    [System.Windows.Forms.MessageBoxIcon]::Error)
            } catch { }
        }
    }
    'install'   { Invoke-Install }
    'repair'    { Invoke-Repair }
    'uninstall' { Invoke-Uninstall }
    'none'      { }   
}

