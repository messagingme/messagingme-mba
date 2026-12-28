# Depose le Worker de reception des e-mails chez Cloudflare et pose son secret (voir DEPLOY.md, « La reception des e-mails »).
# Le secret est tire ici, donne au Worker, puis laisse dans le presse-papiers : il se colle UNE fois, dans le conteneur de l'API
# (EMAIL_ENTRANT_SECRET). Il n'est ni affiche ni ecrit sur le disque. Relancer le script change le secret des deux cotes.
$ErrorActionPreference = 'Stop'
# Dans un terminal en UTF-8, PowerShell ajoute sinon trois octets invisibles devant le secret, et chaque signature serait fausse.
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding $false
Set-Location $PSScriptRoot
npx --yes wrangler@4 deploy
if ($LASTEXITCODE -ne 0) { throw 'Le depot du Worker a echoue.' }
$octets = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($octets)
$secret = -join ($octets | ForEach-Object { $_.ToString('x2') })
$secret | npx --yes wrangler@4 secret put EMAIL_ENTRANT_SECRET
if ($LASTEXITCODE -ne 0) { throw 'Le secret n''a pas ete pose.' }
Set-Clipboard -Value $secret
Write-Host ''
Write-Host 'Worker depose. Le secret est dans le presse-papiers : collez-le dans EMAIL_ENTRANT_SECRET, chez Scaleway.' -ForegroundColor Green
