#!/bin/bash
# поддельный docker для test_locale_overlay.py: run ... cat <img> <path> → base-<img>.json из своего каталога (тест копирует его во временный)
if [[ "$1" == run ]]; then f="$(dirname "$0")/base-${@: -2:1}.json"; [[ -f "$f" ]] && cat "$f" && exit 0; echo "no image" >&2; exit 1; fi
exit 0
