#!/usr/bin/env bash
# 只发前端：本地构建 → 上传到服务器 → 原子换目录 → 自检。
# 用于「改了前端、后端没动」的场景（比 deploy-manual.sh 全量重部署快很多，且不重启后端）。
#
# 用法：
#   bash scripts/deploy-frontend.sh                 # 默认服务器/目录
#   SERVER_IP=1.2.3.4 bash scripts/deploy-frontend.sh
set -euo pipefail

SERVER_IP="${SERVER_IP:-47.99.75.62}"
SSH_USER="${SSH_USER:-root}"
SSH_PORT="${SSH_PORT:-22}"
PROJECT_DIR="${PROJECT_DIR:-/opt/ipassistant_v3}"
REMOTE_DIST="${PROJECT_DIR}/frontend/dist"
SSH=(ssh -o StrictHostKeyChecking=no -p "${SSH_PORT}")
SCP=(scp -o StrictHostKeyChecking=no -P "${SSH_PORT}")

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT}/frontend"

echo "=== 1. 本地构建（dist 含 public/ 下的 logo.png、favicon.png）==="
npm run build
test -f dist/index.html || { echo "构建产物缺失 dist/index.html"; exit 1; }
ls -1 dist

echo "=== 2. 上传到临时目录 ${REMOTE_DIST}_new ==="
"${SSH[@]}" "${SSH_USER}@${SERVER_IP}" "rm -rf ${REMOTE_DIST}_new && mkdir -p ${REMOTE_DIST}_new"
"${SCP[@]}" -r dist/. "${SSH_USER}@${SERVER_IP}:${REMOTE_DIST}_new/"

echo "=== 3. 原子换目录（旧目录留一份备份，7 天后自清）==="
"${SSH[@]}" "${SSH_USER}@${SERVER_IP}" "set -e
  rm -rf ${REMOTE_DIST}_old
  [ -d ${REMOTE_DIST} ] && mv ${REMOTE_DIST} ${REMOTE_DIST}_old || true
  mv ${REMOTE_DIST}_new ${REMOTE_DIST}
  find ${PROJECT_DIR}/frontend -maxdepth 1 -name 'dist_old_*' -mtime +7 -exec rm -rf {} + 2>/dev/null || true
  ls -1 ${REMOTE_DIST} | head -5"

echo "=== 4. 自检（静态文件无需 reload nginx）==="
sleep 1
CODE=$(curl -s -o /dev/null -w "%{http_code}" "http://${SERVER_IP}/")
echo "    首页 HTTP: ${CODE}"
curl -s "http://${SERVER_IP}/" | grep -o "<title>[^<]*</title>" || true
curl -s -o /dev/null -w "    favicon.png HTTP: %{http_code}\n" "http://${SERVER_IP}/favicon.png"
curl -s -o /dev/null -w "    logo.png   HTTP: %{http_code}\n" "http://${SERVER_IP}/logo.png"
curl -s -o /dev/null -w "    API 未登录应 401，实际: %{http_code}\n" "http://${SERVER_IP}/api/auth/me"

echo "=== 完成 ✓ ==="
