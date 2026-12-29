/**
 * 平台访问统计埋点脚本（客户端，纯 vanilla JS，无依赖）
 *
 * 由 src/lib/theme/render-service.ts 经 platform_enhance 注入到所有公开主题页，
 * 主题包无需引用。逻辑与已移除的 React 版 AnalyticsTracker 对齐，
 * 客户端身份生成与 src/lib/client/identity.ts 保持逐字一致
 * （localStorage key、fingerprint / hardware JSON 格式），
 * 以保证评论与访问共享同一 visitorId，且后台指纹/硬件聚合不漂移。
 *
 * 公开页为传统 MPA（route.ts + Handlebars），每个页面独立加载，
 * 因此在 pagehide / visibilitychange→hidden 时为当前页发送一个事件。
 */
;(function () {

  // 为同源 POST 请求附加访客标识请求头（评论提交等），与访问事件共用同一 visitorId。
  // 放在统计脚本而非业务脚本里，业务脚本（enhance.js）的请求体保持只含业务字段。
  var nativeFetch = window.fetch
  if (nativeFetch) {
    window.fetch = function (input, init) {
      try {
        var url = typeof input === 'string' ? input : (input && input.url) || ''
        var method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase()
        if (method === 'POST' && url && new URL(url, location.href).origin === location.origin) {
          var headers = new Headers((init && init.headers) || (typeof input !== 'string' && input && input.headers) || undefined)
          if (!headers.has('X-SB-Visitor')) {
            var vid = getVisitorId()
            if (vid) headers.set('X-SB-Visitor', vid)
          }
          init = Object.assign({}, init || {}, { headers: headers })
        }
      } catch {}
      return nativeFetch.call(this, input, init)
    }
  }

  // localStorage 键名，与 src/lib/client/identity.ts 一致。getVisitorId 依赖它，缺失时访客标识恒为 null。
  var VISITOR_STORAGE_KEY = 'seanblog:analytics-visitor-id'

  function getVisitorId() {
    try {
      var existing = window.localStorage.getItem(VISITOR_STORAGE_KEY)
      if (existing) return existing
      var value = (crypto && crypto.randomUUID) ? crypto.randomUUID() : null
      if (!value) return null
      window.localStorage.setItem(VISITOR_STORAGE_KEY, value)
      return value
    } catch {
      return null
    }
  }

  function getBrowserFingerprint() {
    try {
      return JSON.stringify({
        language: navigator.language,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        screenWidth: window.screen.width,
        screenHeight: window.screen.height,
        devicePixelRatio: window.devicePixelRatio,
      })
    } catch {
      return null
    }
  }

  function normalizeGpu(raw) {
    var s = String(raw).trim()
    var angle = s.match(/^ANGLE\s*\((.*)\)$/i)
    if (angle) s = angle[1].trim()
    s = s.replace(/^[A-Za-z0-9]+,\s*/i, '')
    s = s.replace(/\s*(Direct3D.*|OpenGL ES.*|OpenGL.*|Metal.*|Vulkan.*|, D3D.*)$/i, '')
    s = s.replace(/\s*\(0x[0-9a-fA-F]+\)/g, '')
    s = s.trim()
    var meaningful = /\d|GeForce|Radeon|Arc|Iris|UHD|HD Graphics|Apple M|Apple GPU|Mali|Adreno/i
    return meaningful.test(s) ? s : String(raw)
  }

  function getGpuInfo() {
    try {
      var canvas = document.createElement('canvas')
      var gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl')
      if (!gl) return null
      var renderer = null
      var ext = gl.getExtension('WEBGL_debug_renderer_info')
      if (ext) renderer = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
      if (!renderer) renderer = gl.getParameter(gl.RENDERER)
      var r = renderer ? String(renderer) : null
      return r ? normalizeGpu(r) : null
    } catch {
      return null
    }
  }

  function getHardwareSummary() {
    try {
      var data = {}
      if (typeof navigator.hardwareConcurrency === 'number') {
        data.cores = navigator.hardwareConcurrency
      }
      if ('deviceMemory' in navigator && typeof navigator.deviceMemory === 'number') {
        data.memory = navigator.deviceMemory
      }
      var gpu = getGpuInfo()
      if (gpu) data.gpu = gpu
      return JSON.stringify(data)
    } catch {
      return null
    }
  }

  function getContent(path) {
    var articleMatch = path.match(/^\/articles\/([^/]+)/)
    if (articleMatch) return { contentType: 'article', slug: decodeURIComponent(articleMatch[1]) }

    var categoryMatch = path.match(/^\/categories\/([^/]+)/)
    if (categoryMatch) return { contentType: 'category', slug: decodeURIComponent(categoryMatch[1]) }

    var tagMatch = path.match(/^\/tags\/([^/]+)/)
    if (tagMatch) return { contentType: 'tag', slug: decodeURIComponent(tagMatch[1]) }

    return { contentType: 'page', slug: null }
  }

  var startedAt = Date.now()
  var fullPath = location.pathname + (location.search || '')
  var referrer = document.referrer
  var sent = false

  // 打开页面即上报访问（durationSeconds 为空 = 尚未离开），离开时再补报停留时长。
  // 访客记录随访问在打开页面时产生，后台据此显示「正在访问」。
  // 访客 ID 在打开页面时确定，打开与离开两次请求使用同一个，服务端才能把离开时长写回这条访问。
  var visitVisitorId = getVisitorId()
  var createController = typeof AbortController === 'function' ? new AbortController() : null
  var created = false

  function buildPayload(durationSeconds) {
    var content = getContent(fullPath)
    return {
      path: fullPath,
      contentType: content.contentType,
      slug: content.slug,
      visitorId: visitVisitorId,
      referrer: referrer || null,
      browserFingerprint: getBrowserFingerprint(),
      hardware: getHardwareSummary(),
      durationSeconds: durationSeconds,
    }
  }

  function postJson(url, payload, onDone) {
    try {
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive: true,
        signal: createController ? createController.signal : undefined,
      }).then(onDone)['catch'](function () {})
    } catch {
      // 静默失败，不影响页面
    }
  }

  function send() {
    if (sent) return
    sent = true

    var durationSeconds = Math.max(0, Math.round((Date.now() - startedAt) / 1000))
    // 打开时的上报尚未返回就离开：取消它，只发离开请求（服务端找不到进行中的访问时会直接创建
    // 完整记录），避免同一次访问被记成两条。
    if (!created) createController.abort()
    postJson('/api/analytics/events/leave', { visitorId: visitVisitorId, path: fullPath, durationSeconds: durationSeconds })
  }

  postJson('/api/analytics/events', buildPayload(null), function (response) {
    created = response.ok
  })

  function handleVisibilityChange() {
    if (document.visibilityState === 'hidden') send()
  }

  window.addEventListener('pagehide', send)
  document.addEventListener('visibilitychange', handleVisibilityChange)
})()
