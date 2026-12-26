# Gnome Desktop Cube

用户版 `desktop-cube@tanzhenyu` 基于 [Desktop Cube](https://github.com/Schneegans/Desktop-Cube) 的 Zorin OS 版本 35（系统包 `gnome-shell-extension-zorin-desktop-cube`），沿用 GPL-3.0-or-later 和原有界面资源。目标为 GNOME Shell 46–51，本机实测为 46。

概览和应用网格的两个动画值可能在同一帧中先后更新，导致计算出的过渡比例暂时超出 0–1。用户版限制过渡比例，并在工作区背景和垂直旋转背景写入之前校验透明度为 0–255 的整数。无法计算时使用不透明背景。每个视图每次更新只读取一次活动和非活动透明度，工作区切换时按需获取一次窗口列表。保留原有手势和动画设置。

- `make test` 校验设置和动画边界。
- `make test-wayland` 用独立 GNOME Wayland 会话测试应用网格、概览和多工作区切换。
- `make install` 仅安装到用户扩展目录。注销并登录后，先停用系统版 `zorin-desktop-cube@zorinos.com`，再启用用户版。两个版本修改相同的 GNOME Shell 方法，不要同时启用。
- 两个版本共用 `org.gnome.shell.extensions.zorin-desktop-cube` 设置。回退时先关闭用户版再打开系统版，无需重置配置。
