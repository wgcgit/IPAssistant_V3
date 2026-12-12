# 幂等起本机 MySQL（V3 无 Qdrant，只管 MySQL），并确保业务库/账号就位
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$local = Join-Path $root ".local"
$logs = Join-Path $local "logs"
New-Item -ItemType Directory -Force -Path $logs | Out-Null

$mysqlHome = "D:\Software\MySQL\mysql-9.2.0-winx64\mysql-9.2.0-winx64"
$mysqlExe = Join-Path $mysqlHome "bin\mysql.exe"
$myIni = Join-Path $mysqlHome "my.ini"
$mysqlPort = 3306

if (-not (Test-Path $mysqlExe)) {
    throw "找不到 MySQL：$mysqlExe`n请把 start-local-db.ps1 里的 `$mysqlHome 改成你本机 MySQL 的安装目录。"
}

function Test-PortOpen([int]$Port) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne(1500)) { return $false }
        $client.EndConnect($iar)
        return $true
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

if (Test-PortOpen $mysqlPort) {
    Write-Host "MySQL 已在端口 $mysqlPort 上运行，跳过启动"
} else {
    $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    $svc = Get-Service mysqllc -ErrorAction SilentlyContinue
    if ($isAdmin -and $svc) {
        Write-Host "启动 MySQL 服务 mysqllc ..."
        Start-Service mysqllc
    } else {
        # 没有管理员权限启不了 Windows 服务，就自己拉进程（同 V2：--defaults-file 用同一份 my.ini）
        Write-Host "没有管理员权限，直接拉起 mysqld 进程 ..."
        $proc = Start-Process -FilePath (Join-Path $mysqlHome "bin\mysqld.exe") `
            -ArgumentList "--defaults-file=$myIni", "--console" `
            -RedirectStandardOutput (Join-Path $logs "mysql.out.log") `
            -RedirectStandardError (Join-Path $logs "mysql.err.log") `
            -PassThru
        Set-Content -Path (Join-Path $local "mysql.pid") -Value $proc.Id -Encoding ASCII
    }
}

function Invoke-MysqlFile([string]$SqlPath) {
    $out = Join-Path $logs "mysql-cli.out.log"
    $err = Join-Path $logs "mysql-cli.err.log"
    $args = @("-h", "127.0.0.1", "-P", "$mysqlPort", "-u", "root")
    if ($env:IPAV3_DB_ROOT_PASSWORD) {
        $env:MYSQL_PWD = $env:IPAV3_DB_ROOT_PASSWORD
    } else {
        $args += "--skip-password"
    }
    $proc = Start-Process -FilePath $mysqlExe -ArgumentList $args `
        -NoNewWindow -Wait -PassThru `
        -RedirectStandardInput $SqlPath `
        -RedirectStandardOutput $out -RedirectStandardError $err
    return $proc.ExitCode
}

# 等 MySQL 就绪（最多 60 秒）
$probeSql = Join-Path $local "mysql-probe.sql"
"SELECT 1;" | Set-Content -Path $probeSql -Encoding ASCII
$mysqlReady = $false
for ($i = 0; $i -lt 60; $i++) {
    if ((Invoke-MysqlFile $probeSql) -eq 0) { $mysqlReady = $true; break }
    Start-Sleep -Seconds 1
}
if (-not $mysqlReady) { throw "MySQL 未在 60 秒内就绪（端口 $mysqlPort）" }
Write-Host "MySQL 就绪，端口 $mysqlPort"

& (Join-Path $PSScriptRoot "setup-local-db.ps1")
