param([Parameter(Mandatory)][string]$Executable)
$ErrorActionPreference = 'Stop'
$exe = Get-Item -LiteralPath $Executable
if ($exe.Name -ne 'Oto.exe') { throw 'Select the installed Oto.exe.' }
$folder = Join-Path $exe.DirectoryName 'Controls'
New-Item -ItemType Directory -Force -Path $folder | Out-Null
$shell = New-Object -ComObject WScript.Shell
$actions = [ordered]@{
    'Play Pause' = 'toggle'
    'Previous' = 'previous'
    'Next' = 'next'
    'Mute' = 'mute'
    'Volume Up' = 'volume-up'
    'Volume Down' = 'volume-down'
}
foreach ($entry in $actions.GetEnumerator()) {
    $path = Join-Path $folder ("Oto " + $entry.Key + ".lnk")
    $link = $shell.CreateShortcut($path)
    if ((Test-Path -LiteralPath $path) -and $link.TargetPath -ne $exe.FullName) {
        throw "Another shortcut already exists at $path"
    }
    $link.TargetPath = $exe.FullName
    $link.WorkingDirectory = $exe.DirectoryName
    $link.Arguments = "--control " + $entry.Value
    $link.Save()
    $path
}
