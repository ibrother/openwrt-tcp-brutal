#!/usr/bin/env python3
"""Generate index.html and manifest.json for the gh-pages APK repository."""

from __future__ import annotations

import argparse
import datetime as dt
import html
import json
from pathlib import Path


def parse_version_key(version: str) -> tuple[int, ...]:
    parts: list[int] = []
    for piece in version.split("."):
        try:
            parts.append(int(piece))
        except ValueError:
            parts.append(0)
    return tuple(parts)


def collect_repos(root: Path) -> dict[str, dict[str, dict[str, list[dict[str, object]]]]]:
    data: dict[str, dict[str, dict[str, list[dict[str, object]]]]] = {}
    for distro in ("openwrt", "immortalwrt"):
        distro_dir = root / distro
        if not distro_dir.is_dir():
            continue
        versions: dict[str, dict[str, list[dict[str, object]]]] = {}
        for ver_dir in sorted(
            (p for p in distro_dir.iterdir() if p.is_dir()),
            key=lambda p: parse_version_key(p.name),
            reverse=True,
        ):
            target_entries: list[dict[str, object]] = []
            targets_dir = ver_dir / "targets"
            if targets_dir.is_dir():
                for adb in sorted(targets_dir.glob("*/*/packages/packages.adb")):
                    pkg_dir = adb.parent
                    subtarget = pkg_dir.parent.name
                    target = pkg_dir.parent.parent.name
                    apks = sorted(p.name for p in pkg_dir.glob("*.apk"))
                    rel_dir = pkg_dir.relative_to(root).as_posix()
                    target_entries.append(
                        {
                            "target": f"{target}/{subtarget}",
                            "packages_adb": f"{rel_dir}/packages.adb",
                            "apks": apks,
                            "rel_dir": rel_dir,
                        }
                    )

            arch_entries: list[dict[str, object]] = []
            packages_dir = ver_dir / "packages"
            if packages_dir.is_dir():
                for adb in sorted(packages_dir.glob("*/tcp_brutal/packages.adb")):
                    pkg_dir = adb.parent
                    arch = pkg_dir.parent.name
                    apks = sorted(p.name for p in pkg_dir.glob("*.apk"))
                    rel_dir = pkg_dir.relative_to(root).as_posix()
                    arch_entries.append(
                        {
                            "arch": arch,
                            "packages_adb": f"{rel_dir}/packages.adb",
                            "apks": apks,
                            "rel_dir": rel_dir,
                        }
                    )

            if target_entries or arch_entries:
                versions[ver_dir.name] = {
                    "targets": target_entries,
                    "packages": arch_entries,
                }
        if versions:
            data[distro] = versions
    return data


def render_table(
    label_col: str,
    key_field: str,
    entries: list[dict[str, object]],
    pages_base: str,
) -> str:
    rows: list[str] = []
    for entry in entries:
        label = html.escape(str(entry[key_field]))
        adb_rel = html.escape(str(entry["packages_adb"]))
        adb_url = html.escape(f"{pages_base}/{entry['packages_adb']}")
        rel_dir = str(entry["rel_dir"])
        apk_links = "<br>".join(
            f'<a href="{html.escape(rel_dir + "/" + apk)}">{html.escape(apk)}</a>'
            for apk in entry["apks"]
        )
        rows.append(
            f"<tr>"
            f"<td><code>{label}</code></td>"
            f'<td><a href="{adb_rel}"><code>{adb_url}</code></a></td>'
            f"<td>{apk_links}</td>"
            f"</tr>"
        )
    return (
        "<table><thead><tr>"
        f"<th>{label_col}</th><th>Repository URL (<code>packages.adb</code>)</th><th>Packages</th>"
        "</tr></thead><tbody>"
        + "".join(rows)
        + "</tbody></table>"
    )


