# Oblet Linux x86_64 原生包

此压缩包不携带 WebKitGTK、GTK 或 GStreamer，运行时直接使用系统库，因此体积远小于完整 AppImage。首版主要面向 Arch Linux x86_64；其他发行版需要自行提供 `webkit2gtk-4.1` 和 `gtk3` 兼容运行库。

## 依赖

Arch Linux 可先安装运行和桌面集成依赖：

```bash
sudo pacman -S --needed webkit2gtk-4.1 gtk3 librsvg xdg-utils desktop-file-utils shared-mime-info
```

## 直接运行

```bash
tar -xzf Oblet-x.y.z-linux-x86_64.tar.gz
cd Oblet-x.y.z-linux-x86_64
./usr/bin/oblet
```

设置保存在 `$XDG_CONFIG_HOME/com.oblet.app/settings.json`，默认即 `~/.config/com.oblet.app/settings.json`。

## 用户级桌面集成

无 root 安装图标、`.desktop`、Markdown MIME 和默认关联：

```bash
./install-desktop.sh .
```

卸载集成但保留文档与设置：

```bash
./uninstall-desktop.sh
```

完整 AppImage 自带运行时，适合未安装 WebKitGTK 4.1 的 Linux 环境。需要便携配置时可继续使用 AppImage；此原生包使用标准 XDG 配置目录。
