#!/usr/bin/env bash
# SeanBlog Frame 一键安装 / 升级 / 回退脚本。
#
# 用法（任意空目录执行即可）：
#   curl -fsSL https://raw.githubusercontent.com/SeanDictionary/SeanBlog-Frame/main/install.sh | bash
# 或本地：
#   bash install.sh                 # 安装或升级到最新版（只更新 app，数据库容器不动）
#   bash install.sh --check         # 只检查：当前版本、目标版本、将更新的服务，不做任何改动
#   IMAGE_TAG=0.7.8 bash install.sh # 安装/切换到指定版本
#   SERVICES="app db" bash install.sh # 同时更新数据库镜像（默认只更新 app 与更新代理）
#   ROLLBACK=1 bash install.sh      # 回退到上一次升级前的版本
# 自定义对外端口（默认 3000，仅改宿主机映射，容器内固定 3000）：
#   APP_PORT=8080 bash install.sh
#
# 行为：
#   - 检查 docker / docker compose / curl
#   - 当前目录无 docker-compose.yml 时自动从仓库下载；有则同步为最新版（本地改动会先备份）
#   - 升级前自动备份：数据库（pg_dump）与 content / uploads / themes 三个卷，保存在
#     ./backups/<时间戳>/，默认保留最近 5 份（KEEP_BACKUPS 可调）
#   - 拉取指定服务（默认 app）的镜像并重建，记录升级前的镜像标签，用于回退
#   - 等待 /api/health 就绪；数据库迁移失败时应用以维护模式启动，脚本会提示回退命令
#   - 打印版本变化、是否真的拉到新镜像、待运行的升级任务数、首次安装的管理员密码提示
#   - 每次升级在 .seanblog/upgrade.log 留一行记录
#
# 输出规范（后台「任务」按此解析运行输出，改动输出函数时保持一致）：
#   log  → `==> `  步骤标题        warn → `!  `  警告        die → `!! `  错误（随后退出）
#   其余输出为普通文本；只含 = 的行显示为分隔线。
#
# 代理：
#   服务器通过 HTTP 代理出网时，从登录环境读取 HTTPS_PROXY / HTTP_PROXY 并写入 .env；
#   在后台一键更新（updater 容器内执行本脚本）时，回环地址的代理会自动换成
#   host.docker.internal，代理需监听 Docker 网桥地址并允许局域网连接。

set -euo pipefail

REPO="SeanDictionary/SeanBlog-Frame"
RAW="${INSTALL_RAW_BASE:-https://raw.githubusercontent.com/$REPO/main}" # compose 下载地址，可用 INSTALL_RAW_BASE 覆盖
COMPOSE_FILE="docker-compose.yml"
ENV_FILE=".env"
# 健康检查地址：宿主机执行时用 127.0.0.1:端口；在 updater 容器内执行时用 compose 服务名（HEALTH_BASE 由 updater 注入）
HEALTH_URL="${HEALTH_BASE:-http://127.0.0.1:${APP_PORT:-3000}}/api/health"
HEALTH_TIMEOUT=180   # 等待应用就绪的最长秒数
SERVICES="${SERVICES:-app updater secrets}"   # 本次要更新的服务；首次安装自动改为全部
                                           # updater / secrets 幂等：确保更新代理存在、密钥齐全
KEEP_BACKUPS="${KEEP_BACKUPS:-5}"    # 备份保留份数
STATE_DIR=".seanblog"
PREV_TAG_FILE="$STATE_DIR/previous-tag"
PREV_IMAGE_FILE="$STATE_DIR/previous-image"   # 升级前运行容器的镜像 ID（回退时精确还原，不依赖可能滚动的标签）
PREV_VERSION_FILE="$STATE_DIR/previous-version"
UPGRADE_LOG="$STATE_DIR/upgrade.log"
BACKUP_ROOT="backups"
CHECK_ONLY=0
ROLLBACK="${ROLLBACK:-0}"
for arg in "$@"; do
  case "$arg" in
    --check|-n) CHECK_ONLY=1 ;;
    --rollback) ROLLBACK=1 ;;
    -h|--help) sed -n '2,24p' "$0"; exit 0 ;;
    *) die "未知参数：$arg（可用：--check、--rollback）" ;;
  esac
