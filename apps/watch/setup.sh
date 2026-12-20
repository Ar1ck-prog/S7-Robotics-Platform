#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
D="${WATCH_DATA:-$HOME/Library/Application Support/S7Watch}"
mkdir -p "$D/model"
uv venv --allow-existing --python 3.12 "$D/venv"
uv pip install --python "$D/venv/bin/python" -r requirements.txt
base=https://huggingface.co/archit11/videomae-base-finetuned-fight-nofight/resolve/9d91868d20674ad4ca0bcb8abadc5904b63229e2
for f in config.json preprocessor_config.json model.safetensors; do
  if [[ ! -s "$D/model/$f" ]]; then
    curl -fsSL --retry 2 "$base/$f" -o "$D/model/$f.part"
    mv "$D/model/$f.part" "$D/model/$f"
  fi
done
(cd "$D/model" && echo '25ffa88dcc22f8de83bbdf8e33d217cd306d05c53a2079b5eacff58113c753fc  model.safetensors' | shasum -a 256 -c -)
swiftc -parse-as-library Hall.swift -o "$D/hall"
if [[ ! -f "$D/camera.env" ]]; then cp camera.example "$D/camera.env"; fi
echo "Edit $D/camera.env before starting Watch."
