# openwrt-tcp-brutal

OpenWrt / ImmortalWrt feed 与预编译 APK 软件源，为 [HyNetworks/tcp-brutal](https://github.com/HyNetworks/tcp-brutal) 提供以下软件包的打包支持：

- **`kmod-tcp-brutal`**：TCP Brutal 拥塞控制内核模块（`brutal.ko`，开机自动加载）
- **`brutalctl`**：TCP Brutal 目标规则管理 CLI 工具（自动依赖 `kmod-tcp-brutal` 和 `ip`，支持 `ip-tiny` / `ip-full`）
- **`luci-app-tcp-brutal`** & **`luci-i18n-tcp-brutal-zh-cn`**：LuCI Web 管理界面（`网络 -> TCP Brutal`），基于 OpenWrt 原生 `ucode` + `ucode-mod-rtnl` 直接读写内核规则与 Netlink 路由（**不依赖 `brutalctl` 与 `iproute2`**），支持 IPv4/IPv6 规则增删改查、UCI 持久化、开机/断网重连自动恢复、实时展示连接数（`members`）与发送流量（`sent`）及路由状态

> **说明**：本仓库预编译源面向 **OpenWrt 25.12+** 与 **ImmortalWrt 25.12+** 正式版（使用 `apk` 包管理器）。如需旧版或其它目标平台，请参考下文“添加 Feed 自行编译”。

---

## 预编译支持列表

GitHub Actions 会自动跟踪 OpenWrt 与 ImmortalWrt 最新正式版 SDK 构建并签名发布至 `gh-pages`（目录结构与官方保持一致，内核模块与用户态包分离，同时保留历史版本目录避免未升级固件的用户断源）：

### 内核模块源（`kmod-tcp-brutal`）

| 发行版 | 目标平台 (`target/subtarget`) | CPU 架构 | 软件源 (`packages.adb`) |
| :--- | :--- | :--- | :--- |
| **OpenWrt**（最新正式版） | `x86/64` | `x86_64` | `https://ibrother.github.io/openwrt-tcp-brutal/openwrt/<版本>/targets/x86/64/packages/packages.adb` |
| **OpenWrt**（最新正式版） | `qualcommax/ipq60xx` | `aarch64_cortex-a53` | `https://ibrother.github.io/openwrt-tcp-brutal/openwrt/<版本>/targets/qualcommax/ipq60xx/packages/packages.adb` |
| **OpenWrt**（最新正式版） | `mediatek/filogic` | `aarch64_cortex-a53` | `https://ibrother.github.io/openwrt-tcp-brutal/openwrt/<版本>/targets/mediatek/filogic/packages/packages.adb` |
| **ImmortalWrt**（最新正式版） | `x86/64` | `x86_64` | `https://ibrother.github.io/openwrt-tcp-brutal/immortalwrt/<版本>/targets/x86/64/packages/packages.adb` |
| **ImmortalWrt**（最新正式版） | `qualcommax/ipq60xx` | `aarch64_cortex-a53` | `https://ibrother.github.io/openwrt-tcp-brutal/immortalwrt/<版本>/targets/qualcommax/ipq60xx/packages/packages.adb` |
| **ImmortalWrt**（最新正式版） | `mediatek/filogic` | `aarch64_cortex-a53` | `https://ibrother.github.io/openwrt-tcp-brutal/immortalwrt/<版本>/targets/mediatek/filogic/packages/packages.adb` |

### 用户态工具与 LuCI 源（`brutalctl` / `luci-app-tcp-brutal`）

| 发行版 | CPU 架构 | 软件源 (`packages.adb`) |
| :--- | :--- | :--- |
| **OpenWrt**（最新正式版） | `x86_64` | `https://ibrother.github.io/openwrt-tcp-brutal/openwrt/<版本>/packages/x86_64/tcp_brutal/packages.adb` |
| **OpenWrt**（最新正式版） | `aarch64_cortex-a53` | `https://ibrother.github.io/openwrt-tcp-brutal/openwrt/<版本>/packages/aarch64_cortex-a53/tcp_brutal/packages.adb` |
| **ImmortalWrt**（最新正式版） | `x86_64` | `https://ibrother.github.io/openwrt-tcp-brutal/immortalwrt/<版本>/packages/x86_64/tcp_brutal/packages.adb` |
| **ImmortalWrt**（最新正式版） | `aarch64_cortex-a53` | `https://ibrother.github.io/openwrt-tcp-brutal/immortalwrt/<版本>/packages/aarch64_cortex-a53/tcp_brutal/packages.adb` |

可在软件源索引页查看当前已发布的所有版本与包列表：[https://ibrother.github.io/openwrt-tcp-brutal/](https://ibrother.github.io/openwrt-tcp-brutal/)

---

## 方式一：使用公钥安装预编译软件包（推荐）

> **注意**：内核模块 `kmod-tcp-brutal` 强绑定官方正式版固件的内核版本与 vermagic。请确保你运行的是对应版本的 **OpenWrt / ImmortalWrt 官方正式版**固件；自编译固件请使用“方式二”自行编译。

### 1. 下载并信任仓库公钥

在路由器 SSH 终端中执行：

```sh
wget -O /etc/apk/keys/openwrt-tcp-brutal.pem https://ibrother.github.io/openwrt-tcp-brutal/public-key.pem
```

建议将公钥路径写入 `/etc/sysupgrade.conf`，防止系统升级后丢失：

```sh
grep -qxF '/etc/apk/keys/openwrt-tcp-brutal.pem' /etc/sysupgrade.conf || \
  echo '/etc/apk/keys/openwrt-tcp-brutal.pem' >> /etc/sysupgrade.conf
```

### 2. 添加软件源

#### 自动识别当前发行版、版本、平台与架构（推荐）

```sh
. /etc/openwrt_release
DISTRO="$(echo "$DISTRIB_ID" | tr 'A-Z' 'a-z')"
cat <<EOF > /etc/apk/repositories.d/tcp-brutal.list
https://ibrother.github.io/openwrt-tcp-brutal/${DISTRO}/${DISTRIB_RELEASE}/targets/${DISTRIB_TARGET}/packages/packages.adb
https://ibrother.github.io/openwrt-tcp-brutal/${DISTRO}/${DISTRIB_RELEASE}/packages/${DISTRIB_ARCH}/tcp_brutal/packages.adb
EOF
```

#### 或手动指定软件源

例如 OpenWrt `25.12.6` 的 `mediatek/filogic`（`aarch64_cortex-a53`）设备：

```sh
cat <<'EOF' > /etc/apk/repositories.d/tcp-brutal.list
https://ibrother.github.io/openwrt-tcp-brutal/openwrt/25.12.6/targets/mediatek/filogic/packages/packages.adb
https://ibrother.github.io/openwrt-tcp-brutal/openwrt/25.12.6/packages/aarch64_cortex-a53/tcp_brutal/packages.adb
EOF
```

其他平台按上表替换对应的 `targets/.../packages/packages.adb` 与 `packages/<arch>/tcp_brutal/packages.adb` 即可。

### 3. 更新索引并安装

安装 LuCI Web 界面（推荐，会自动安装 `kmod-tcp-brutal` 和 `ucode-mod-rtnl`，无需 `brutalctl` 或 `ip-tiny`/`ip-full`；安装后刷新 LuCI 页面即可在 **网络 -> TCP Brutal** 中管理规则）：

```sh
apk update
apk add luci-app-tcp-brutal luci-i18n-tcp-brutal-zh-cn
```

如需命令行工具 `brutalctl`（会自动同时安装 `kmod-tcp-brutal` 以及满足 `ip` 依赖的 `ip-tiny`，若系统已装 `ip-full` 则自动复用，不会冲突）：

```sh
apk update
apk add brutalctl
```

如果只需要内核模块（例如配合应用自身通过 `setsockopt` 启用 TCP Brutal，不需要 Web 界面与 `brutalctl`）：

```sh
apk update
apk add kmod-tcp-brutal
```

### 4. 验证与快速使用

```sh
# 确认内核模块已加载（如未立即加载可执行 modprobe brutal）
lsmod | grep brutal

# 确认 brutal 已注册到内核可用拥塞控制算法列表
sysctl net.ipv4.tcp_available_congestion_control

# 查看 / 管理目标规则
brutalctl list
brutalctl add 203.0.113.5/32 100   # 对发往 203.0.113.5 的连接共享 100 Mbps
brutalctl del 203.0.113.5/32
brutalctl flush
```

> **提示**：请勿将 `brutal` 设为系统默认 `net.ipv4.tcp_congestion_control`（未配置规则或应用参数的连接默认仅限 1 Mbps）。更多用法详见上游文档：[HyNetworks/tcp-brutal](https://github.com/HyNetworks/tcp-brutal)。

---

## 方式二：添加 Feed 自行编译

适用于所有 OpenWrt / ImmortalWrt 目标平台与自定义内核固件。

### 1. 添加 Feed

在 OpenWrt / ImmortalWrt 源码根目录的 `feeds.conf.default` 中追加：

```text
src-git tcp_brutal https://github.com/ibrother/openwrt-tcp-brutal.git
```

更新并安装本 feed 中的软件包：

```sh
./scripts/feeds update tcp_brutal
./scripts/feeds install -a -p tcp_brutal
```

### 2. 在 `menuconfig` 中勾选软件包

```sh
make menuconfig
```

- **内核模块**：`Kernel modules` -> `Network Support` -> `<*> kmod-tcp-brutal`（或 `<M>` 编译为独立包）
- **CLI 工具**：`Network` -> `<*> brutalctl`（勾选后会自动选中 `kmod-tcp-brutal` 及 `ip-tiny` / `ip-full`）
- **LuCI 界面**：`LuCI` -> `Applications` -> `<*> luci-app-tcp-brutal`（如需简体中文，在 `LuCI` -> `Translations` 中勾选 `zh_Hans`，会自动生成 `luci-i18n-tcp-brutal-zh-cn`）

### 3. 编译

仅编译本 feed 中的软件包（推荐先编译工具链或使用 SDK）：

```sh
make package/tcp-brutal/compile package/brutalctl/compile package/luci-app-tcp-brutal/compile -j$(nproc) V=s
```

或编译完整固件：

```sh
make -j$(nproc)
```

编译完成后，软件包位于：
- 内核模块：`bin/targets/<target>/<subtarget>/packages/kmod-tcp-brutal-*.apk`
- 用户态与 LuCI 包：`bin/packages/<arch>/tcp_brutal/`（包含 `brutalctl-*.apk`、`luci-app-tcp-brutal-*.apk`、`luci-i18n-tcp-brutal-zh-cn-*.apk`）

---

## 维护者 / Fork 自建构建指南

如果你 Fork 了本仓库并希望使用 GitHub Actions 自动签名构建与发布到自己的 GitHub Pages：

1. **生成 ECDSA P-256 签名密钥对**（仅需执行一次，切勿将私钥提交到仓库）：

   ```sh
   openssl ecparam -name prime256v1 -genkey -noout -out private-key.pem
   openssl ec -in private-key.pem -pubout -out public-key.pem
   ```

2. **配置 GitHub Actions Secret**：
   - 打开仓库 `Settings` -> `Secrets and variables` -> `Actions` -> `New repository secret`
   - Name 填写：`APK_SIGNING_PRIVATE_KEY`
   - Secret 粘贴 `private-key.pem` 的完整内容（包含 `-----BEGIN EC PRIVATE KEY-----` 与 `-----END EC PRIVATE KEY-----`）

3. **开启 GitHub Pages**：
   - 打开仓库 `Settings` -> `Pages`
   - Source 选择 `Deploy from a branch`，Branch 选择 `gh-pages` / `/ (root)` 并保存（首次运行 workflow 后会自动创建 `gh-pages` 分支）

4. **触发构建**：
   - 打 tag 并推送（例如 `git tag v2.0.1 && git push origin v2.0.1`）自动触发构建与发布，或在 `Actions` -> `Build and Publish OpenWrt / ImmortalWrt Packages` 手动点击 `Run workflow`（支持默认自动探测最新正式版，也可手动指定 OpenWrt / ImmortalWrt 版本号）。

---

## License

[GPL-3.0](LICENSE)