done

c_bold=$'\033[1m'; c_green=$'\033[32m'; c_yellow=$'\033[33m'; c_red=$'\033[31m'; c_reset=$'\033[0m'
[ -t 1 ] || { c_bold=''; c_green=''; c_yellow=''; c_red=''; c_reset=''; }

log() { printf '%s==>%s %s\n' "$c_bold" "$c_reset" "$*"; }
warn() { printf '%s! %s %s\n' "$c_yellow" "$c_reset" "$*"; }
die() { printf '%s!!%s %s\n' "$c_red" "$c_reset" "$*" >&2; exit 1; }

health_version() {
  curl -sf "$HEALTH_URL" 2>/dev/null | sed -n 's/.*"version":"\([^"]*\)".*/\1/p' | head -1
}
health_field() {
  curl -s "$HEALTH_URL" 2>/dev/null | sed -n "s/.*\"$1\":\([^,}]*\).*/\1/p" | head -1
}
current_tag() {
  [ -f "$ENV_FILE" ] || { echo latest; return; }
  local tag
  tag=$(sed -n 's/^IMAGE_TAG=//p' "$ENV_FILE" 2>/dev/null | tail -1 | tr -d '"' | tr -d "'" | tr -d '\r')
  echo "${tag:-latest}"
}
write_tag() {
  local tag="$1"
  mkdir -p "$STATE_DIR"
  touch "$ENV_FILE"
  if grep -q '^IMAGE_TAG=' "$ENV_FILE"; then
    sed -i.bak "s/^IMAGE_TAG=.*/IMAGE_TAG=$tag/" "$ENV_FILE" && rm -f "$ENV_FILE.bak"
  else
    printf '\n# 由 install.sh 维护：当前运行的镜像版本，用于回退\nIMAGE_TAG=%s\n' "$tag" >> "$ENV_FILE"
  fi
  # 通过环境变量指定的镜像名 / 端口同样持久化，之后 updater 或手动 compose 命令才能使用相同的值
  # 用 if 而非 && 链：set -e 下函数末尾的 false 会让整个脚本退出
  if [ -n "${IMAGE_NAME:-}" ]; then persist_env IMAGE_NAME "$IMAGE_NAME"; fi
  if [ -n "${APP_PORT:-}" ]; then persist_env APP_PORT "$APP_PORT"; fi
  if [ -n "${INSTALL_RAW_BASE:-}" ]; then persist_env INSTALL_RAW_BASE "$INSTALL_RAW_BASE"; fi
  if [ "${UPDATER_RUN:-}" != "1" ]; then persist_env HOST_DEPLOY_DIR "$PWD"; fi
  # 服务器通过 HTTP 代理出网时（如 mihomo），把代理设置持久化，updater 容器内下载 compose 才能复用
  if [ -n "${HTTPS_PROXY:-}" ]; then persist_env HTTPS_PROXY "$HTTPS_PROXY"; fi
  if [ -n "${HTTP_PROXY:-}" ]; then persist_env HTTP_PROXY "$HTTP_PROXY"; fi
  if [ -n "${NO_PROXY:-}" ]; then persist_env NO_PROXY "$NO_PROXY"; fi
  # updater 容器内 127.0.0.1 / localhost 指向容器自身：代理主机是回环地址时，
  # 为容器单独记录一份指向宿主机的地址（host.docker.internal，由 compose 的 extra_hosts 解析）
  if [ "${UPDATER_RUN:-}" != "1" ]; then
    if [ -n "${HTTPS_PROXY:-}" ]; then persist_env UPDATER_HTTPS_PROXY "$(to_updater_proxy "$HTTPS_PROXY")"; fi
    if [ -n "${HTTP_PROXY:-}" ]; then persist_env UPDATER_HTTP_PROXY "$(to_updater_proxy "$HTTP_PROXY")"; fi
  fi
}
# 把代理地址中的回环主机替换为 host.docker.internal，其余原样返回
to_updater_proxy() {
  local scheme="${1%%://*}" rest="${1#*://}" hostport userinfo=""
  hostport="${rest%%/*}"
  # 去掉可能存在的用户名密码部分（user:pass@host:port）
  case "$hostport" in *@*) userinfo="${hostport%%@*}@"; hostport="${hostport#*@}" ;; esac
  case "$hostport" in
    127.0.0.1:*|localhost:*|\[::1\]:*) printf '%s://%shost.docker.internal:%s' "$scheme" "$userinfo" "${hostport##*:}" ;;
    *) printf '%s' "$1" ;;
  esac
}
# 把 KEY=VALUE 写入 .env（已存在则替换），供后续 docker compose 命令沿用
persist_env() {
  local key="$1" value="$2"
  mkdir -p "$STATE_DIR"
  touch "$ENV_FILE"
  if grep -q "^$key=" "$ENV_FILE"; then
    sed -i.bak "s|^$key=.*|$key=$value|" "$ENV_FILE" && rm -f "$ENV_FILE.bak"
  else
    printf '%s=%s\n' "$key" "$value" >> "$ENV_FILE"
  fi
}
append_upgrade_log() {
  mkdir -p "$STATE_DIR"
  printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$1" "$2" "$3" "$4" "$5" >> "$UPGRADE_LOG"
}

