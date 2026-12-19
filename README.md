# Pantheon 8 × Lutris Skin for Antigravity

使用本机 **elementary OS Pantheon 8 (`io.elementary.stylesheet.blueberry`)** 设计语言与 **Lutris** 经典三段式桌面布局为 Antigravity 定制的零 ASAR 侵入皮肤插件。

## 视觉规范（与 `pantheon-bili` 同源）

- **HeaderBar & 左侧栏**：`#2f2f2f` 平整外壳，`#202020` 1px 清晰分隔线
- **主画布**：`#383838` 暖炭灰（替代纯黑背景，对齐 Lutris 截图）
- **居中搜索栏**：HeaderBar 内嵌 `#3a3a3a` 圆角矩形搜索条（点击触发 Antigravity 原生搜索 / `Ctrl+K`）
- **左侧选中行**：`#242424` 内凹低对比度选中态（无高饱和蓝砖与霓虹光晕）
- **拟物微渐变按钮**：`#494949 -> #3e3e3e`，顶部 `1px` 内高光 + `1px` 暗边
- **克制哑光钢蓝强调色**：`#46739e -> #375f87`（支持切换 `blueberry` 亮蓝版）
- **字体排版**：`IBM Plex Sans / IBM Plex Sans SC` + `Maple Mono NF CN`（等宽表格数字）
- **与 `obsidian-prism` 共存**：自动隐藏其光晕/棱镜边框，保留中文汉化、双语思考、遥测瓶、努力滑块和元素周期表模型选择器等全部功能

## 常用命令

```bash
./install.sh install     # 创建插件软链并立即热注入
./install.sh status      # 查看注入状态
./install.sh dark        # 强制暗色模式
./install.sh light       # 强制亮色模式
./install.sh auto        # 跟随系统 / Antigravity 亮暗主题
./install.sh steel       # 哑光钢蓝强调色（默认）
./install.sh blueberry   # 经典 Blueberry 亮蓝强调色
./install.sh disable     # 停用并恢复原外观
./install.sh enable      # 重新启用
./install.sh uninstall   # 卸载插件并清理注入节点
```
