#!/bin/sh
set -eu

secrets_dir=${SECRETS_DIRECTORY:-/run/secrets}
postgres_password=$(cat "$secrets_dir/postgres_password")
export AUTH_SECRET=$(cat "$secrets_dir/auth_secret")
export DATABASE_URL="postgresql://postgres:${postgres_password}@db:5432/seanblog_frame?schema=public"

if [ ! -s ./themes/seanblog-default/theme.yaml ]; then
  mkdir -p ./themes/seanblog-default
  cp -r ./theme-seed/seanblog-default/. ./themes/seanblog-default/
fi

# 数据库迁移失败时不再直接退出（否则容器会崩溃循环、前台 502 且无从排查），
# 而是以“维护模式”启动：proxy 对所有请求返回 503 提示，/api/health 报告
# migration-failed，install.sh 据此提示回退。数据库结构不可信，跳过后续初始化。
if npx prisma migrate deploy; then
  unset SB_MIGRATION_FAILED || true
else
  echo "[start-production] database migration failed, starting in maintenance mode (SB_MIGRATION_FAILED=1)" >&2
  export SB_MIGRATION_FAILED=1
  exec node server.js
fi

node scripts/initialize-admin.mjs
node scripts/initialize-content.mjs
exec node server.js
