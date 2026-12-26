# Tray Icon Manager

v7 内置 AppIndicator、StatusNotifierItem、D-Bus 菜单和传统 X11 托盘支持，可按应用隐藏和排列图标。目标版本覆盖 GNOME Shell 46–51，保留原有的 45 版本声明。已在 GNOME Shell 46 上测试。

## 托盘和外观

**Tray apps** 管理显示和顺序，**General** 调整托盘位置、间距、图标大小、明暗、透明度和传统托盘支持，**Custom Icons** 替换指定图标。外观设置沿用 Zorin AppIndicators 的 GSettings 路径，隐藏和排序保留原来的配置。

托盘实现来自 Zorin OS 的 `gnome-shell-extension-zorin-appindicator` 66.1，遵循 [GPL-2.0-or-later](indicator/COPYING)，详见[版权声明](indicator/copyright)。本项目将其改为内部模块，直接在图标加入面板时应用规则，并在停用时释放托盘和 D-Bus 监听。

## 排列图标

在扩展设置的 **Tray apps** 中，用上下箭头移动应用。列表从上到下对应托盘从左到右，上移表示靠左，下移表示靠右。首次识别的新应用放在最左边。退出应用、暂时隐藏图标或重新登录后仍保留原先的排序，卸载应用后移除对应位置。排序按应用保存，同一应用的多个图标排在一起。未匹配到已安装应用的图标不会写入排序记录。

扩展只交换同一面板容器内的托盘图标，时钟、系统状态等其他控件保留原位。修改顺序后立即应用。升级 Shell 端代码后需先注销并重新登录。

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
cp -R indicator "$dest/"
```

首次安装或更新 Shell 端代码后，注销并重新登录，再运行以下命令。Zorin 用户应停用系统版，避免两个扩展争用同一托盘。仅更新设置页时，关闭并重新打开设置窗口即可。

```sh
gnome-extensions disable zorin-appindicator@zorinos.com  # 仅 Zorin
gnome-extensions enable hide-tray-icons@tanzhenyu
gnome-extensions prefs hide-tray-icons@tanzhenyu
```

## 本地检查

```sh
glib-compile-schemas --strict --dry-run schemas
gjs -m tests/trayApps.js
gjs -m tests/order.js
bash tests/prefs.sh
mkdir -p dist
gnome-extensions pack --force --out-dir=dist --extra-source=trayApps.js --extra-source=indicator --schema=schemas/org.gnome.shell.extensions.zorin-appindicator.gschema.xml --schema=schemas/org.gnome.shell.extensions.hide-tray-icons.gschema.xml .
# GNOME 46 独立 Wayland 会话，测试重建图标、延迟加载、解除隐藏和停用扩展
TRAY_ZIP=dist/hide-tray-icons@tanzhenyu.shell-extension.zip bash tests/visibility.sh
```
