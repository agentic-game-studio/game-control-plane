#!/usr/bin/env bash
# Build the release runtime for the 2D factory. Run against Godot's 4.6.2-stable
# source with Emscripten SDK 4.0.20 activated and SCons 4.9.1 on PATH.
# Usage: scripts/godot/build_platformer_web_template.sh /path/to/godot-4.6.2-stable
set -euo pipefail

source_dir=$(cd "${1:?Pass the Godot 4.6.2-stable source directory}" && pwd)
python3 - "$source_dir/version.py" <<'PY'
import runpy
import sys

version = runpy.run_path(sys.argv[1])
if tuple(version[key] for key in ("major", "minor", "patch", "status")) != (4, 6, 2, "stable"):
    sys.exit("Use Godot 4.6.2-stable sources for this export template.")
PY

scons -C "$source_dir" -j"${JOBS:-$(getconf _NPROCESSORS_ONLN)}" \
  platform=web target=template_release threads=no optimize=size_extra lto=full \
  disable_3d=yes disable_physics_3d=yes disable_navigation_3d=yes disable_navigation_2d=yes \
  disable_xr=yes disable_advanced_gui=yes deprecated=no modules_enabled_by_default=no \
  module_gdscript_enabled=yes module_godot_physics_2d_enabled=yes \
  module_text_server_fb_enabled=yes module_freetype_enabled=yes module_webp_enabled=yes

printf 'GODOT_WEB_TEMPLATE=%s\n' "$source_dir/bin/godot.web.template_release.wasm32.nothreads.zip"
