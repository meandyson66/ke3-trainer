param([Parameter(Mandatory)][string]$Destination, [switch]$Offline)
$ErrorActionPreference = 'Stop'
$null = New-Item -ItemType Directory -Path (Join-Path $Destination 'assets') -Force
foreach ($file in Get-ChildItem -LiteralPath $PSScriptRoot -File | Where-Object Extension -in '.html', '.css', '.js') {
    Copy-Item -LiteralPath $file.FullName -Destination $Destination
}
foreach ($file in Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'assets') -File | Where-Object Extension -in '.jpg', '.png') {
    Copy-Item -LiteralPath $file.FullName -Destination (Join-Path $Destination 'assets')
}
if ($Offline) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'assets/lesson.mp4') -Destination (Join-Path $Destination 'assets')
    return
}
$page = Join-Path $Destination 'index.html'
$html = [IO.File]::ReadAllText($page)
$video = 'https://media.githubusercontent.com/media/meandyson66/ke3-trainer/main/media/subject3.mp4'
[IO.File]::WriteAllText($page, $html.Replace('src="assets/lesson.mp4"', "src=`"$video`""))
