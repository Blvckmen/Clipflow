# Runs inside Windows Sandbox, started by scripts/sandbox-test.mjs: installs the worker download the way a new customer
# would on a clean PC, and writes what happened to C:\clipflow-test (progress.txt, result.json and a log per setup run).
# Windows PowerShell 5.1 only (that's all a clean PC has), so no newer syntax.
$ErrorActionPreference = "Continue"
$test = "C:\clipflow-test"
$config = Get-Content (Join-Path $test "config.json") -Raw | ConvertFrom-Json
$port = [int]$config.port
$steps = New-Object System.Collections.Generic.List[object]
$script:worker = $null

function Note($text) {
  $line = "{0:HH:mm:ss} {1}" -f (Get-Date), $text
  Write-Host $line
  Add-Content -Path (Join-Path $test "progress.txt") -Value $line
}
# Runs one step; its block returns @{ ok = ...; detail = "..." }. A step that throws counts as failed.
function Step($name, [scriptblock]$body) {
  Note "start: $name"
  $watch = [Diagnostics.Stopwatch]::StartNew()
  $ok = $false; $detail = ""
  try { $r = & $body; $ok = [bool]$r.ok; $detail = [string]$r.detail } catch { $detail = $_.Exception.Message }
  $seconds = [math]::Round($watch.Elapsed.TotalSeconds)
  $steps.Add([pscustomobject]@{ name = $name; ok = $ok; seconds = $seconds; detail = $detail })
  Note ("{0}: {1} ({2}s) {3}" -f $(if ($ok) { "ok" } else { "FAILED" }), $name, $seconds, $detail)
  return $ok
}
# Programs just installed aren't on this window's PATH yet.
function Update-Path { $env:PATH = [Environment]::GetEnvironmentVariable("PATH", "Machine") + ";" + [Environment]::GetEnvironmentVariable("PATH", "User") }
# setup-windows.ps1 in a fresh Windows PowerShell, as "Setup Clipflow.cmd" starts it; all it prints goes to $log.
function Run-Setup($log, $arguments) {
  $all = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", (Join-Path $script:worker "setup-windows.ps1")) + $arguments
  $p = Start-Process powershell -ArgumentList $all -RedirectStandardOutput (Join-Path $test $log) -RedirectStandardError (Join-Path $test ($log + ".err")) -Wait -PassThru -NoNewWindow
  return @{ exit = $p.ExitCode; text = (Get-Content (Join-Path $test $log) -Raw) + (Get-Content (Join-Path $test ($log + ".err")) -Raw) }
}
# A fresh pairing code from the host (it makes one when asked: codes last 10 minutes, as on the real site).
function Get-Code($n) {
  Set-Content -Path (Join-Path $test "want-code-$n.txt") -Value "1"
  $file = Join-Path $test "code-$n.txt"
  for ($i = 0; $i -lt 120 -and -not (Test-Path $file); $i++) { Start-Sleep -Seconds 1 }
  if (Test-Path $file) { return (Get-Content $file -TotalCount 1).Trim() }
  return $null
}
function Have($command) { return [bool](Get-Command $command -ErrorAction SilentlyContinue) }

Note "Clipflow clean-PC test"

Step "This PC" {
  $os = Get-CimInstance Win32_OperatingSystem
  $mem = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
  @{ ok = $true; detail = "$($os.Caption) $($os.BuildNumber), $mem GB, winget $(if (Have 'winget') { 'present' } else { 'missing' }), node $(if (Have 'node') { 'present' } else { 'missing' }), python $(if (Have 'py') { 'present' } else { 'missing' })" }
} | Out-Null

# The site runs on the host. Pairing takes only https or localhost, so localhost:<port> here is forwarded to the host.
$reached = Step "Reach the site" {
  $gateway = @(Get-NetRoute -DestinationPrefix "0.0.0.0/0" -ErrorAction SilentlyContinue | ForEach-Object { $_.NextHop })
  $found = $null
  foreach ($h in ($gateway + @($config.hosts))) {
    if (-not $h -or $found) { continue }
    $c = New-Object Net.Sockets.TcpClient
    try { if ($c.ConnectAsync($h, $port).Wait(3000) -and $c.Connected) { $found = $h } } catch {} finally { $c.Close() }
  }
  if (-not $found) { return @{ ok = $false; detail = "no host address answered on port $port (tried $(($gateway + @($config.hosts)) -join ', ')). Is the host's firewall blocking node?" } }
  Start-Service iphlpsvc -ErrorAction SilentlyContinue
  & netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=$port connectaddress=$found connectport=$port | Out-Null
  $status = 0
  try { $status = (Invoke-WebRequest "http://localhost:$port/" -UseBasicParsing -MaximumRedirection 0 -TimeoutSec 30).StatusCode }
  catch { if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode } }
  @{ ok = $status -gt 0; detail = "host $found, http://localhost:$port answered $status" }
}

