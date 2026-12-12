# 幂等：只停本脚本启动过的 mysqld 进程，不碰用户自己的系统实例（V3 无 Qdrant）
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$local = Join-Path $root ".local"

$pidFile = Join-Path $local "mysql.pid"
if (Test-Path $pidFile) {
    $mysqlPid = [int](Get-Content -Path $pidFile -Raw).Trim()
    $proc = Get-Process -Id $mysqlPid -ErrorAction SilentlyContinue
    if ($proc) {
        if ($proc.ProcessName -like "mysqld*") {
            Stop-Process -Id $mysqlPid -Force
            Write-Host "已停止本地启动的 MySQL 进程（PID $mysqlPid）"
        } else {
            Write-Host "PID $mysqlPid 已经不是 mysqld 进程了（现在是 $($proc.ProcessName)），不碰它"
        }
    } else {
        Write-Host "MySQL 进程（PID $mysqlPid）已经不在了"
    }
    Remove-Item -Path $pidFile -Force
} else {
    Write-Host "MySQL 未由 start-local-db.ps1 启动（多半是 Windows 服务 mysqllc），保持运行"
}
