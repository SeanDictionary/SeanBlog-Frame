import { defineConfig, globalIgnores } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTs from 'eslint-config-next/typescript'

// 规则集：Next 官方（core-web-vitals + TypeScript）+ react-hooks。
// 覆盖 src、proxy、scripts 中的 TS/JS；构建产物、缓存、主题副本不检查。
export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ['**/*.{ts,tsx,js,mjs}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports', fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      // 现有多处「props 变化时在 effect 中同步 state」的写法（如 initialSettings → 本地状态），
      // 改为渲染期派生 / key 重置属于较大重构，先降为警告逐步处理。
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
  globalIgnores(['.next/**', 'scripts/**', 'updater/**', 'node_modules/**', '.cache/**', 'themes/**', 'content/**', 'storage/**', 'next-env.d.ts', '*.config.*']),
])
