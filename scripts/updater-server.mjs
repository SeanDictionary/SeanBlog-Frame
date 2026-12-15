/**
 * 一键更新代理（compose 服务 updater，复用 app 镜像）。
 *
 * 只监听 compose 内网 8080 端口，不对外暴露。职责单一：校验共享密钥后，
 * 在部署目录执行 install.sh（升级或回退），并把完整输出写入日志文件供后台实时读取。
 * 不接收任何会进入命令行的自由文本。
 *
 * 接口（均需请求头 x-update-token）：
 *   POST /run    { "mode": "upgrade" | "rollback" }
 *   GET  /status?offset=<n>   运行状态 + 日志第 n 字节之后的新内容
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createReadStream, promises as fs } from 'node:fs'
import { readFileSync } from 'node:fs'
import http from 'node:http'

const PORT = Number(process.env.UPDATER_PORT || 8080)
const DEPLOY_DIR = process.env.DEPLOY_DIR || '/deploy'
const SECRETS_DIR = process.env.SECRETS_DIRECTORY || '/run/secrets'
const LOG_PATH = `${DEPLOY_DIR}/.seanblog/update-output.log`
const MAX_LOG_BYTES = 2 * 1024 * 1024

let token = ''
try {
  token = readFileSync(`${SECRETS_DIR}/update_token`, 'utf8').trim()
} catch {
  console.error('[updater] update_token not found; all requests will be rejected')
}

let current = null // { id, mode, startedAt, finishedAt, exitCode, error }
// 日志写入串行化：stdout/stderr 的多个 appendFile 并发时在某些文件系统上会相互覆盖，按顺序排队写入
let writeQueue = Promise.resolve()
function appendLog(text) {
  writeQueue = writeQueue.then(() => fs.appendFile(LOG_PATH, text)).catch(() => undefined)
  return writeQueue
}

function readToken(req) {
  const header = req.headers['x-update-token']
  return typeof header === 'string' && token && header.length === token.length && header === token
}

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

async function readLog(offset) {
  let text = ''
  try {
    const stat = await fs.stat(LOG_PATH)
    const size = stat.size
    const start = Math.min(Math.max(0, offset || 0), size)
    if (size > start) {
      text = await new Promise((resolve, reject) => {
        let data = ''
        createReadStream(LOG_PATH, { encoding: 'utf8', start }).on('data', (chunk) => { data += chunk }).on('end', () => resolve(data)).on('error', reject)
      })
    }
    return { text, nextOffset: size }
  } catch {
    return { text: '', nextOffset: 0 }
  }
}

async function status() {
  const log = await readLog(0)
  return { ...current, logBytes: log.nextOffset }
}

async function startRun(mode, targetTag) {
  if (current && current.finishedAt === null) return false
  const id = randomUUID()
  current = { id, mode, startedAt: new Date().toISOString(), finishedAt: null, exitCode: null, error: null }
  await fs.mkdir(`${DEPLOY_DIR}/.seanblog`, { recursive: true })
  await fs.writeFile(LOG_PATH, '')

  const env = { ...process.env, PATH: process.env.PATH, UPDATER_RUN: '1' }
  if (mode === 'rollback') env.ROLLBACK = '1'
  // 后台指定了目标版本（如 0.7.8）时传给脚本；否则由脚本自行决定（latest）
  if (mode === 'upgrade' && targetTag) env.IMAGE_TAG = targetTag
  // 容器内无法访问宿主机端口，健康检查走 compose 服务名
  env.HEALTH_BASE = 'http://app:3000'
  // 使用与当前镜像配套的 install.sh，并同步到部署目录（curl | bash 安装的目录可能没有该文件）
  try { await fs.copyFile('/app/install.sh', `${DEPLOY_DIR}/install.sh`) } catch { /* 保留部署目录已有版本 */ }
  const child = spawn('bash', ['-c', 'bash install.sh'], { cwd: DEPLOY_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] })

  const append = (chunk) => {
    void appendLog(chunk.toString())
  }
  child.stdout.on('data', append)
  child.stderr.on('data', append)
  child.on('error', (error) => { current.error = error.message })
  child.on('close', (code) => {
    current.exitCode = code
    const finishedAt = new Date().toISOString()
    // 先把结束行真正写入日志，再标记结束，保证读取方看到 finishedAt 时日志已完整
    void appendLog(`\n[updater] ${mode} finished with exit code ${code} at ${finishedAt}\n`).then(() => { current.finishedAt = finishedAt })
  })
  return true
}

const server = http.createServer(async (req, res) => {
  if (!readToken(req)) return json(res, 403, { error: 'forbidden' })
  const url = new URL(req.url, 'http://localhost')

  if (req.method === 'POST' && url.pathname === '/run') {
    let body = ''
    for await (const chunk of req) { body += chunk; if (body.length > 4096) break }
    let mode = 'upgrade'
    let tag = null
    try {
      const parsed = JSON.parse(body || '{}')
      mode = parsed.mode ?? 'upgrade'
      tag = typeof parsed.targetTag === 'string' && /^[a-zA-Z0-9._-]{1,64}$/.test(parsed.targetTag) ? parsed.targetTag : null
    } catch { /* 使用默认 */ }
    if (mode !== 'upgrade' && mode !== 'rollback') return json(res, 400, { error: 'invalid mode' })
    return json(res, (await startRun(mode, tag)) ? 202 : 409, current)
  }

  if (req.method === 'GET' && url.pathname === '/status') {
    const offset = Number(url.searchParams.get('offset') || 0)
    const log = Number.isFinite(offset) ? await readLog(offset) : await readLog(0)
    return json(res, 200, { ...current, log: log.text, nextOffset: log.nextOffset })
  }

  return json(res, 404, { error: 'not found' })
})

server.listen(PORT, () => console.log(`[updater] listening on ${PORT}, deploy dir ${DEPLOY_DIR}`))
