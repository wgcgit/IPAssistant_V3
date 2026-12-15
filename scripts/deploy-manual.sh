#!/usr/bin/env bash
# IPAssistant_V3 生产部署脚本 —— 阿里云 ECS 47.99.75.62（Alibaba Cloud Linux 3，内存 1.8 GiB）
#
# 用法：
#   bash scripts/deploy-manual.sh <代码包.tar.gz> [项目目录]
# 例：
#   bash scripts/deploy-manual.sh ipa_v3.tar.gz /opt/ipassistant_v3
#
# 与 V2（scripts/deploy-manual.sh）的差异（2026-12-15 定）：
#   * **V3 不用向量库** → 不装 Qdrant、不碰 V2 的 qdrant.service；
#   * **复用现有 MySQL 9.2**（不重装、不改 /etc/my.cnf、不重启 mysqld）→ 另建库
#     `ipassistant_v3` + 账号 `ipa_v3`，与 V2 的 `ipa` 库**并存**；
#   * 后端端口 **8001**（8000 是 V2 的 ipassistant-api）→ systemd 服务 `ipassistant-v3-api`；
#   * 前端挂 **子路径 /v3/**（构建时给 VITE_BASE_PATH=/v3）→
#     · nginx **80 端口**（zhouyi_seg1_mob 占着）在它的 server 块里 include 一个
#       snippet（`/etc/nginx/snippets/ipa-v3-locations.conf`）—— **只加 include 一行，
#       不动它的任何 location**；
#     · 另开 **8081** 独立 server 块（阿里云安全组放行 8081 后同样能访问）。
#   * 内存只有 1.8 GiB → uvicorn **只 1 个 worker** ✓、MySQL buffer pool 已压到 128M ✓。
#
# 前置：dnf ✓ / python3.12 ✓ / node20 ✓ / nginx ✓ / MySQL 9.2 ✓ **都已在这台机上**（不装）。
set -euo pipefail

CODE_TARBALL="${1:?用法: deploy-manual.sh <代码包.tar.gz> [项目目录]}"
PROJECT_DIR="${2:-/opt/ipassistant_v3}"

MYSQL_HOME="/opt/tools/mysql-9.2.0-linux-glibc2.17-x86_64"
MYSQL="${MYSQL_HOME}/bin/mysql"
MYSQL_SOCK="/var/run/mysqld/mysqld.sock"
DB_NAME="ipassistant_v3"
DB_USER="ipa_v3"
BACKEND_PORT=8001
PUBLIC_PORT=8081
BASE_PATH="/v3"
LOG_DIR="/opt/logs"
NGINX_SNIPPET="/etc/nginx/snippets/ipa-v3-locations.conf"

echo "=== 1. 解包代码 → ${PROJECT_DIR} ==="
mkdir -p "${PROJECT_DIR}"
tar -xzf "${CODE_TARBALL}" -C "${PROJECT_DIR}"

echo "=== 2. MySQL：建库建号（复用现有 mysqld，不重装不重启） ==="
ENV_FILE="${PROJECT_DIR}/backend/.env"
# 2.1 密码：.env 里已有就用它（保证幂等），没有就随机生成
if [ -f "${ENV_FILE}" ] && grep -q '^APP_DATABASE_URL=' "${ENV_FILE}"; then
  DB_PASSWORD="$(sed -n 's#^APP_DATABASE_URL=mysql+pymysql://[^:]*:\([^@]*\)@.*#\1#p' "${ENV_FILE}")"
else
  DB_PASSWORD="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
fi
[ -n "${DB_PASSWORD}" ] || { echo "取不到数据库密码 ✗"; exit 1; }

"${MYSQL}" --socket="${MYSQL_SOCK}" -uroot <<SQL
CREATE DATABASE IF NOT EXISTS ${DB_NAME} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER IF NOT EXISTS '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASSWORD}';
ALTER USER '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASSWORD}';
GRANT ALL PRIVILEGES ON ${DB_NAME}.* TO '${DB_USER}'@'localhost';
FLUSH PRIVILEGES;
SQL
echo "    库 ${DB_NAME} / 账号 ${DB_USER} 就绪 ✓"

echo "=== 3. 后端 .env：写库地址（LLM key 由本机 .env 传上来，不入库） ==="
if [ ! -f "${ENV_FILE}" ]; then
  echo "    ✗ 没找到 ${ENV_FILE} —— 请先上传本机 backend/.env（含 MiniMax key）到该路径后重跑" >&2
  echo "      （用 .env.example 兜底会让 APP_LLM_API_KEY 是空的 → 生产上模型全挂 ✗）" >&2
  exit 1
