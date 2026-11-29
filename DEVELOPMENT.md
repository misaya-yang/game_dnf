# 从 Git 源码构建并运行

这个仓库保存源码、测试和运行素材，不提交生成的 `build/`、依赖目录或浏览器存档。首次检出后用 Node.js 24（构建也支持项目 README 列出的其他版本）以及 Python 3：

```sh
npm ci
npm run build
python3 start.py
```

打开终端显示的本机网址。没有 Python 3 时，可以用 `npm run preview` 启动刚构建的版本。改代码时用 `npm run dev`。源码和试玩构建可以放在同一个项目目录。拉取只更新源码；要更新同目录内的试玩，执行 `git pull --ff-only` 后执行 `npm run build`（锁文件变化时先执行 `npm ci`）。更新后使用原来的 `http://localhost:8080/`，浏览器存档跟随原地址，不要清站点数据。Air 已交付的编译版可双击 `start.command` 启动，无需下载 npm 依赖；仅重新构建源码时才需要依赖。部署不另存本地备份，版本由 Git 管理。

提交前运行：

```sh
npm run typecheck
npm test
npm run assets:check
```

少数基于额外实玩档案的校验在没有对应环境变量时会跳过。这不影响构建和游戏运行。仓库里的 `tests/v2/fixtures/` 是回归测试输入，不是玩家的本地存档。