def render_html(
    repo: str,
    pages_base: str,
    data: dict[str, dict[str, dict[str, list[dict[str, object]]]]],
    openwrt_latest: str,
    immortalwrt_latest: str,
) -> str:
    updated_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    sections: list[str] = []

    titles = {"openwrt": "OpenWrt", "immortalwrt": "ImmortalWrt"}
    latest_map = {"openwrt": openwrt_latest, "immortalwrt": immortalwrt_latest}

    for distro in ("openwrt", "immortalwrt"):
        versions = data.get(distro)
        if not versions:
            continue
        title = titles[distro]
        ver_blocks: list[str] = []
        for version, repos in versions.items():
            badge = (
                ' <span class="badge">latest</span>'
                if version == latest_map.get(distro)
                else ""
            )
            block = [f"<h3>{title} {html.escape(version)}{badge}</h3>"]
            if repos["targets"]:
                block.append("<h4>Kernel Modules (<code>targets/&lt;target&gt;/&lt;subtarget&gt;/packages</code>)</h4>")
                block.append(render_table("Target", "target", repos["targets"], pages_base))
            if repos["packages"]:
                block.append("<h4>Userspace Packages (<code>packages/&lt;arch&gt;/tcp_brutal</code>)</h4>")
                block.append(render_table("Architecture", "arch", repos["packages"], pages_base))
            ver_blocks.append("".join(block))
        sections.append(f"<section><h2>{title}</h2>" + "".join(ver_blocks) + "</section>")

    key_url = html.escape(f"{pages_base}/public-key.pem")
    repo_url = html.escape(f"https://github.com/{repo}")

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>openwrt-tcp-brutal APK Repository</title>
  <style>
    :root {{ color-scheme: light dark; }}
    body {{ font-family: system-ui, -apple-system, sans-serif; max-width: 1120px; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; }}
    code, pre {{ font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; }}
    pre {{ padding: 0.9rem 1rem; border-radius: 6px; overflow-x: auto; background: rgba(127, 127, 127, 0.12); }}
    table {{ width: 100%; border-collapse: collapse; margin: 0.5rem 0 1.4rem; }}
    th, td {{ text-align: left; padding: 0.55rem 0.7rem; border-bottom: 1px solid rgba(127, 127, 127, 0.25); vertical-align: top; }}
    h4 {{ margin: 0.9rem 0 0.35rem; font-weight: 600; }}
    .badge {{ display: inline-block; padding: 0.1rem 0.45rem; font-size: 0.75rem; border-radius: 999px; background: #1f883d; color: #fff; vertical-align: middle; }}
    .meta {{ color: gray; font-size: 0.9rem; }}
  </style>
</head>
<body>
  <h1>openwrt-tcp-brutal APK Repository</h1>
  <p class="meta">
    Prebuilt <code>kmod-tcp-brutal</code>, <code>brutalctl</code>, and <code>luci-app-tcp-brutal</code> packages for OpenWrt &amp; ImmortalWrt (APK).
    Source: <a href="{repo_url}">{html.escape(repo)}</a> | Updated: {updated_at}
  </p>

  <h2>Public Key</h2>
  <p>Download and trust the signing public key: <a href="public-key.pem"><code>{key_url}</code></a></p>
  <pre><code>wget -O /etc/apk/keys/openwrt-tcp-brutal.pem {key_url}
grep -qxF '/etc/apk/keys/openwrt-tcp-brutal.pem' /etc/sysupgrade.conf || echo '/etc/apk/keys/openwrt-tcp-brutal.pem' &gt;&gt; /etc/sysupgrade.conf</code></pre>

  <h2>Quick Install (Auto-detect OpenWrt / ImmortalWrt version, target &amp; arch)</h2>
  <pre><code>. /etc/openwrt_release
DISTRO="$(echo "$DISTRIB_ID" | tr 'A-Z' 'a-z')"
cat &lt;&lt;EOF &gt; /etc/apk/repositories.d/tcp-brutal.list
{html.escape(pages_base)}/${{DISTRO}}/${{DISTRIB_RELEASE}}/targets/${{DISTRIB_TARGET}}/packages/packages.adb
{html.escape(pages_base)}/${{DISTRO}}/${{DISTRIB_RELEASE}}/packages/${{DISTRIB_ARCH}}/tcp_brutal/packages.adb
EOF
apk update
# Install LuCI Web UI (with Chinese translation):
apk add luci-app-tcp-brutal luci-i18n-tcp-brutal-zh-cn
# Or install CLI tool:
apk add brutalctl</code></pre>

  {"".join(sections)}
</body>
</html>
"""


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--repo", required=True)
    parser.add_argument("--openwrt-latest", required=True)
    parser.add_argument("--immortalwrt-latest", required=True)
    args = parser.parse_args()

    owner, name = args.repo.split("/", 1)
    pages_base = f"https://{owner}.github.io/{name}"

    data = collect_repos(args.root)
    manifest = {
        "repository": args.repo,
        "pages_url": pages_base,
        "public_key": f"{pages_base}/public-key.pem",
        "latest": {
            "openwrt": args.openwrt_latest,
            "immortalwrt": args.immortalwrt_latest,
        },
        "distros": data,
    }
    (args.root / "manifest.json").write_text(
        json.dumps(manifest, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    (args.root / "index.html").write_text(
        render_html(
            args.repo,
            pages_base,
            data,
            args.openwrt_latest,
            args.immortalwrt_latest,
        ),
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
