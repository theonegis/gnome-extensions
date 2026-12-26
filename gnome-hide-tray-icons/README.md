# Hide Tray Icons

在 GNOME 顶栏按应用隐藏托盘图标。适用于 Zorin AppIndicator，目标版本覆盖 GNOME Shell 46–51，保留原有的 45 版本声明。已在 GNOME Shell 46 上测试。

## 应用列表

扩展从托盘记录中找出 GNOME 应用菜单里仍可见的应用。设置页按应用名、桌面文件 ID 或 `StartupWMClass` 忽略大小写做完整匹配，按桌面文件 ID 去重。应用退出后仍可设置。扩展启用时会清理旧记录，运行时监听 GNOME 的应用列表变化，卸载后自动移除对应历史。每个应用只保存一条记录，包含桌面文件 ID 和托盘名称。脚本文件名、D-Bus 地址和图标路径不会写入历史。

开关关闭后，扩展会记住对应的托盘名称。托盘图标重建或更新状态时，扩展会按当前按钮重新应用规则。匹配不到已安装应用的隐藏规则仍可在 **Advanced → Other hidden rules** 中查看或删除。若应用的托盘标识与桌面入口不一致，可在 **Add a rule manually** 中输入托盘名称。

## 安装或更新

在本目录运行以下命令。更新时会保留已有的隐藏规则。

```sh
dest="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/hide-tray-icons@tanzhenyu"
mkdir -p "$dest/schemas"
install -m 644 schemas/*.gschema.xml "$dest/schemas/"
glib-compile-schemas --strict "$dest/schemas"
install -m 644 metadata.json extension.js trayApps.js prefs.js "$dest/"
```

首次安装或更新 Shell 端代码后，注销并重新登录，再运行以下命令。仅更新设置页时，关闭并重新打开设置窗口即可。

```sh
gnome-extensions enable hide-tray-icons@tanzhenyu
gnome-extensions prefs hide-tray-icons@tanzhenyu
```

## 本地检查

```sh
glib-compile-schemas --strict --dry-run schemas
gjs -m tests/trayApps.js
# GNOME 46 独立 Wayland 会话，测试重建图标、延迟加载、解除隐藏和停用扩展
bash tests/visibility.sh
```
