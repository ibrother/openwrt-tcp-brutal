# SPDX-License-Identifier: GPL-3.0-only

include $(TOPDIR)/rules.mk

PKG_NAME:=brutalctl
PKG_VERSION:=2.0.1
PKG_RELEASE:=1

PKG_SOURCE:=tcp-brutal-$(PKG_VERSION).tar.gz
PKG_SOURCE_URL:=https://codeload.github.com/HyNetworks/tcp-brutal/tar.gz/v$(PKG_VERSION)?
PKG_HASH:=55889848e85463a4547c2691e6cf7bd1b140305b808aa4004b8c2a19d1f44efd

PKG_LICENSE:=GPL-3.0-only
PKG_LICENSE_FILES:=LICENSE
PKG_MAINTAINER:=ibrother

PKG_BUILD_DIR:=$(BUILD_DIR)/tcp-brutal-$(PKG_VERSION)
PKG_BUILD_PARALLEL:=1

include $(INCLUDE_DIR)/package.mk

define Package/brutalctl
  SECTION:=net
  CATEGORY:=Network
  TITLE:=CLI utility to manage TCP Brutal destination rules
  URL:=https://github.com/HyNetworks/tcp-brutal
  DEPENDS:=+kmod-tcp-brutal +ip
endef

define Package/brutalctl/description
  brutalctl is the userspace command-line utility for managing TCP Brutal
  destination rules (/proc/net/tcp_brutal/rules) and installing the matching
  congctl routes.
endef

define Build/Configure
endef

define Build/Compile
	$(TARGET_CC) $(TARGET_CFLAGS) $(TARGET_CPPFLAGS) $(TARGET_LDFLAGS) \
		-Wall -Wextra -std=c99 -pedantic \
		-o $(PKG_BUILD_DIR)/tools/brutalctl \
		$(PKG_BUILD_DIR)/tools/brutalctl.c
endef

define Package/brutalctl/install
	$(INSTALL_DIR) $(1)/usr/bin
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/tools/brutalctl $(1)/usr/bin/brutalctl
endef

$(eval $(call BuildPackage,brutalctl))