fi
if ! grep -q '^APP_LLM_API_KEY=..*' "${ENV_FILE}"; then
  echo "    ✗ ${ENV_FILE} 里的 APP_LLM_API_KEY 是空的 —— 生产会连不上模型 ✗" >&2
  exit 1
fi
python3 - "$ENV_FILE" "$DB_USER" "$DB_PASSWORD" "$DB_NAME" <<'PY'
import re, sys
path, user, pwd, name = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
s = open(path, encoding='utf-8').read()
url = f"mysql+pymysql://{user}:{pwd}@127.0.0.1:3306/{name}?charset=utf8mb4"
if re.search(r'^APP_DATABASE_URL=.*$', s, re.M):
    s = re.sub(r'^APP_DATABASE_URL=.*$', f'APP_DATABASE_URL={url}', s, flags=re.M)
else:
    s += f"\nAPP_DATABASE_URL={url}\n"
# 长结构化输出必须给足超时与 token 上限（V3 的 generate/口语化都慢）
if not re.search(r'^APP_LLM_TIMEOUT_SECONDS=', s, re.M):
    s += "\nAPP_LLM_TIMEOUT_SECONDS=600\n"
if not re.search(r'^APP_LLM_MAX_TOKENS=', s, re.M):
    s += "\nAPP_LLM_MAX_TOKENS=16384\n"
open(path, 'w', encoding='utf-8', newline='\n').write(s)
print("    APP_DATABASE_URL 已指向新库 ✓")
PY

echo "=== 4. Python 依赖 ==="
cd "${PROJECT_DIR}/backend"
python3 -m venv .venv
SP="${PROJECT_DIR}/backend/.venv/lib/python3.12/site-packages"
if [ -d /opt/wheelhouse ] && [ -f /opt/wheelhouse/fastapi/__init__.py ]; then
  # 🚀 **首选：离线 wheelhouse**（本地打好的 Linux 轮子直接铺进 venv，不联网）
  #    这台机到 CDN 的下载会被卡住（pip 卡在 3MiB、uv 卡死 40 分钟 ✗）→ 别指望服务器能下载
  echo "    用本地打好的 wheelhouse（离线安装）✓"
  cp -a /opt/wheelhouse/. "${SP}/"
else
  # 兜底：pip 走阿里云镜像（**慢且可能卡**，能不用就不用）
  export PIP_INDEX_URL="https://mirrors.aliyun.com/pypi/simple/"
  .venv/bin/pip install -q --upgrade pip
  .venv/bin/pip install -q uv
  .venv/bin/uv export --frozen --no-dev --no-hashes -o requirements-deploy.txt
  .venv/bin/pip install -q -r requirements-deploy.txt
fi

echo "=== 5. 迁移（alembic upgrade head） ==="
.venv/bin/python -m alembic upgrade head

echo "=== 6. 后端服务 systemd（ipassistant-v3-api，127.0.0.1:${BACKEND_PORT}） ==="
cat > /etc/systemd/system/ipassistant-v3-api.service <<EOF
[Unit]
Description=IPAssistant_V3 后端（FastAPI + uvicorn）
After=network.target mysqld.service
Wants=mysqld.service
[Service]
Type=simple
User=root
WorkingDirectory=${PROJECT_DIR}/backend
Environment="PATH=${PROJECT_DIR}/backend/.venv/bin:/usr/local/bin:/usr/bin:/bin"
Environment="PYTHONUNBUFFERED=1"
ExecStart=${PROJECT_DIR}/backend/.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port ${BACKEND_PORT} --workers 1
Restart=always
RestartSec=5
StandardOutput=append:${LOG_DIR}/ipassistant-v3-api.log
StandardError=append:${LOG_DIR}/ipassistant-v3-api.log
[Install]
WantedBy=multi-user.target
EOF
mkdir -p "${LOG_DIR}"
systemctl daemon-reload
systemctl enable ipassistant-v3-api >/dev/null
systemctl restart ipassistant-v3-api
sleep 6

echo "=== 7. 前端 ==="
cd "${PROJECT_DIR}/frontend"
if [ ! -f dist/index.html ]; then
  echo "    dist 不在包里 → 服务器上构建（内存紧，建议本地构建后上传 dist）"
  npm ci --registry=https://registry.npmmirror.com --replace-registry-host=always
  VITE_BASE_PATH="${BASE_PATH}" npm run build
else
  echo "    用上传的 dist ✓"
fi
ls -1 dist | head -5

