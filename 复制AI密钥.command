#!/bin/bash
# 双击运行：把 OpenCode 的 Key 复制到剪贴板，并显示长度和首尾几位用于核对。
# 屏幕上不会出现完整 Key。
cd "$(dirname "$0")"

PY="/Users/zames/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/bin/python3"
if [ ! -x "$PY" ]; then PY="python3"; fi

"$PY" - <<'PYEOF'
import re, subprocess, sys
p = '/Users/zames/.dsh/.credentials.yaml'
try:
    t = open(p, encoding='utf-8').read()
except Exception as e:
    print('读不到凭据文件：', e)
    sys.exit(1)
m = re.search(r'OPENCODE_GO_API_KEY\s*:\s*["\']?([^"\'\s]+)', t)
if not m:
    print('凭据文件里没找到 OPENCODE_GO_API_KEY')
    sys.exit(1)
k = m.group(1)
subprocess.run(['pbcopy'], input=k.encode())
print()
print('  ✅ 已复制到剪贴板')
print()
print('     长度：', len(k), '（OpenCode 的正常是 51 位）')
print('     首尾：', k[:4] + '…' + k[-4:])
print()
print('  现在去 Spin 里：顶栏 ⚙ → 清空 API Key → ⌘V → 测试连接')
print()
PYEOF

echo "按任意键关闭这个窗口…"
read -n 1 -s -r
