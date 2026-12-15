#!/usr/bin/env bash
# IPAssistant_V3 生产部署脚本 —— 阿里云 ECS 47.99.75.62（Alibaba Cloud Linux 3，内存 1.8 GiB）
#
# 用法：
#   bash scripts/deploy-manual.sh <代码包.tar.gz> [项目目录]
# 例：
#   bash scripts/deploy-manual.sh ipa_v3.tar.gz /opt/ipassistant_v3
#
# ⚠️ **默认是根路径部署**（入口 http://47.99.75.62/）——
#    要子路径就 `DEPLOY_BASE_PATH=/v3 bash deploy-manual.sh ...`（前端也要用 VITE_BASE_PATH=/v3 构建）。
#
# 与 V2（scripts/deploy-manual.sh）的差异（2026-12-15 定）：
#   * **V3 不用向量库** → 不装 Qdrant、不碰 V2 的 qdrant.service；
#   * **复用现有 MySQL 9.2**（不重装、不改 /etc/my.cnf、不重启 mysqld）→ 另建库
#     `ipassistant_v3` + 账号 `ipa_v3`，与 V2 的 `ipa` 库**并存**；
#   * 后端端口 **8001**（8000 是 V2 的 ipassistant-api）→ systemd 服务 `ipassistant-v3-api`；
#   * 前端**接管 80 端口根路径**：
#     · 把原先占着 80 的站点配置（zhouyi_seg1_mob）**备份到 /opt/backups 后让位**——
#       两个 `listen 80` 的 default server 会让 nginx 报 duplicate ✗，必须移走；
#     · 另开 **8081** 独立 server 块（安全组放行 8081 后同样能访问）；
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
BASE_PATH="${DEPLOY_BASE_PATH:-}"          # 空 = 根路径（默认）；/v3 = 子路径
LOG_DIR="/opt/logs"
BACKUP_DIR="/opt/backups"
NGINX_CONF="/etc/nginx/conf.d/ipassistant-v3.conf"
NGINX_CONF_8081="/etc/nginx/conf.d/ipassistant-v3-8081.conf"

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
python3 - "${ENV_FILE}" "${DB_USER}" "${DB_PASSWORD}" "${DB_NAME}" <<'PY'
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
mkdir -p "${BACKUP_DIR}"
TS="$(date +%Y%m%d-%H%M)"
# 8.1 **让出 80 端口**：把别的 listen 80 的站点配置备份后移走
#     （两个 default server 会让 nginx 直接报 duplicate ✗ → 启动失败）
for f in /etc/nginx/conf.d/*.conf; do
  [ "$f" = "${NGINX_CONF}" ] && continue
  [ "$f" = "${NGINX_CONF_8081}" ] && continue
  if grep -qE "^[[:space:]]*listen[[:space:]]+80;" "$f"; then
    cp -a "$f" "${BACKUP_DIR}/$(basename "$f").${TS}.bak"
    rm -f "$f"
    echo "    80 端口旧站点已让位并备份：$f → ${BACKUP_DIR}/$(basename "$f").${TS}.bak"
  fi
done
# 8.2 清掉上一版子路径部署留下的东西（**旧文件名的 ipa-v3.conf 也要清** ——
#     它 include 了下面的片段，片段一删 nginx -t 就报 emerg ✗ → 必须一起移走）
rm -f /etc/nginx/snippets/ipa-v3-locations.conf
for legacy in /etc/nginx/conf.d/ipa-v3.conf /etc/nginx/conf.d/ipassistant-v3.conf; do
  if [ -f "$legacy" ]; then
    cp -a "$legacy" "${BACKUP_DIR}/$(basename "$legacy").${TS}.bak"
    rm -f "$legacy"
    echo "    旧版 V3 站点配置已移除并备份：$legacy"
  fi
done
# 8.3 写站点配置
# ⚠️ heredoc **不带引号**（要展开 ${PROJECT_DIR}/${BACKEND_PORT}）→ nginx 自己的 $ 变量必须转义（\$uri、\$host …）
if [ -z "${BASE_PATH}" ]; then
  # —— 根路径模式 ——
  cat > "${NGINX_CONF}" <<EOF
server {
    listen 80;
    server_name _;
    client_max_body_size 22m;
    root ${PROJECT_DIR}/frontend/dist;
    index index.html;

    location /api/ {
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

    # 带内容哈希的静态资源 → 长缓存（文件名带 hash → 内容变了文件名就变 ✅）
    location /assets/ {
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        try_files \$uri =404;
    }

    # index.html **绝不缓存** —— 否则换版本后浏览器还拿旧 HTML（2026-12-15 踩过：
    # 用户访问域名看到的还是上一个应用的页面 ✗）
    location = /index.html {
        add_header Cache-Control "no-cache, no-store, must-revalidate" always;
        add_header Pragma "no-cache" always;
        expires -1;
    }

    # SPA 回退：**不要写 \$uri/**（会命中目录索引 → 内部重定向 → 可能打回别的 location ✗）
    location / {
        try_files \$uri /index.html;
    }
}
EOF
  cat > "${NGINX_CONF_8081}" <<EOF
server {
    listen ${PUBLIC_PORT};
    server_name _;
    client_max_body_size 22m;
    root ${PROJECT_DIR}/frontend/dist;
    index index.html;

    location /api/ {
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

    location /assets/ {
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        try_files \$uri =404;
    }

    location = /index.html {
        add_header Cache-Control "no-cache, no-store, must-revalidate" always;
        add_header Pragma "no-cache" always;
        expires -1;
    }

    location / {
        try_files \$uri /index.html;
    }
}
EOF
else
  # —— 子路径模式（保留备用）——
  cat > "${NGINX_CONF}" <<EOF
server {
    listen 80;
    server_name _;
    client_max_body_size 22m;
    root ${PROJECT_DIR}/frontend/dist;
    index index.html;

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

    location = ${BASE_PATH}/ {
        try_files /index.html =404;
    }

    location ${BASE_PATH}/ {
        rewrite ^${BASE_PATH}/(.*)\$ /\$1 break;
        try_files \$uri ${BASE_PATH}/index.html;
    }
}
EOF
  cat > "${NGINX_CONF_8081}" <<EOF
server {
    listen ${PUBLIC_PORT};
    server_name _;
    client_max_body_size 22m;
    root ${PROJECT_DIR}/frontend/dist;
    index index.html;
    location / { return 302 ${BASE_PATH}/; }
}
EOF
fi
nginx -t
systemctl reload nginx
# ⚠️ reload 后**旧 worker 还会服务一会儿** → 立刻自检会读到**旧配置的假结果**
#    （实测：reload 后第一次自检 API 代理报 200、8081 报 302 → 实际应是 401/200 ✗）
sleep 2

echo "=== 9. 自检 ==="
curl -s "http://127.0.0.1:${BACKEND_PORT}/healthz"; echo
curl -s -o /dev/null -w "80 端口 %{http_code}\n" "http://127.0.0.1${BASE_PATH}/"
curl -s -o /dev/null -w "8081 端口 %{http_code}\n" "http://127.0.0.1:${PUBLIC_PORT}${BASE_PATH}/"
API_CODE="$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1${BASE_PATH}/api/auth/me")"
echo "API 代理 ${API_CODE}"
# ⚠️ 未登录时**必须**是 401；返回 200 说明请求落到 SPA 的 index.html 了（/api/ 没走代理）✗
[ "${API_CODE}" = "401" ] || { echo "    ✗ API 代理应返回 401，实际 ${API_CODE} —— /api/ 没转发到后端 ✗"; exit 1; }
# ⚠️ **深链必须单独测** —— 根路径能开不代表 SPA 回退对（rewrite 写错会 500 循环 ✗）
curl -s -o /dev/null -w "SPA 深链 %{http_code}\n" "http://127.0.0.1${BASE_PATH}/topics"
ASSET_PATH="$(curl -s "http://127.0.0.1${BASE_PATH}/" | grep -oE 'assets/[^"]+\.js' | head -1)"
ASSET_PATH="${BASE_PATH}/${ASSET_PATH}"
curl -s -o /dev/null -w "前端资源 %{http_code}\n" "http://127.0.0.1${ASSET_PATH}"
if [ -z "${BASE_PATH}" ]; then
  echo "完成 ✓ —— 入口 http://47.99.75.62/ （安全组放行 8081 后 http://47.99.75.62:8081/ 也通）"
else
  echo "完成 ✓ —— 入口 http://47.99.75.62${BASE_PATH}/"
fi