# --- 1. 依赖检查 ---
command -v docker >/dev/null 2>&1 || die "未检测到 docker，请先安装 Docker。"
docker compose version >/dev/null 2>&1 || die "未检测到 docker compose 子命令，需 Docker Compose v2。"
command -v curl >/dev/null 2>&1 || die "未检测到 curl，请先安装。"

# --- 2. 准备 compose 文件（始终与仓库最新版同步）---
# 升级时新版本可能新增卷/服务/环境变量（如 seanblog_uploads 卷），仅判断本地
# 文件是否存在会沿用过期版本，导致新镜像需要的挂载不生效。这里始终拉取最新版
# 比对：本地有改动则备份后替换，相同则跳过；离线时回退到本地版本。
# compose 只从仓库 raw 地址下载；下载失败视为网络问题，直接报错停止（不使用其他来源）。
ensure_compose() {
  local tmp="${COMPOSE_FILE}.tmp.$$"
  if ! curl -fsSL "$RAW/$COMPOSE_FILE" -o "$tmp"; then
    rm -f "$tmp"
    echo "" >&2
    echo "!! 无法从 $RAW/$COMPOSE_FILE 下载 docker-compose.yml，已停止。" >&2
    if [ "${UPDATER_RUN:-}" = "1" ] && [ -n "${HTTPS_PROXY:-}" ]; then
      echo "   当前在更新容器内通过代理 $HTTPS_PROXY 出网，但连不上代理。" >&2
      echo "   代理若只监听 127.0.0.1，需要改为监听 Docker 网桥地址并允许局域网连接，" >&2
      echo "   然后在部署目录执行 docker compose up -d updater 重试。" >&2
    else
      echo "   请检查服务器网络（raw.githubusercontent.com 是否可达）后重试。" >&2
    fi
    exit 1
  fi
  if [ ! -f "$COMPOSE_FILE" ]; then
    mv -f "$tmp" "$COMPOSE_FILE"
    log "已下载 $COMPOSE_FILE"
  elif cmp -s "$COMPOSE_FILE" "$tmp"; then
    rm -f "$tmp"
    log "本地 $COMPOSE_FILE 已是最新"
  else
    local backup="${COMPOSE_FILE}.bak.$(date +%Y%m%d%H%M%S)"
    cp -f "$COMPOSE_FILE" "$backup"
    mv -f "$tmp" "$COMPOSE_FILE"
    warn "本地 $COMPOSE_FILE 与仓库不同，已备份为 $backup 并更新为仓库版本（如需保留本地改动可从备份恢复）"
  fi
}
ensure_compose

# --- 3. 判断安装 / 升级 / 回退，确定目标版本 ---
old_version="$(health_version || true)"
first_install=0
if [ -z "$old_version" ] && ! docker compose ps --status running --services 2>/dev/null | grep -qx app; then
  first_install=1
fi

