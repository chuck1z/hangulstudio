#!/bin/sh
# Vercel's build step: download the dictionary XML and build data/dictionary.sqlite,
# the same way stage 1 of the Dockerfile does. Skipped when the file is already
# there, for example when deploying from your own computer with `vercel deploy`.
set -eu

if [ -s data/dictionary.sqlite ]; then
  echo "Using the existing data/dictionary.sqlite"
  exit 0
fi

# The dictionary version is set in one place: the Dockerfile.
DICT_REF="${DICT_REF:-$(sed -n 's/^ARG DICT_REF=//p' Dockerfile | head -n 1)}"
PYTHON="$(command -v python3 || command -v python || true)"
[ -n "$PYTHON" ] || { echo "Python 3 is needed to build the dictionary." >&2; exit 1; }
command -v git >/dev/null || { echo "git is needed to download the dictionary." >&2; exit 1; }

ROOT="$(pwd)"
SRC="$(mktemp -d)"
trap 'rm -rf "$SRC"' EXIT
echo "Downloading korean-dict-nikl at $DICT_REF"
(
  cd "$SRC"
  git init -q
  git remote add origin https://github.com/spellcheck-ko/korean-dict-nikl.git
  git sparse-checkout set krdict
  git fetch -q --depth 1 --filter=blob:none origin "$DICT_REF"
  git checkout -q FETCH_HEAD
)
mkdir -p "$ROOT/data"
"$PYTHON" "$ROOT/scripts/build_dictionary.py" "$SRC/krdict" "$ROOT/data/dictionary.sqlite"
