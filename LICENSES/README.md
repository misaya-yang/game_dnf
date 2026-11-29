# 字体许可

`assets/ashen-serif.woff` 是从系统提供的 `NotoSerifCJK-Regular.ttc` 中简体中文字体（font_number = 2）制作的字符子集，内部名称改为 **Ashen Serif**。字集覆盖本游戏全部 HTML、JavaScript、CSS 中的中文、标点及字体本身支持的其他字符。

字体依据 **SIL Open Font License 1.1** 再分发。完整字体许可与原字体版权声明见 `NotoSerifCJK-OFL-1.1.txt`。`Noto-CJK-system-copyright.txt` 是系统字体包原版权文件的逐字复制，包含 Debian 打包信息；其中打包脚本的 GPL 条目不表示本游戏代码或图像使用 GPL。

可复现生成脚本为 `tools/subset_font.py`，字集检查结果为 `tests/font-coverage.json`。这是 WOFF 格式，不要求 Brotli。


## 2.0 运行框架

Phaser 4.2.1、React 19.3.1 与 ReactDOM 19.3.1 的随包 MIT 许可证分别保存为 Phaser-MIT.txt、React-MIT.txt 与 ReactDOM-MIT.txt。运行依赖版本及校验由 package-lock.json 记录。游戏参考媒体仅用于研究，未作为产品资源分发。