prev_tag="$(cat "$PREV_TAG_FILE" 2>/dev/null || true)"
cur_tag="$(current_tag)"
prev_image="$(cat "$PREV_IMAGE_FILE" 2>/dev/null || true)"
prev_version="$(cat "$PREV_VERSION_FILE" 2>/dev/null || true)"
rollback_tag="rollback-$(date +%Y%m%d%H%M%S)"
if [ "$ROLLBACK" -eq 1 ]; then
  if [ "$first_install" -eq 1 ]; then die "当前未安装，无需回退。"; fi
  if [ -n "${IMAGE_TAG:-}" ]; then
    target_tag="$IMAGE_TAG"
  elif [ -n "$prev_image" ] && docker image inspect "$prev_image" >/dev/null 2>&1; then
    # 优先还原升级前记录的镜像 ID：给它打一个本地标签供 compose 使用，拉取时该标签只存在于本地
    image_name="${IMAGE_NAME:-ghcr.io/seandictionary/seanblog-frame}"
    docker tag "$prev_image" "$image_name:$rollback_tag"
    target_tag="$rollback_tag"
    export ROLLBACK_LOCAL_IMAGE=1
  elif [ -n "$prev_tag" ]; then
    target_tag="$prev_tag"
    warn "没有升级前镜像的记录，按标签 $prev_tag 回退；若该标签已指向新镜像，回退可能不会生效"
  else
    die "没有可回退的版本记录（$PREV_IMAGE_FILE / $PREV_TAG_FILE 不存在）。可手动指定：IMAGE_TAG=<版本> bash install.sh --rollback"
  fi
elif [ -n "${IMAGE_TAG:-}" ]; then
  target_tag="$IMAGE_TAG"
else
  target_tag="latest"
fi

services="$SERVICES"
[ "$first_install" -eq 1 ] && services="app updater db secrets"

echo ""
log "模式：$([ "$ROLLBACK" -eq 1 ] && echo 回退 || ([ "$first_install" -eq 1 ] && echo 首次安装 || echo 升级))"
printf '  当前运行版本：%s\n' "${old_version:-未运行}"
printf '  当前镜像标签：%s\n' "$cur_tag"
printf '  目标镜像标签：%s\n' "$target_tag"
[ "$ROLLBACK" -eq 1 ] && [ -n "$prev_version" ] && printf '  将回退到版本：%s\n' "$prev_version"
printf '  将更新的服务：%s\n' "$services"
if [ "$ROLLBACK" -eq 0 ] && [ "$first_install" -eq 0 ] && [ "$target_tag" = "$cur_tag" ] && [ "$target_tag" != "latest" ]; then
  warn "目标标签与当前标签相同（$target_tag）：只会重新拉取该标签的镜像，通常不会变化。"
fi

# 数据库镜像是否会在本次更新中变化（仅在包含 db 时提示）
if printf '%s' "$services" | grep -qw db && [ "$first_install" -eq 0 ]; then
  db_local=$(docker image inspect --format '{{index .RepoDigests 0}}' postgres:16-alpine 2>&1)
  db_remote=$(docker manifest inspect postgres:16-alpine 2>&1 | sed -n 's/.*"digest": *"\(sha256:[a-f0-9]*\)".*/\1/p' | head -1)
  if [ -n "$db_local" ] && [ -n "$db_remote" ]; then
    case "$db_local" in *"$db_remote") printf '  数据库镜像：%s已是最新%s\n' "$c_green" "$c_reset" ;; *) printf '  数据库镜像：%s有新版本，本次将重建数据库容器（数据在卷中不受影响）%s\n' "$c_yellow" "$c_reset" ;; esac
  fi
fi
echo ""

if [ "$CHECK_ONLY" -eq 1 ]; then
  log "检查模式：未做任何改动。去掉 --check 执行。"
  exit 0
fi

