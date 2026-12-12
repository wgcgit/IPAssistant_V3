# 幂等：使用本机已安装的 MySQL（不下载便携版），建业务库与账号（V3 专用名，与 V2 的 ipa 库并存互不干扰）
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$local = Join-Path $root ".local"
$logs = Join-Path $local "logs"
New-Item -ItemType Directory -Force -Path $local, $logs | Out-Null

# 本机 MySQL 安装目录。换了机器或换了版本，改这一行。
$mysqlHome = "D:\Software\MySQL\mysql-9.2.0-winx64\mysql-9.2.0-winx64"
$mysqlExe = Join-Path $mysqlHome "bin\mysql.exe"
$mysqlPort = 3306

if (-not (Test-Path $mysqlExe)) {
    throw "找不到 MySQL 客户端：$mysqlExe`n请把 setup-local-db.ps1 里的 `$mysqlHome 改成你本机 MySQL 的安装目录。"
}

# 跑一个 SQL 文件并返回退出码（Start-Process + stdin 重定向，原因见 V2 同名脚本）。
function Invoke-MysqlFile([string]$SqlPath) {
    $out = Join-Path $logs "mysql-cli.out.log"
    $err = Join-Path $logs "mysql-cli.err.log"
    $args = @("-h", "127.0.0.1", "-P", "$mysqlPort", "-u", "root")
    if ($env:IPAV3_DB_ROOT_PASSWORD) {
        # 走 MYSQL_PWD 环境变量，不把密码摆在命令行上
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

# 建业务库与账号（幂等）。账号只授权 V3 自己的库，不碰 V2 的 ipa/ipa_test。
Write-Host "建业务库与账号 ..."
$initSql = Join-Path $local "mysql-init.sql"
@'
CREATE DATABASE IF NOT EXISTS ipassistant_v3 CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE IF NOT EXISTS ipassistant_v3_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER IF NOT EXISTS 'ipa_v3'@'%' IDENTIFIED BY 'ipa_v3_dev_pw';
ALTER USER 'ipa_v3'@'%' IDENTIFIED BY 'ipa_v3_dev_pw';
GRANT ALL PRIVILEGES ON ipassistant_v3.* TO 'ipa_v3'@'%';
GRANT ALL PRIVILEGES ON `ipassistant_v3_test%`.* TO 'ipa_v3'@'%';
GRANT CREATE, DROP ON *.* TO 'ipa_v3'@'%';
FLUSH PRIVILEGES;
'@ | Set-Content -Path $initSql -Encoding ASCII
if ((Invoke-MysqlFile $initSql) -ne 0) { throw "建库与授权失败" }

Write-Host "业务库 ipassistant_v3 / 测试库 ipassistant_v3_test / 账号 ipa_v3 就绪"
