#!/bin/zsh
set -eu
umask 077
cd "${0:A:h}"
# Target replaced only when packaging for one architecture.
target=auto
arch=$(uname -m)
if [[ "$(/usr/sbin/sysctl -n hw.optional.arm64 2>/dev/null || true)" == 1 ]]; then arch=arm64; fi
[[ "$arch" == x86_64 ]] && arch=x64
if [[ "$target" != auto && "$arch" != "$target" ]]; then
  echo "Pacote para $target. Use a edição do RealWave para $arch."
  exit 1
fi
base="$HOME/Library/Application Support/RealWave"
nodeDir="$base/Runtime/node-v22.24.0-darwin-$arch"
node="$nodeDir/bin/node"
# Preserve the existing developer installation, even offline.
if [[ -f spicetify/scripts/build.cjs && -x /usr/local/bin/node ]]; then
  node=/usr/local/bin/node
fi
if [[ ! -x "$node" ]]; then
  case "$arch" in
    x64) expected=c31d8e8e0312aa534472f9bbc08745cc00df11ec32038a29a52c34a486478741 ;;
    arm64) expected=3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b ;;
    *) echo 'Arquitetura desconhecida.'; exit 1 ;;
  esac
  echo 'Preparando o Node.js privado do RealWave…'
  mkdir -p "$base/Runtime"
  staging=$(/usr/bin/mktemp -d "$base/Runtime/setup.XXXXXXXX")
  file="node-v22.24.0-darwin-$arch"
  /usr/bin/curl --proto '=https' --proto-redir '=https' --retry 2 -fsSL "https://nodejs.org/dist/v22.24.0/$file.tar.gz" -o "$staging/node.tar.gz"
  actual=$(/usr/bin/shasum -a 256 "$staging/node.tar.gz")
  if [[ "${actual%% *}" != "$expected" ]]; then echo 'Falha na verificação do Node.js.'; exit 1; fi
  /usr/bin/tar -xzf "$staging/node.tar.gz" -C "$staging" "$file/bin/node" "$file/LICENSE"
  /bin/mv -n "$staging/$file" "$nodeDir"
  if /bin/mv -n "$staging" "$HOME/.Trash/RealWave-${staging:t}"; then
    echo "Temporários do Node.js enviados à Lixeira: $staging"
  else
    echo "Arquivo de instalação mantido em $staging"
  fi
fi
exec "$node" installer/start.cjs "$@"
