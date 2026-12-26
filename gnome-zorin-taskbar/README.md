# Taskbar (Custom)

基于 Zorin OS 的 `gnome-shell-extension-zorin-taskbar` 74.2.2（扩展版本 74）维护的用户版。扩展标识为 `zorin-taskbar@tanzhenyu`，与系统版使用同一套 GSettings 键，沿用现有的固定应用、布局、尺寸和主题设置。两版的设置改动会互相影响。

## 安装和切换

在本目录执行 `make install`。需要 GNOME Shell、`gnome-extensions`、`glib-compile-schemas` 和 `zip`。只打包时使用 `make pack`，安装包位于 `dist/`。

1. 首次安装后注销并重新登录，让 GNOME 识别新扩展。
2. 打开「扩展」，先关闭系统版 **Zorin Taskbar**，再开启用户版 **Taskbar (Custom)**。
3. 恢复系统版时，先关闭用户版，再开启系统版。请勿同时启用两个任务栏。

## 改动

- 登录时等待显示器信息期间隐藏原生顶栏及其模糊背景，任务栏接管面板后恢复显示。保留顶栏时跳过隐藏。若初始化卡住，约两秒后恢复显示。
- 应用图标的悬停、按下和选中背景向内收，保留图标尺寸和原始点击区域。48 像素任务栏的背景为 40 × 40 逻辑像素，24 像素任务栏的背景为 20 × 20 逻辑像素。
- 为用户版注册独立的 GObject 类型名，允许在同一会话内切换版本。继续使用 `global.zorinTaskbar` 供其他扩展访问。

声明支持 GNOME Shell 46–51，实际测试环境为 Zorin 的 GNOME Shell 46 Wayland 会话。部分外部工具按原版 UUID 识别任务栏，如 Zorin Menu，可能无法直接识别用户版。

原项目版权及 GPL-2.0-or-later 许可见 [COPYRIGHT](COPYRIGHT) 和 [COPYING](COPYING)。本目录为修改版，变更记录见 Git 历史。
