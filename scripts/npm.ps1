param([Parameter(ValueFromRemainingArguments = $true)][string[]]$NpmArgs)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$npmCommand = Get-Command npm.cmd -ErrorAction SilentlyContinue
if ($npmCommand) {
    & $npmCommand.Source @NpmArgs
} else {
    $localCli = Join-Path $projectRoot 'work/npm/package/bin/npm-cli.js'
    if (-not (Test-Path -LiteralPath $localCli)) {
        throw 'npm이 없습니다. npm이 포함된 Node.js 22.12 이상을 설치하고 터미널을 다시 여세요.'
    }
    & node $localCli @NpmArgs
}
exit $LASTEXITCODE
