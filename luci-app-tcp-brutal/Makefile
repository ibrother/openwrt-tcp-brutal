# SPDX-License-Identifier: GPL-3.0-only

include $(TOPDIR)/rules.mk

PKG_VERSION:=1.0.0
PKG_RELEASE:=2
PKG_LICENSE:=GPL-3.0-only
PKG_MAINTAINER:=ibrother

LUCI_TITLE:=LuCI support for TCP Brutal
LUCI_DESCRIPTION:=Web interface and persistent rule management for TCP Brutal congestion control.
LUCI_DEPENDS:=+luci-base +kmod-tcp-brutal +ucode-mod-rtnl
LUCI_PKGARCH:=all
LUCI_URL:=https://github.com/ibrother/openwrt-tcp-brutal
LUCI_MAINTAINER:=ibrother

define Package/luci-app-tcp-brutal/conffiles
/etc/config/tcp_brutal
endef

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
