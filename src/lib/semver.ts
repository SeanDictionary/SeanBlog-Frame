/** 去掉前导 v 和 + / - 后缀（如 v0.7.10-rc1 → 0.7.10），再按 . 拆成数字；无法解析的段记为 NaN 后丢弃。
 * 注意不能按 '.' 切分后再取第一段，否则 "0.7.9" 会变成 "0"。 */
function parseSemver(value: string) {
  return value
    .trim()
    .replace(/^v/i, '')
    .split(/[+-]/)[0]
    .split('.')
    .map((part) => Number.parseInt(part, 10))
    .filter((n) => Number.isFinite(n))
}

/** 语义化版本比较：返回 -1 / 0 / 1；任一方无法解析时视为相等返回 0。 */
export function compareSemver(left: string, right: string) {
  const l = parseSemver(left)
  const r = parseSemver(right)
  if (!l.length || !r.length) return 0

  const length = Math.max(l.length, r.length)
  for (let index = 0; index < length; index += 1) {
    const a = l[index] ?? 0
    const b = r[index] ?? 0
    if (a !== b) return a < b ? -1 : 1
  }
  return 0
}
