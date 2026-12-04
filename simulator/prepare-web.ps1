param([Parameter(Mandatory)][string]$Destination, [switch]$Offline, [switch]$Installable)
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
$html = $html.Replace('src="assets/lesson.mp4"', "src=`"$video`"")
if (-not $Installable) {
    [IO.File]::WriteAllText($page, $html)
    return
}
$webApp = Join-Path $PSScriptRoot 'ios-web'
foreach ($file in @('manifest.webmanifest', 'web-app.js', 'sw.js')) {
    Copy-Item -LiteralPath (Join-Path $webApp $file) -Destination $Destination
}
$icons = Join-Path $Destination 'icons'
$null = New-Item -ItemType Directory -Path $icons -Force
Get-ChildItem -LiteralPath (Join-Path $webApp 'icons') -File | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $icons
}
$install = @'
  <link rel="manifest" href="manifest.webmanifest">
  <link rel="apple-touch-icon" href="icons/app-180.png">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <script src="web-app.js" defer></script>
</head>
'@
[IO.File]::WriteAllText($page, $html.Replace('</head>', $install))
