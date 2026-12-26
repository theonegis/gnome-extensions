# GNOME Extensions

这是一组用于 GNOME 的扩展与相关工具，放在同一个仓库里维护。三指拖动通过 libinput 兼容层实现，其余项目为 GNOME Shell 扩展。

| 目录 | 名称 | 作用 |
| --- | --- | --- |
| [gnome-clipboard-manager](gnome-clipboard-manager) | Clipboard Manager | 保存最近复制的文字，支持纯文本粘贴，补齐 Wayland 与 XWayland 之间缺失的文本格式 |
| [gnome-desktop-cube](gnome-desktop-cube) | Gnome Desktop Cube | 基于 Zorin Desktop Cube 的用户版，修复透明度越界并减少动画期间的重复计算 |
| [gnome-hide-tray-icons](gnome-hide-tray-icons) | Tray Icon Manager | 内置 AppIndicator 和传统 X11 托盘支持，按应用隐藏、排序和自定义图标 |
| [gnome-move-cursor-among-monitors](gnome-move-cursor-among-monitors) | Move Cursor Among Monitors | 用方向快捷键把光标移到相邻屏幕中心 |
| [gnome-three-finger-drag](gnome-three-finger-drag) | Three Finger Drag | 打开 libinput 原生三指拖拽，并把 GNOME 原本的三指手势改到四指（vendored [enable-3fg-drag](https://github.com/joaodriessen/enable-3fg-drag)） |
| [gnome-topbar-running-apps](gnome-topbar-running-apps) | Topbar Running Apps Indicator | 在顶栏显示正在运行的应用图标，点击切换到对应应用 |
| [gnome-unified-window-buttons](gnome-unified-window-buttons) | Unified Window Buttons | 在 Wayland 下按应用统一自绘窗口按钮的图标、间距和悬停圆形背景，保留原有标题栏 |
| [gnome-zorin-taskbar](gnome-zorin-taskbar) | Gnome Taskbar | 基于 Zorin Taskbar 的用户版，修复启动时顶栏闪现，缩小图标悬停背景 |
| [search-light](search-light) | Search Light | Spotlight 搜索、文件查找与计算器 |
| [rounded-window-corners](rounded-window-corners) | Rounded Window Corners | 窗口圆角与阴影，保留 Search Light 自带的圆角 |
| [blur-my-shell](blur-my-shell) | Blur my Shell | GNOME 模糊与玻璃效果，包含 Zorin 任务栏修复和仅顶部边缘折射选项 |

```sh
git clone https://github.com/theonegis/gnome-extensions.git
cd gnome-extensions
```

首次安装某个扩展后，如果「扩展」应用里还看不到它，先注销并重新登录，再启用。

## Search Light、Rounded Window Corners 和 Blur my Shell

三个扩展通过 Git subtree 导入，源码、许可证和构建文件都在本仓库中。克隆一次即可获得全部源码，无需初始化子模块。在根目录使用同一个 Git 分支提交修改，各扩展仍可单独构建。

| 目录 | 导入时的版本 | 原始上游 |
| --- | --- | --- |
| [search-light](search-light/README.md) | [be0b46a](https://github.com/theonegis/gnome-extensions/tree/72da7d7f2dfd83ace9ecbbf51fe0f04fa18ef875) | [icedman/search-light](https://github.com/icedman/search-light) |
| [rounded-window-corners](rounded-window-corners/README.md) | [8fde683](https://github.com/theonegis/gnome-extensions/tree/6f56d4473c157eb1d1860af88bf222340474c14d) | [yilozt/rounded-window-corners](https://github.com/yilozt/rounded-window-corners) |
| [blur-my-shell](blur-my-shell/README.md) | [6b3214f](https://github.com/theonegis/gnome-extensions/tree/fba5985370309f21f7f66c6b9fcc82d50979991b) | [aunetx/blur-my-shell](https://github.com/aunetx/blur-my-shell) |

从仓库根目录执行以下命令可分别构建三个扩展。需要 Make、GLib 编译工具、gettext、GNOME 扩展命令行工具和 Node.js / npm。这些命令不会把扩展安装到当前桌面。

```sh
make -C search-light build
npm --prefix rounded-window-corners install
npm --prefix rounded-window-corners run github_action
make -C blur-my-shell pack
```

圆角扩展构建的是 `rounded-window-corners@yilozt`。使用 Reborn v13 的用户可参考[配套补丁](rounded-window-corners/patches/reborn-v13.patch)，两个版本只启用一个。

## Clipboard Manager

在输入法指示器左侧打开剪贴板菜单。点击记录可重新复制，点击「纯文本粘贴」可去掉格式并粘贴到原窗口。默认保留最近 10 条文字，可在设置中调整为 1–30 条。历史仅保存在内存中，未标记的密码也可能被记录。

安装前请准备 GNOME Shell 46–51、GJS、GLib 工具和 `wl-clipboard`。从仓库根目录执行以下命令。

```sh
(
  cd gnome-clipboard-manager &&
  gnome-extensions pack --force --extra-source=text.js \
    --schema=schemas/org.gnome.shell.extensions.tzy-clipboard.gschema.xml &&
  gnome-extensions install --force clipboard-manager@tanzhenyu.shell-extension.zip
)
```

注销并重新登录后，运行 `gnome-extensions enable clipboard-manager@tanzhenyu`。格式兼容范围和隐私说明见 [Clipboard Manager 文档](gnome-clipboard-manager/README.md)。

## Gnome Desktop Cube

适用于 GNOME Shell 46–51。用户版保留原有工作区切换手势和动画设置，修复概览、应用网格和旋转动画中的透明度越界。从仓库根目录安装到当前用户的扩展目录。

```sh
make -C gnome-desktop-cube install
```

注销并重新登录后，若已安装系统版，请先停用它，再启用用户版。两个版本共用设置，请勿同时启用。

```sh
gnome-extensions disable zorin-desktop-cube@zorinos.com
gnome-extensions enable desktop-cube@tanzhenyu
```

测试和回退方法见 [Gnome Desktop Cube 文档](gnome-desktop-cube/README.md)。

## Move Cursor Among Monitors

按方向快捷键，把鼠标光标移到相邻屏幕的中心。默认是 Super + Ctrl + 方向键。当前屏幕按光标所在屏幕计算，不循环绕回，锁屏中不可用。

依赖：GNOME Shell 46–51、GJS、GLib schema 工具、make、unzip。

```sh
cd gnome-move-cursor-among-monitors
make install
gnome-extensions enable move-cursor-among-monitors@tanzhenyu
```

设置、冲突检测和实现说明见该目录下的 [README](gnome-move-cursor-among-monitors/README.md)。许可证是 [GNU GPL v3](gnome-move-cursor-among-monitors/LICENSE)。

## Three Finger Drag

打开 libinput 自带的三指拖拽（需 libinput ≥ 1.28，建议 ≥ 1.31），并把 GNOME 原本的三指手势改到四指：

| 手指数 | 行为 |
| --- | --- |
| 三指 | 拖动指针下的内容，抬手放下（不再触发 Overview / 工作区） |
| 四指 | GNOME 原本的三指手势：上下滑 Overview，左右滑切换工作区 |

做法是在 shim 里再拦截 `libinput_event_gesture_get_finger_count()`：把真实的四指 swipe 报成三指（GNOME Shell 的 `SwipeTracker` 只认三指），把 libinput ≥ 1.31 的快速三指轻扫报成四指（GNOME 直接忽略）， pinch / hold 保持原样。只改 Mutter 读到的数字，不动 libinput 内部状态和事件序列。设 `ENABLE_3FG_DRAG_FAST_SWIPE=1` 可保留快速三指轻扫手势。该方案无需额外的 uinput 辅助进程或 GNOME Shell 手势扩展。

实现来自 Joao Driessen 的 [enable-3fg-drag](https://github.com/joaodriessen/enable-3fg-drag)（MIT），本仓库 vendored 了该 shim 并加上四指映射。Fedora 上可先安装：

```sh
sudo dnf install git gcc make pkgconf-pkg-config libinput-devel
```

然后：

```sh
cd gnome-three-finger-drag
./install.sh
```

脚本会用 sudo 安装 `/usr/lib/libenable-3fg-drag.so`，并在 GNOME 上写入 `/etc/ld.so.preload`。注销并重新登录后生效。说明与卸载见该目录下的 [README](gnome-three-finger-drag/README.md)。

## Topbar Running Apps Indicator

在顶栏左侧显示正在运行的应用，每个应用一个图标。点击图标会切到该应用最近使用的窗口；如果这个应用已经在前台并且开了多个窗口，再点一次会在这些窗口之间轮换。

图标大小默认 18 像素，图标间距默认 14 像素。设置里还有一个「黑白图标」开关，打开后所有应用图标都会去掉颜色，用来和顶栏上的其他图标保持一致。默认是彩色。

```sh
cd gnome-topbar-running-apps
glib-compile-schemas schemas
gnome-extensions pack --force
gnome-extensions install --force topbar-running-apps-indicator@tanzhenyu.shell-extension.zip
gnome-extensions enable topbar-running-apps-indicator@tanzhenyu
```

这个目录目前没有单独的许可证文件。
