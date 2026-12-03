param(
    [Parameter(Mandatory)][string]$Sdk,
    [Parameter(Mandatory)][string]$Jdk,
    [Parameter(Mandatory)][string]$Keystore
)
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$build = Join-Path $project 'android-build'
$tools = Join-Path $Sdk 'build-tools/35.0.0'
$platform = Join-Path $Sdk 'platforms/android-35/android.jar'
$env:JAVA_HOME = $Jdk

function Invoke-BuildTool($Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Build tool failed: $Program ($LASTEXITCODE)" }
}

$work = Join-Path $build ([Guid]::NewGuid().ToString('N'))
$classes = Join-Path $work 'classes'
$assets = Join-Path $work 'assets'
$null = New-Item -ItemType Directory -Path $classes, (Join-Path $assets 'assets') -Force
& (Join-Path $project 'prepare-web.ps1') -Destination $assets
Invoke-BuildTool (Join-Path $Jdk 'bin/javac.exe') @('--release','11','-cp',$platform,'-d',$classes,(Join-Path $PSScriptRoot 'MainActivity.java'))
$classFiles = @(Get-ChildItem -LiteralPath $classes -Recurse -Filter '*.class' | ForEach-Object FullName)
Invoke-BuildTool (Join-Path $tools 'd8.bat') (@('--min-api','30','--lib',$platform,'--output',$work) + $classFiles)
$unsigned = Join-Path $work 'unsigned.apk'
$aligned = Join-Path $work 'aligned.apk'
$apk = Join-Path $build 'ke3-simulator.apk'
Invoke-BuildTool (Join-Path $tools 'aapt2.exe') @('link','-I',$platform,'--manifest',(Join-Path $PSScriptRoot 'AndroidManifest.xml'),'-o',$unsigned)
Invoke-BuildTool (Join-Path $Jdk 'bin/jar.exe') @('uf',$unsigned,'-C',$work,'classes.dex','-C',$work,'assets')
Invoke-BuildTool (Join-Path $tools 'zipalign.exe') @('-f','4',$unsigned,$aligned)
Invoke-BuildTool (Join-Path $tools 'apksigner.bat') @('sign','--ks',$Keystore,'--ks-key-alias','androiddebugkey','--ks-pass','pass:android','--key-pass','pass:android','--out',$apk,$aligned)
Invoke-BuildTool (Join-Path $tools 'apksigner.bat') @('verify','--verbose',$apk)
Write-Output $apk
