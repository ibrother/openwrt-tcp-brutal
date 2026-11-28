# SPDX-License-Identifier: GPL-3.0-only

include $(TOPDIR)/rules.mk
include $(INCLUDE_DIR)/kernel.mk

PKG_NAME:=tcp-brutal
PKG_VERSION:=2.0.1
PKG_RELEASE:=1

PKG_SOURCE:=$(PKG_NAME)-$(PKG_VERSION).tar.gz
PKG_SOURCE_URL:=https://codeload.github.com/HyNetworks/tcp-brutal/tar.gz/v$(PKG_VERSION)?
PKG_HASH:=55889848e85463a4547c2691e6cf7bd1b140305b808aa4004b8c2a19d1f44efd

PKG_LICENSE:=GPL-3.0-only
PKG_LICENSE_FILES:=LICENSE
PKG_MAINTAINER:=ibrother

PKG_BUILD_DIR:=$(KERNEL_BUILD_DIR)/$(PKG_NAME)-$(PKG_VERSION)
PKG_BUILD_PARALLEL:=1

include $(INCLUDE_DIR)/package.mk

define KernelPackage/tcp-brutal
  SUBMENU:=Network Support
  TITLE:=TCP Brutal congestion control kernel module
  URL:=https://github.com/HyNetworks/tcp-brutal
  FILES:=$(PKG_BUILD_DIR)/brutal.$(LINUX_KMOD_SUFFIX)
  AUTOLOAD:=$(call AutoProbe,brutal)
endef

define KernelPackage/tcp-brutal/description
  TCP Brutal is a TCP congestion control algorithm implemented as a Linux
  kernel module that paces packets at a configured target rate and compensates
  for packet loss. It supports per-socket configuration as well as destination
  prefix rules via /proc/net/tcp_brutal/rules.
endef

define Build/Configure
endef

define Build/Compile
	$(KERNEL_MAKE) \
		KERNEL_DIR="$(LINUX_DIR)" \
		M="$(PKG_BUILD_DIR)" \
		modules
endef

$(eval $(call KernelPackage,tcp-brutal))