$unpacked = Step "Unpack the download" {
  $downloads = Join-Path $env:USERPROFILE "Downloads"
  New-Item -ItemType Directory -Force $downloads | Out-Null
  $zipFile = Join-Path $downloads "clipflow-worker.zip"
  Copy-Item (Join-Path $test "clipflow-worker.zip") $zipFile -Force
  # Marked as downloaded from the internet, as a browser does.
  Set-Content -Path $zipFile -Stream Zone.Identifier -Value "[ZoneTransfer]`r`nZoneId=3"
  # Explorer's "Extract all" makes a folder named after the zip; the files are in clipflow-worker\ inside it.
  Expand-Archive $zipFile -DestinationPath (Join-Path $downloads "clipflow-worker") -Force
  $script:worker = Join-Path $downloads "clipflow-worker\clipflow-worker"
  $site = if (Test-Path (Join-Path $script:worker "site.txt")) { (Get-Content (Join-Path $script:worker "site.txt") -TotalCount 1).Trim() } else { "(none)" }
  @{ ok = (Test-Path (Join-Path $script:worker "setup-windows.ps1")) -and (Test-Path (Join-Path $script:worker "Setup Clipflow.cmd")); detail = "$((Get-ChildItem $script:worker -Recurse -File).Count) files, site.txt $site, version $((Get-Content (Join-Path $script:worker 'version.txt') -TotalCount 1))" }
}

if ($unpacked) {
  Step "Check only, on a clean PC" {
    $r = Run-Setup "1-check.log" @("-Check")
    @{ ok = $r.exit -eq 0 -and $r.text -match "Check finished"; detail = "exit $($r.exit); $(([regex]::Matches($r.text, '\[missing\]')).Count) missing" }
  } | Out-Null

  # A PC without winget (Windows Sandbox has none; some clean PCs don't until the Store updates App Installer) should
  # get a clear message and change nothing.
  if (-not (Have "winget")) {
    Step "Setup without winget" {
      $r = Run-Setup "2-no-winget.log" @("-Yes", "-NoAI", "-Code", "AAAA-AAAA")
      @{ ok = $r.exit -ne 0 -and $r.text -match "winget isn't available"; detail = "exit $($r.exit); says to install App Installer: $($r.text -match 'App Installer')" }
    } | Out-Null
    Step "Install winget" {
      Install-PackageProvider -Name NuGet -Force -ForceBootstrap | Out-Null
      Set-PSRepository -Name PSGallery -InstallationPolicy Trusted
      Install-Module -Name Microsoft.WinGet.Client -Force -Scope AllUsers -Repository PSGallery | Out-Null
      Import-Module Microsoft.WinGet.Client
      Repair-WinGetPackageManager -AllUsers -Latest | Out-Null
      Update-Path
      $v = if (Have "winget") { (& winget --version) -join " " } else { "" }
      @{ ok = [bool]$v; detail = "winget $v" }
    } | Out-Null
  }

  if ($reached) {
    $extra = @(); if ($config.noAI) { $extra = @("-NoAI") }
    $setup = $null
    Step "Setup (installs everything, pairs, starts the worker)" {
      $code = Get-Code 1
      if (-not $code) { return @{ ok = $false; detail = "the host made no pairing code" } }
      $script:setup = Run-Setup "3-setup.log" (@("-Yes", "-Code", $code) + $extra)
      @{ ok = $script:setup.exit -eq 0 -and $script:setup.text -match "All set"; detail = "exit $($script:setup.exit); problems: $((([regex]::Matches($script:setup.text, '\[problem\][^\r\n]*') | ForEach-Object { $_.Value.Trim() }) -join ' | '))" }
    } | Out-Null
    # The code lasts 10 minutes. Run from the command line with -Code, the installs can outlast it; double-clicked, the
    # script asks for the code only once they're done. Make a new one and run again, as the message says.
    if ($script:setup -and $script:setup.text -match "Pairing didn't work") {
      Step "Setup again with a new code" {
        $code = Get-Code 2
        $r = Run-Setup "3b-setup.log" (@("-Yes", "-Code", $code) + $extra)
        @{ ok = $r.exit -eq 0 -and $r.text -match "All set"; detail = "exit $($r.exit)" }
      } | Out-Null
    }
    Step "Run setup again (nothing to do)" {
      $r = Run-Setup "4-again.log" (@("-Yes") + $extra)
      @{ ok = $r.exit -eq 0 -and $r.text -match "already paired"; detail = "exit $($r.exit)" }
    } | Out-Null
    Step "Worker running" {
      $task = Get-ScheduledTask -TaskName "Clipflow worker" -ErrorAction SilentlyContinue
      $log = Join-Path $script:worker "data\worker.log"
      $polling = $false
      for ($i = 0; $i -lt 90 -and -not $polling; $i++) { if ((Test-Path $log) -and ((Get-Content $log -Raw) -match "Clipflow worker polling")) { $polling = $true } else { Start-Sleep -Seconds 2 } }
      $procs = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'main\.mjs' }).Count
      if (Test-Path $log) { Copy-Item $log (Join-Path $test "worker.log") -Force }
      @{ ok = $task -and $polling -and $procs -eq 1; detail = "task $(if ($task) { $task.State } else { 'missing' }), polling $polling, $procs worker process(es)" }
    } | Out-Null
  }
}

$result = [pscustomobject]@{ finished = (Get-Date).ToString("o"); passed = @($steps | Where-Object { -not $_.ok }).Count -eq 0; steps = $steps }
$result | ConvertTo-Json -Depth 4 | Set-Content -Path (Join-Path $test "result.json")
Note "done: $(if ($result.passed) { 'all steps passed' } else { 'some steps failed' }). This window can be closed."
