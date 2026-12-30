$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$env:UV_NO_CONFIG='1'
$env:UV_PYTHON_INSTALL_DIR=Join-Path $PWD 'python'
$env:UV_CACHE_DIR=Join-Path $PWD 'cache'
$env:UV_PYTHON_PREFERENCE='only-managed'
$env:UV_HTTP_TIMEOUT='180'
$env:UV_NO_PROGRESS='1'
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
Write-Output 'Downloading setup tools'
$zip=Join-Path $PWD 'uv.zip'
$url='https://files.pythonhosted.org/packages/af/14/0f07d0b2e561548b4e3006208480a5fce8cdaae5247d85efbfb56e8e596b/uv-0.9.5-py3-none-win_amd64.whl'
$hash='48a12390421f91af8a8993cf15c38297c0bb121936046286e287975b2fbf1789'
function Test-ToolHash {
    if (!(Test-Path $zip)) { return $false }
    $sha=[Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($zip))).Replace('-','') -eq $hash) }
    finally { $sha.Dispose() }
}
if(!(Test-ToolHash)){(New-Object Net.WebClient).DownloadFile($url,$zip)}
if(!(Test-ToolHash)){throw 'Invalid setup tool'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$uv=Join-Path $PWD 'uv.exe'
$archive=[IO.Compression.ZipFile]::OpenRead($zip)
try {
    $entry=$archive.GetEntry('uv-0.9.5.data/scripts/uv.exe')
    [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$uv,$true)
} finally { $archive.Dispose() }
if($env:OTO_TOOLS_ONLY -eq '1'){exit 0}
Write-Output 'Installing private Python runtime'
& $uv venv --python 3.11 --allow-existing env
if($LASTEXITCODE){throw 'Python setup failed'}
Write-Output 'Installing audio and analysis libraries'
& $uv pip install --python env\Scripts\python.exe --index https://download.pytorch.org/whl/cpu 'torch==2.6.0+cpu' 'torchaudio==2.6.0+cpu'
if($LASTEXITCODE){throw 'Audio setup failed'}
& $uv pip install --python env\Scripts\python.exe -r requirements.txt
if($LASTEXITCODE){throw 'Dependency setup failed'}
& .\env\Scripts\python.exe -I fetch_models.py
if($LASTEXITCODE){throw 'Model setup failed'}
