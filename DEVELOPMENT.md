# 从 Git 源码构建并运行

这个仓库保存源码、测试和运行素材，不提交生成的 `build/`、依赖目录或浏览器存档。首次检出后用 Node.js 24（构建也支持项目 README 列出的其他版本）以及 Python 3：

```sh
npm ci
npm run build
python3 start.py
```

打开终端显示的本机网址。没有 Python 3 时，可以用 `npm run preview` 启动刚构建的版本。改代码时用 `npm run dev`。试玩目录与源码是两个用途：拉取源码不会替换另一个目录中已经构建好的试玩版。

提交前运行：

```sh
npm run typecheck
npm test
npm run assets:check
```

少数基于额外实玩档案的校验在没有对应环境变量时会跳过。这不影响构建和游戏运行。仓库里的 `tests/v2/fixtures/` 是回归测试输入，不是玩家的本地存档。
