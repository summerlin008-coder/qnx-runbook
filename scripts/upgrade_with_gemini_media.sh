#!/usr/bin/env bash
set -euo pipefail

# Optional media upgrade script when GEMINI_API_KEY is configured for `/Users/summerlin/.local/bin/gemini-api`.
# Replaces fallback TTS/static backdrop audio with Gemini Lyria 3.5 background music,
# Gemini Omni 1.2 Flash intro/transition clips, and Gemini 3.8 Flash TTS narration.

GEMINI_CLI="${GEMINI_CLI:-/Users/summerlin/.local/bin/gemini-api}"
OUT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/.qnx-artifacts/gemini-media"
mkdir -p "$OUT_DIR"

if ! command -v "$GEMINI_CLI" >/dev/null 2>&1; then
  echo "Error: gemini-api CLI not found at $GEMINI_CLI" >&2
  exit 1
fi

if [[ -z "${GEMINI_API_KEY:-}" ]]; then
  echo "GEMINI_API_KEY is not set. Checking gemini-api whoami..."
  "$GEMINI_CLI" whoami || true
  echo "Set GEMINI_API_KEY (or configure ~/.config/gemini-api/config.yaml) and re-run this script."
  exit 1
fi

echo "[1/3] Generating Lyria 3.5 original instrumental background track..."
"$GEMINI_CLI" music \
  --model lyria-3.5 \
  --prompt "Minimalist precision dark-tech ambient pulse, subtle analog synth arpeggio, calm engineering documentary bed, 96 BPM, instrumental only" \
  --output "$OUT_DIR/bg_lyria35.wav"

echo "[2/3] Generating Gemini 3.8 Flash TTS voiceover..."
"$GEMINI_CLI" tts \
  --model gemini-3.8-flash-tts \
  --text "Meet QNX Runbook: pre-boot static diagnostics, real QNX OS 8.0 QEMU serial capture, and a step-by-step reproducible Codelab." \
  --output "$OUT_DIR/narration_gemini.wav"

echo "[3/3] Generating Gemini Omni 1.2 Flash intro bumper..."
"$GEMINI_CLI" video \
  --model gemini-omni-1.2-flash \
  --prompt "Clean dark obsidian telemetry oscilloscope grid with a crisp amber heartbeat line glowing softly across a minimalist hardware engineering monitor, 4 seconds, no text" \
  --output "$OUT_DIR/intro_omni12.mp4"

echo "Generated Gemini media assets in $OUT_DIR"
ls -lh "$OUT_DIR"
