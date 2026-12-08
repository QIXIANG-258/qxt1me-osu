$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$Engine = Join-Path $Root "_engine\Mapperatorinator"
$Py = Join-Path $Root "_engine\.venv\Scripts\python.exe"
$BinShim = Join-Path $Root "_engine\_bin"

if (-not (Test-Path $Py)) {
    Write-Error "Python 3.10 venv not found at $Py"
    exit 1
}

# Ensure ffmpeg.exe + ffprobe.exe are on PATH
if (Test-Path (Join-Path $BinShim "ffmpeg.exe")) {
    $env:PATH = "$BinShim;$env:PATH"
}

# Use local proxy for Hugging Face weight download if port 7897 is listening
try {
    $tcp = New-Object System.Net.Sockets.TcpClient
    $tcp.Connect("127.0.0.1", 7897)
    $tcp.Close()
    $env:HTTP_PROXY = "http://127.0.0.1:7897"
    $env:HTTPS_PROXY = "http://127.0.0.1:7897"
    $env:HF_HUB_DISABLE_XET = "1"
    $env:HF_HUB_DISABLE_SYMLINKS_WARNING = "1"
} catch {}

Write-Host "========================================================================" -ForegroundColor Yellow
Write-Host "  [AI 声明 / STRICT NO-UPLOAD NOTICE]" -ForegroundColor Yellow
Write-Host "  Mapperatorinator 生成的谱面仅限个人本地私下游玩与研究测试，" -ForegroundColor Yellow
Write-Host "  严禁上传至 osu! 官方提交系统或任何公开谱面平台！" -ForegroundColor Yellow
Write-Host "========================================================================" -ForegroundColor Yellow

Set-Location $Engine
& $Py web-ui.py
