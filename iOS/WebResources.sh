#!/bin/sh
set -eu

if [ -z "${PROJECT_DIR:-}" ] || [ -z "${BUILT_PRODUCTS_DIR:-}" ] || [ -z "${UNLOCALIZED_RESOURCES_FOLDER_PATH:-}" ]; then
  echo "Web resource copy requires Xcode build environment variables." >&2
  exit 1
fi

source_dir="${PROJECT_DIR}/Web"
index_file="${source_dir}/index.html"
if [ ! -f "$index_file" ]; then
  echo "Web/index.html is not present yet; building the native offline placeholder."
  exit 0
fi

resources_dir="${BUILT_PRODUCTS_DIR}/${UNLOCALIZED_RESOURCES_FOLDER_PATH}"
target_dir="${resources_dir}/Web"
mkdir -p "$resources_dir"
rm -rf "$target_dir"
/usr/bin/ditto "$source_dir" "$target_dir"
