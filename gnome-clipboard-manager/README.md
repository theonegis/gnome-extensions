# Clipboard Manager

GNOME Shell 的纯文本剪贴板历史与 Wayland/XWayland 格式兼容扩展。按钮在主面板输入法指示器左侧。

- 点击文字重新复制为纯文本，点击「纯文本粘贴」向原窗口发送粘贴快捷键。焦点变化时取消。终端使用 Shift+Insert，其他应用使用 Ctrl+V。部分应用自定义快捷键可能不响应。
- 默认保留 10 条，可设置 1–30 条。重复文字置顶，单条最大 1 MiB。暂停记录、锁屏停用或退出时清空内存历史。清空历史不清除系统剪贴板。未标记的密码也可能被记录。
- 使用 Mutter 的 CLIPBOARD 事件。对格式不全的 UTF-8 纯文本调用 wl-clipboard 的 wl-copy，以标准输入传入文本。图片、文件、未知类型和带敏感标记的内容跳过。带 HTML/RTF 的文字仅收录其纯文本版本，不自动替换原格式。不会同步鼠标选区 PRIMARY。
- 软件依赖为 GNOME Shell、GJS、wl-clipboard。目标 GNOME 46–51，在 GNOME 46 Wayland 上验证。

运行 `gjs -m tests/text.js` 和 `bash tests/test.sh`。集成测试使用独立的 GNOME 会话，需要 GTK 3 和 Python GI。