# --- 4. 升级前备份（回退与首次安装不需要）---
if [ "$ROLLBACK" -eq 0 ] && [ "$first_install" -eq 0 ]; then
  stamp="$(date +%Y%m%d-%H%M%S)"
  backup_dir="$BACKUP_ROOT/$stamp"
  mkdir -p "$backup_dir"
  log "备份到 $backup_dir（数据库 + content / uploads / themes 卷）"
  backup_failed=0
  if docker compose exec -T db pg_dump -U postgres seanblog_frame | gzip > "$backup_dir/db.sql.gz"; then
    printf '  数据库：%s\n' "$(du -h "$backup_dir/db.sql.gz" | cut -f1)"
  else
    warn "数据库导出失败"; backup_failed=1
  fi
  for vol in content uploads themes; do
    volume=$(docker volume ls --filter "name=seanblog_${vol}$" -q | head -1)
    if [ -z "$volume" ]; then warn "未找到卷 seanblog_${vol}，跳过"; continue; fi
    # docker -v 挂载的是宿主机路径：在 updater 容器内执行时要用宿主机上的部署目录（HOST_DEPLOY_DIR）
    if docker run --rm -v "$volume":/data:ro -v "${HOST_DEPLOY_DIR:-$PWD}/$backup_dir":/out alpine tar czf "/out/${vol}.tgz" -C /data .; then
      printf '  %-8s：%s\n' "$vol" "$(du -h "$backup_dir/${vol}.tgz" | cut -f1)"
    else
      warn "卷 $vol 备份失败"; backup_failed=1
    fi
  done
  { printf 'date=%s\nfrom_version=%s\nfrom_tag=%s\nto_tag=%s\n' "$stamp" "${old_version:-}" "$cur_tag" "$target_tag"; } > "$backup_dir/meta.txt"
  if [ "$backup_failed" -ne 0 ] && [ "${FORCE:-0}" != "1" ]; then
    die "备份未完整，已中止升级。排查后重试，或 FORCE=1 bash install.sh 跳过备份。"
  fi
  # 只保留最近 N 份
  ls -1dt "$BACKUP_ROOT"/*/ 2>/dev/null | tail -n +"$((KEEP_BACKUPS + 1))" | while read -r old; do rm -rf "$old"; done
fi

# --- 5. 写入目标标签（升级前标签在切换前才记录，失败路径不覆盖回退点）---
write_tag "$target_tag"

# --- 6. 拉取镜像并启动 ---
start_started=$(date +%s)
if [ "${ROLLBACK_LOCAL_IMAGE:-0}" = "1" ]; then
  log "回退使用本地保留的升级前镜像，跳过拉取"
else
  log "拉取镜像（首次部署会下载镜像，耗时较长）"
fi
if [ "${ROLLBACK_LOCAL_IMAGE:-0}" != "1" ] && ! docker compose pull $services; then
  echo "" >&2
  echo "!! 镜像拉取失败（目标标签 $target_tag），已停止；正在运行的容器与数据未被改动。" >&2
  write_tag "$cur_tag"
  append_upgrade_log "$([ "$ROLLBACK" -eq 1 ] && echo rollback || echo upgrade)" "$cur_tag" "$target_tag" "PULL_FAILED" "$(( $(date +%s) - start_started ))s"
  exit 1
fi

# 首次安装 / 回退：直接启动（回退目标为已运行过的版本）。升级：先用新镜像起候选容器做健康验证，
# 通过后再替换正在运行的容器；候选验证失败时删除候选容器，旧容器不受影响。
if [ "$ROLLBACK" -eq 0 ] && [ "$first_install" -eq 0 ]; then
  # 迁移预检（只读）：用新镜像的 Prisma 检查线上数据库与迁移历史是否一致、是否有失败的迁移记录。
  # 不修改数据库。注意：prisma migrate status 在"有待执行的新迁移"时退出码同样非 0，而这是升级的
  # 正常情况（切换后由 migrate deploy 执行），因此按输出内容判定：只有出现真正的错误才停止。
  log "用新镜像检查数据库迁移状态（只读，不改动数据库）"
  migrate_status_output="$(docker compose run --rm --no-deps --entrypoint /bin/sh app -c '
    export DATABASE_URL="postgresql://postgres:$(cat "$SECRETS_DIRECTORY/postgres_password")@db:5432/seanblog_frame?schema=public"
    cd /app && npx prisma migrate status 2>&1
  ')" || true
  printf '%s\n' "$migrate_status_output"
  if printf '%s' "$migrate_status_output" | grep -qiE 'following migration[^:]*:? *(has|have) failed|failed to|error|P10[0-9]{2}|drift|not found in|cannot|ECONNREFUSED|ENOTFOUND'; then
    echo "" >&2
    echo "!! 数据库迁移预检未通过（见上方 Prisma 输出），已停止；正在运行的容器与数据库未被改动。" >&2
    write_tag "$cur_tag"
    append_upgrade_log upgrade "$cur_tag" "$target_tag" "MIGRATION_PRECHECK_FAILED" "$(( $(date +%s) - start_started ))s"
    exit 1
  fi
  if printf '%s' "$migrate_status_output" | grep -q 'have not yet been applied'; then
    log "检测到新版本包含待执行的数据库迁移，切换时将自动执行"
  fi

  log "使用新镜像启动候选容器进行健康验证（不影响正在运行的容器）"
  docker rm -f seanblog-app-candidate >/dev/null 2>&1 || true
  if ! docker compose run -d --no-deps --name seanblog-app-candidate --entrypoint /bin/sh app -c "cd /app && exec node server.js"; then
    echo "" >&2
    echo "!! 候选容器启动失败，已停止；正在运行的容器与数据未被改动。" >&2
    write_tag "$cur_tag"
    append_upgrade_log upgrade "$cur_tag" "$target_tag" "CANDIDATE_START_FAILED" "$(( $(date +%s) - start_started ))s"
    exit 1
  fi
  candidate_ok=0
  elapsed=0
  while [ "$elapsed" -lt 60 ]; do
    if docker exec seanblog-app-candidate node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
      candidate_ok=1; break
    fi
    sleep 2
    elapsed=$((elapsed + 2))
  done
  if [ "$candidate_ok" -ne 1 ]; then
    echo "" >&2
    echo "!! 新镜像候选容器未通过健康检查，日志如下：" >&2
    docker logs seanblog-app-candidate >&2 2>&1 || true
    docker rm -f seanblog-app-candidate >/dev/null 2>&1 || true
    echo "!! 已停止；正在运行的容器与数据未被改动。" >&2
    write_tag "$cur_tag"
    append_upgrade_log upgrade "$cur_tag" "$target_tag" "CANDIDATE_UNHEALTHY" "$(( $(date +%s) - start_started ))s"
    exit 1
  fi
  log "候选容器健康，开始切换"
fi

# 回退点：只有在镜像拉取、迁移预检、候选验证都通过后，才把升级前的标签记为可回退版本
if [ "$ROLLBACK" -eq 0 ] && [ "$first_install" -eq 0 ]; then
  mkdir -p "$STATE_DIR"
  echo "$cur_tag" > "$PREV_TAG_FILE"
  docker inspect seanblog-app --format '{{.Image}}' > "$PREV_IMAGE_FILE" 2>/dev/null || true
  echo "${old_version:-}" > "$PREV_VERSION_FILE"
fi

if [ "$ROLLBACK" -eq 1 ]; then
  docker compose up -d app
elif [ "${UPDATER_RUN:-}" = "1" ]; then
  # 由 updater 容器发起时不能重建 updater 自身（会杀掉正在执行的脚本），只重建 app / secrets
  docker compose up -d app secrets
else
  docker compose up -d $services
fi

# --- 7. 等待应用就绪 ---
log "等待应用就绪（最长 ${HEALTH_TIMEOUT}s）"
elapsed=0
ready=0
health_body=""
while [ "$elapsed" -lt "$HEALTH_TIMEOUT" ]; do
  health_body="$(curl -s "$HEALTH_URL" 2>/dev/null || true)"
  if printf '%s' "$health_body" | grep -q '"status":"ok"'; then ready=1; break; fi
  if printf '%s' "$health_body" | grep -q 'migration-failed'; then break; fi
  sleep 1
  elapsed=$((elapsed + 1))
  [ $((elapsed % 10)) -eq 0 ] && printf '  已等待 %ss...\n' "$elapsed"
done
new_version="$(health_version || true)"
duration=$(( $(date +%s) - start_started ))

if [ "$ready" -ne 1 ]; then
  if printf '%s' "$health_body" | grep -q 'migration-failed'; then
    warn "数据库迁移失败，应用已进入维护模式（前台返回 503）。"
    printf '  查看原因：docker compose logs app\n'
    [ -n "$prev_tag" ] && printf '  回退到上一版本：%sROLLBACK=1 bash install.sh%s\n' "$c_bold" "$c_reset"
  else
    warn "应用未在 ${HEALTH_TIMEOUT}s 内就绪。查看日志：docker compose logs app"
    [ -n "$prev_tag" ] && printf '  如需回退：%sROLLBACK=1 bash install.sh%s\n' "$c_bold" "$c_reset"
  fi
  append_upgrade_log "$([ "$ROLLBACK" -eq 1 ] && echo rollback || echo upgrade)" "$cur_tag" "$target_tag" "FAILED" "${duration}s"
  exit 1
fi

if [ "$ROLLBACK" -eq 0 ] && [ "$first_install" -eq 0 ]; then
  docker rm -f seanblog-app-candidate >/dev/null 2>&1 || true
fi
pending_tasks="$(printf '%s' "$health_body" | sed -n 's/.*"pendingTasks":\([0-9]*\).*/\1/p' | head -1)"
append_upgrade_log "$([ "$ROLLBACK" -eq 1 ] && echo rollback || ([ "$first_install" -eq 1 ] && echo install || echo upgrade))" "$cur_tag" "$target_tag" "OK" "${duration}s"

