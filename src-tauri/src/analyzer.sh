#!/bin/sh
set -eu
umask 077
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
export UV_NO_CONFIG=1 UV_PYTHON_INSTALL_DIR="$PWD/python" UV_CACHE_DIR="$PWD/cache"
export UV_PYTHON_PREFERENCE=only-managed UV_HTTP_TIMEOUT=180 UV_NO_PROGRESS=1
case "$(uname -m)" in
  arm64)
    wheel=b2/26/bd6438cf6d84a6b0b608bcbe9f353d8e424f8fe3b1b73a768984a76bf80b/uv-0.9.5-py3-none-macosx_11_0_arm64.whl
    hash=8603bb902e578463c50c3ddd4ee376ba4172ccdf4979787f8948747d1bb0e18b
    torch=2.6.0 ;;
  x86_64)
    wheel=4e/6c/3508d67f80aac0ddb5806680a6735ff6cb5a14e9b697e5ae145b01050880/uv-0.9.5-py3-none-macosx_10_12_x86_64.whl
    hash=922cd784cce36bbdc7754b590d28c276698c85791c18cd4c6a7e917db4480440
    torch=2.2.2 ;;
  *) exit 1 ;;
esac
echo 'Downloading setup tools'
verify() { printf '%s  uv.whl\n' "$hash" | shasum -a 256 -c - >/dev/null; }
if ! test -f uv.whl || ! verify; then
  curl -q -fsSL --proto '=https' --retry 3 --max-time 300 "https://files.pythonhosted.org/packages/$wheel" -o uv.whl
  verify
fi
unzip -p uv.whl uv-0.9.5.data/scripts/uv > uv
chmod 700 uv
if [ "${OTO_TOOLS_ONLY:-}" = 1 ]; then exit 0; fi
echo 'Installing private Python runtime'
./uv venv --python 3.11 --allow-existing env
echo 'Installing audio and analysis libraries'
./uv pip install --python env/bin/python "torch==$torch" "torchaudio==$torch" -r requirements.txt
./env/bin/python -I fetch_models.py
