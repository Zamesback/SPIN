import { execFileSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readdirSync,
  existsSync,
} from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const stage = path.join(root, '.app-stage')
const out = path.join(root, 'release')

console.log('1/4 构建前端…')
execFileSync(path.join(root, 'node_modules/.bin/vite'), ['build'], { stdio: 'inherit' })

console.log('2/4 组装应用目录…')
rmSync(stage, { recursive: true, force: true })
mkdirSync(stage, { recursive: true })
cpSync(path.join(root, 'dist'), path.join(stage, 'dist'), { recursive: true })
/* electron/ 下所有 .cjs 都要进包（main、preload、serve） */
for (const f of readdirSync(path.join(root, 'electron'))) {
  if (f.endsWith('.cjs')) cpSync(path.join(root, 'electron', f), path.join(stage, f))
}
cpSync(path.join(root, 'electron/icon.icns'), path.join(stage, 'icon.icns'))
writeFileSync(
  path.join(stage, 'package.json'),
  JSON.stringify(
    {
      name: 'spin',
      productName: 'Spin',
      version: '0.19.0',
      description: 'Spot — 一块电子侦探黑板',
      main: 'main.cjs',
    },
    null,
    2,
  ),
)

console.log('3/4 打包成 .app…')
/* 用工作区里的 Electron 缓存：~/Library/Caches 在受限环境里写不进去 */
process.env.electron_config_cache = path.join(root, '.cache/electron')
/* 找 Electron 运行时包。
   优先用下载缓存；没有就从 node_modules/electron/dist 自己造一个 ——
   这样在写不了 ~/Library/Caches 的环境里也能离线打包。 */
const zipDir = path.join(root, '.cache/electron-zip')
mkdirSync(zipDir, { recursive: true })
const wantZip = path.join(zipDir, 'electron-v45.5.0-darwin-arm64.zip')
if (!existsSync(wantZip)) {
  const dist = path.join(root, 'node_modules/electron/dist')
  if (!existsSync(dist)) {
    console.error('找不到 node_modules/electron/dist，请先 pnpm rebuild electron')
    process.exit(1)
  }
  console.log('   · 从 node_modules/electron/dist 生成本地运行时包…')
  execFileSync('zip', ['-qry', wantZip, '.'], { cwd: dist, stdio: 'inherit' })
}

execFileSync(
  path.join(root, 'node_modules/.bin/electron-packager'),
  [
    stage,
    'Spin',
    '--platform=darwin',
    '--arch=arm64',
    '--out=' + out,
    '--overwrite',
    '--app-bundle-id=com.spin.board',
    '--app-version=0.19.0',
    '--icon=' + path.join(stage, 'icon.icns'),
    '--electron-zip-dir=' + zipDir,
  ],
  { stdio: 'inherit' },
)
console.log('4/4 完成：', path.join(out, 'Spin-darwin-arm64/Spin.app'))