# --- 8. 抓取并打印首次管理员密码 ---
pw=$(docker compose logs app 2>/dev/null | grep -E 'Password:' | tail -1 | awk '{print $NF}' || true)

echo ""
printf '%s==> 镜像 %s 已启动%s\n' "$c_green" "$target_tag" "$c_reset"
printf '\n'
printf '%s================== SeanBlog Frame ==================%s\n' "$c_green" "$c_reset"
if [ -n "$new_version" ]; then
  if [ -z "$old_version" ]; then
    printf '版本    ：%s首次安装 v%s%s\n' "$c_bold" "$new_version" "$c_reset"
  elif [ "$old_version" != "$new_version" ]; then
    printf '版本    ：%s%s v%s → v%s%s\n' "$c_bold" "$([ "$ROLLBACK" -eq 1 ] && echo 已回退 || echo 已升级)" "$old_version" "$new_version" "$c_reset"
  else
    printf '版本    ：%s已运行 v%s（未变化）%s\n' "$c_bold" "$new_version" "$c_reset"
  fi
fi
if [ -n "$pw" ]; then
  printf '管理员账号已创建（%s仅本次显示，请立即保存%s）：\n' "$c_bold" "$c_reset"
  printf '  用户名：admin\n'
  printf '  密码 ：%s\n' "$pw"
