[CmdletBinding()]
param()
$script:UpdateConfig = @{
    Api = 'https://painel-acessos-site-monitoramento.vercel.app/api/licenses/validate-installed'
    MainRepo = 'rafaelkuhldeoliveira-max/discord-utis-mod-'
    OrbsRepo = 'rafaelkuhldeoliveira-max/Missoes-Orbs-OraculoX1'
    DeviceFile = (Join-Path $env:LOCALAPPDATA 'OraculoX/license-device.id')
}
function Get-UpdateDeviceId {
    $file = $script:UpdateConfig.DeviceFile
    if (-not (Test-Path -LiteralPath $file)) {
        throw 'Este PC ainda nao foi ativado. Execute o instalador normal uma vez com chave e Discord ID.'
    }
    $id = ([string](Get-Content -LiteralPath $file -Raw)).Trim().ToLowerInvariant()
    if ($id -notmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$') {
        throw 'O identificador desta instalacao e invalido. Refaca a ativacao pelo instalador normal.'
    }
    return $id
}
function Confirm-UpdateAccess([string]$Code, [string]$DeviceId) {
    $body = @{ code = $Code; deviceId = $DeviceId } | ConvertTo-Json -Compress
    try {
        $answer = Invoke-RestMethod -UseBasicParsing -Method Post -Uri $script:UpdateConfig.Api -ContentType 'application/json' -Body $body -TimeoutSec 25 -ErrorAction Stop
    } catch {
        $message = $_.ErrorDetails.Message
        try { $parsed = $message | ConvertFrom-Json; if ($parsed.error) { $message = $parsed.error } } catch { }
        if ([string]::IsNullOrWhiteSpace($message)) { $message = $_.Exception.Message }
        throw ('A atualizacao foi interrompida: ' + $message)
    }
    if ($answer.active -ne $true -or ([string]$answer.discordId) -notmatch '^[0-9]{17,20}$') {
        throw 'A chave nao esta ativa ou nao pertence a uma ativacao confirmada neste PC.'
    }
    $expires = [DateTimeOffset]::Parse([string]$answer.expiresAt)
    if ($expires -le [DateTimeOffset]::UtcNow) { throw 'A chave esta vencida.' }
    return $answer
}
function Get-PinnedUpdateScript([string]$Repository, [string]$Path) {
    $headers = @{ 'User-Agent' = 'OraculoX-Updater' }
    $head = Invoke-RestMethod -UseBasicParsing -Headers $headers -Uri ("https://api.github.com/repos/$Repository/commits/main") -TimeoutSec 20 -ErrorAction Stop
    if ($head.sha -notmatch '^[a-f0-9]{40}$') { throw 'Nao foi possivel identificar a revisao publicada.' }
    $uri = "https://raw.githubusercontent.com/$Repository/$($head.sha)/$Path"
    $text = (Invoke-WebRequest -UseBasicParsing -Uri $uri -TimeoutSec 30 -ErrorAction Stop).Content
    if ([string]::IsNullOrWhiteSpace($text)) { throw ('Arquivo de atualizacao vazio: ' + $Path) }
    return [scriptblock]::Create($text)
}
function Invoke-MainUpdate([string]$Code, [string]$DiscordId) {
    $script = Get-PinnedUpdateScript $script:UpdateConfig.MainRepo 'instalar-global.ps1'
    & $script -LicenseCode $Code -DiscordId $DiscordId -UpdateOnly -NoRestart
}
function Invoke-OrbsUpdate([string]$Code, [string]$DiscordId) {
    $script = Get-PinnedUpdateScript $script:UpdateConfig.OrbsRepo 'plugin/install-plugin.ps1'
    & $script -Action install -Repo $script:UpdateConfig.OrbsRepo -Branch main -LicenseCode $Code -DiscordId $DiscordId
}
function Invoke-OraculoXUpdate {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $code = ([string](Read-Host 'Digite sua chave de acesso')).Trim().ToLowerInvariant()
    if ($code -notmatch '^[a-z0-9]{8}$' -or ([regex]::Matches($code, '[a-z]')).Count -ne 4 -or ([regex]::Matches($code, '[0-9]')).Count -ne 4) {
        throw 'Chave invalida: use 4 letras e 4 numeros. Nada foi atualizado.'
    }
    $deviceId = Get-UpdateDeviceId
    $access = Confirm-UpdateAccess $code $deviceId
    Write-Host 'Chave ativa. 1/2 - Atualizando mod principal...' -ForegroundColor Cyan
    Invoke-MainUpdate $code $access.discordId
    # Re-check expiry, revocation and device binding before the second mutation.
    $access = Confirm-UpdateAccess $code $deviceId
    Write-Host '2/2 - Atualizando Orbs...' -ForegroundColor Cyan
    Invoke-OrbsUpdate $code $access.discordId
    Write-Host 'Mod principal e Orbs atualizados, nessa ordem.' -ForegroundColor Green
}
if ($MyInvocation.InvocationName -ne '.') {
    if ($PSVersionTable.PSEdition -eq 'Core') {
        # The existing native installer's assembly targets .NET Framework.
        # Relaunch before prompting, so the key is never put on a command line.
        $temp = Join-Path ([IO.Path]::GetTempPath()) ('OraculoX-update-' + [guid]::NewGuid().ToString('N') + '.ps1')
        try {
            $uri = 'https://raw.githubusercontent.com/rafaelkuhldeoliveira-max/Missoes-Orbs-OraculoX1/main/plugin/atualizar-tudo.ps1?nocache=' + [DateTime]::UtcNow.Ticks
            Invoke-WebRequest -UseBasicParsing -Uri $uri -OutFile $temp -ErrorAction Stop
            $windowsPowerShell = Join-Path $env:WINDIR 'System32/WindowsPowerShell/v1.0/powershell.exe'
            & $windowsPowerShell -NoProfile -STA -ExecutionPolicy Bypass -File $temp
            if ($LASTEXITCODE -ne 0) { throw ('Atualizacao interrompida: codigo ' + $LASTEXITCODE) }
        } finally {
            if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force }
        }
    } else {
        Invoke-OraculoXUpdate
    }
}
