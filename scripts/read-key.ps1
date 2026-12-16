$ErrorActionPreference = 'Stop'
$secret = Get-Content -Path (Join-Path $PSScriptRoot '..\data\openai.enc') | ConvertTo-SecureString
[Console]::Out.Write((New-Object System.Net.NetworkCredential('', $secret)).Password)