else
  printf '管理员账号已存在（首次安装时已输出密码，无法再次查看）。\n'
  printf '  如需重置：docker compose exec app node scripts/reset-admin-password.mjs\n'
fi
if [ "$ROLLBACK" -eq 0 ] && [ -n "$pending_tasks" ] && [ "$pending_tasks" != "0" ]; then
  printf '\n'
  printf '%s升级任务：%s后台有 %s 个内容迁移任务待运行，请登录后台 →「任务」逐个运行。%s\n' "$c_yellow" "$c_reset" "$pending_tasks" "$c_reset"
fi
printf '\n'
printf '后台地址：http://localhost:%s/admin （本机）\n' "${APP_PORT:-3000}"
printf '          http://<服务器IP>:%s/admin （远程）\n' "${APP_PORT:-3000}"
printf '\n'
printf '下一步：登录后台「站点信息」设置真实域名（如 https://blog.example.com），保存即生效。\n'
printf '\n'
printf '常用命令：\n'
printf '  实时日志：docker compose logs -f app\n'
printf '  升级    ：bash install.sh 或后台侧边栏版本号 →「立即更新」（只更新应用；SERVICES="app db" 可同时更新数据库镜像）\n'
printf '  检查    ：bash install.sh --check（不改动任何东西）\n'
printf '  回退    ：ROLLBACK=1 bash install.sh（回到上一次升级前的版本）\n'
printf '  备份    ：%s/（每次升级前自动备份，保留 %s 份）\n' "$BACKUP_ROOT" "$KEEP_BACKUPS"
printf '  升级记录：%s\n' "$UPGRADE_LOG"
printf '%s====================================================%s\n' "$c_green" "$c_reset"
