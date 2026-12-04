param([Parameter(Mandatory)][string]$WebView2Package)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$build = Join-Path $project 'windows-build'
$work = Join-Path $build ([Guid]::NewGuid().ToString('N'))
$bundle = Join-Path $work '科目三模拟'
$null = New-Item -ItemType Directory -Path $bundle -Force
& (Join-Path $project 'prepare-web.ps1') -Destination (Join-Path $bundle 'app') -Offline

$core = Join-Path $bundle 'Microsoft.Web.WebView2.Core.dll'
$forms = Join-Path $bundle 'Microsoft.Web.WebView2.WinForms.dll'
$entries = @{
    'lib/net462/Microsoft.Web.WebView2.Core.dll' = $core
    'lib/net462/Microsoft.Web.WebView2.WinForms.dll' = $forms
    'runtimes/win-x64/native/WebView2Loader.dll' = (Join-Path $bundle 'WebView2Loader.dll')
    'LICENSE.txt' = (Join-Path $bundle 'WebView2-LICENSE.txt')
    'NOTICE.txt' = (Join-Path $bundle 'WebView2-NOTICE.txt')
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $WebView2Package).Path)
try {
    foreach ($name in $entries.Keys) {
        $entry = $archive.GetEntry($name)
        if (-not $entry) { throw "Missing package file: $name" }
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $entries[$name])
    }
} finally { $archive.Dispose() }

$compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$program = Join-Path $bundle '科目三模拟.exe'
& $compiler /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 "/out:$program" `
    "/reference:$core" "/reference:$forms" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll `
    (Join-Path $PSScriptRoot 'SimulatorWindow.cs')
if ($LASTEXITCODE -ne 0) { throw "Windows compiler failed: $LASTEXITCODE" }

Copy-Item -LiteralPath (Join-Path $PSScriptRoot '使用说明.txt') -Destination $bundle
$zip = Join-Path $build '科目三模拟-Windows-x64.zip'
Compress-Archive -LiteralPath $bundle -DestinationPath $zip -CompressionLevel NoCompression -Force
Write-Output "APP=$program"
Write-Output "ZIP=$zip"
