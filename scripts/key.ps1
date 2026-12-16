$ErrorActionPreference = 'Stop'
$root = Join-Path $PSScriptRoot '..\data'
New-Item -ItemType Directory -Path $root -Force | Out-Null
$secret = Read-Host 'OpenAI API key for this Windows user' -AsSecureString
if ($secret.Length -lt 16) { throw 'Key too short' }
$secret | ConvertFrom-SecureString | Set-Content -Encoding ASCII -Path (Join-Path $root 'openai.enc')
