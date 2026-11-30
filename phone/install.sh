#!/data/data/com.termux/files/usr/bin/bash
# Installs, or updates, FindDira on an Android phone inside Termux (install Termux from F-Droid).
#
#   curl -fsSL https://github.com/eitanlmh/find_dira/releases/download/phone/install.sh | bash
#
# Running it again updates the app. Your likes, settings and collected listings are kept.

# Everything is inside main(), so bash has read the whole script before anything runs
# (with `curl | bash` the script arrives on stdin).
main() {
  set -eu
  local base="${FIND_DIRA_BASE:-https://github.com/eitanlmh/find_dira/releases/download/phone}"
  local app="$HOME/find-dira"

  if [ -z "${PREFIX:-}" ] || ! command -v pkg >/dev/null 2>&1; then
    echo "This installer is for Termux on Android: https://f-droid.org/packages/com.termux/" >&2
    exit 1
  fi

  echo "==> 1/3  Node.js"
  if node -e "require('node:sqlite')" >/dev/null 2>&1; then
    echo "Node.js $(node -v) is ready."
  else
    echo "Installing Node.js. The first time this takes a few minutes."
    yes | pkg upgrade -y || true
    if ! pkg install -y nodejs-lts || ! node -e "require('node:sqlite')" >/dev/null 2>&1; then
      echo >&2
      echo "Couldn't install Node.js. Check the internet connection and run the same line again." >&2
      echo "If it keeps failing, run  termux-change-repo  (pick any mirror) and try again." >&2
      exit 1
    fi
  fi

  echo "==> 2/3  FindDira"
  local tmp
  tmp="$(mktemp -d)"
  if ! curl -fL --progress-bar "$base/find-dira-phone.tar.gz" -o "$tmp/find-dira.tar.gz"; then
    echo "Couldn't download FindDira. Check the internet connection and run the same line again." >&2
    exit 1
  fi
  mkdir -p "$app"
  rm -rf "$app/web"
  tar -xzf "$tmp/find-dira.tar.gz" -C "$app" --strip-components=1
  rm -rf "$tmp"
  cat "$app/VERSION"

  echo "==> 3/3  The finddira command"
  cp "$app/finddira" "$PREFIX/bin/finddira"
  chmod 755 "$PREFIX/bin/finddira"

  echo
  echo "Installed. Next time, open Termux and type:  finddira"
  echo
  finddira stop >/dev/null 2>&1 || true
  exec finddira
}

main "$@"