echo "=== 8. nginx ==="
mkdir -p /etc/nginx/snippets
# 8.1 位置块片段：80 端口（zhouyi 的 server 块 include 它）与 8081 独立块共用
# ⚠️ 这里用**不带引号的 heredoc**（要展开 ${BASE_PATH}/${PROJECT_DIR}），
#    所以 **所有 nginx 自己的 $ 变量都必须转义**（\$uri、\$1 …）——
#    否则 \$1 会被 shell 展开成**脚本的第一个参数**（实测变成 tarball 路径 → 500 循环 ✗）
cat > "${NGINX_SNIPPET}" <<EOF
# ⚠️ 两个坑（2026-12-15 都踩过）：
#  1) **alias + try_files** 会把 \$uri 原样拼到 alias 后面 → 找错文件 → 改用 rewrite break + root；
#  2) **rewrite 成 "/" 后 try_files \$uri/ 命中目录索引** → 内部重定向把 URI 变成 "/"
#     → 重新匹配 location → 落到 zhouyi_seg1_mob 的 location / → 页面变成周易的 ✗✗
#     → 根路径用 **精确匹配 location = ${BASE_PATH}/** 直接给 index.html ✓
#       其余路径的 SPA 回退也保证落在**文件**上（不触发目录索引）✓
location = ${BASE_PATH}/ {
    root ${PROJECT_DIR}/frontend/dist;
    try_files /index.html =404;
}
location ${BASE_PATH}/ {
    rewrite ^${BASE_PATH}/(.*)\$ /\$1 break;
    root ${PROJECT_DIR}/frontend/dist;
    try_files \$uri ${BASE_PATH}/index.html;
}
location ${BASE_PATH}/api/ {
    proxy_pass http://127.0.0.1:${BACKEND_PORT}/api/;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_connect_timeout 60s;
    proxy_send_timeout 300s;
    proxy_read_timeout 300s;
    send_timeout 300s;
}
EOF
# 8.2 80 端口：在 zhouyi_seg1_mob 的 server 块里加一行 include（**只加这一行**）
ZHOUYI_CONF="/etc/nginx/conf.d/zhouyi.conf"
if [ -f "${ZHOUYI_CONF}" ] && ! grep -q "ipa-v3-locations.conf" "${ZHOUYI_CONF}"; then
  cp "${ZHOUYI_CONF}" "${ZHOUYI_CONF}.bak.$(date +%Y%m%d-%H%M)"
  python3 - "${ZHOUYI_CONF}" "${NGINX_SNIPPET}" <<'PY'
import sys
conf, snippet = sys.argv[1], sys.argv[2]
s = open(conf, encoding='utf-8').read()
line = f"    include {snippet};\n"
if line in s:
    sys.exit(0)
# 插到 server 块的最后一个 '}' 之前
idx = s.rfind('}')
if idx == -1:
    sys.exit('找不到 server 块的结尾 ✗')
s = s[:idx] + line + s[idx:]
open(conf, 'w', encoding='utf-8', newline='\n').write(s)
print(f"    已在 {conf} 里加 include ✓")
PY
fi
# 8.3 8081 独立 server 块
cat > /etc/nginx/conf.d/ipa-v3.conf <<EOF
server {
    listen ${PUBLIC_PORT};
    server_name _;
    client_max_body_size 22m;
    include ${NGINX_SNIPPET};
    # 根路径跳到 /v3/（这套构建的资源全挂在 /v3 下）
    location = / {
        return 302 ${BASE_PATH}/;
    }
}
EOF
nginx -t
systemctl reload nginx

echo "=== 9. 自检 ==="
curl -s "http://127.0.0.1:${BACKEND_PORT}/healthz"; echo
curl -s -o /dev/null -w "80 端口子路径 %{http_code}\n" "http://127.0.0.1${BASE_PATH}/"
curl -s -o /dev/null -w "8081 端口子路径 %{http_code}\n" "http://127.0.0.1:${PUBLIC_PORT}${BASE_PATH}/"
curl -s -o /dev/null -w "API 代理 %{http_code}\n" "http://127.0.0.1${BASE_PATH}/api/auth/me"
# ⚠️ **深链必须单独测** —— 根路径能开不代表 SPA 回退对（rewrite 写错会 500 循环 ✗）
curl -s -o /dev/null -w "SPA 深链 %{http_code}\n" "http://127.0.0.1${BASE_PATH}/topics"
ASSET_PATH="$(curl -s "http://127.0.0.1${BASE_PATH}/" | grep -oE 'assets/[^"]+\.js' | head -1)"
ASSET_PATH="${BASE_PATH}/${ASSET_PATH}"
curl -s -o /dev/null -w "前端资源 %{http_code}\n" "http://127.0.0.1${ASSET_PATH}"
echo "完成 ✓ —— 入口 http://47.99.75.62${BASE_PATH}/ （安全组放行 ${PUBLIC_PORT} 后 http://47.99.75.62:${PUBLIC_PORT}${BASE_PATH}/ 也通）"
