#!/usr/bin/env bash
# Local demo: anvil, contracts, and the web app. Run from any directory.
set -euo pipefail
cd "$(dirname "$0")"

# These are the public keys of anvil accounts 0, 1, and 2. Everyone knows them.
# They work on a local chain only. Never use them on a real network.
KEY0=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
KEY1=0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d
KEY2=0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a
# A second copy can run beside the first: PORT=3100 ANVIL_PORT=8555 ./dev.sh
PORT=${PORT:-3000}
ANVIL_PORT=${ANVIL_PORT:-8545}
RPC=http://127.0.0.1:$ANVIL_PORT
export CHAIN_ID=31337 PORT RPC_URL=$RPC PUBLIC_URL=http://127.0.0.1:$PORT
# The script deletes only the default data folder, or a folder that it made itself with mktemp.
OWN_DATA=
if [ -z "${DATA_DIR:-}" ]; then
  if [ "$PORT" = 3000 ] && [ "$ANVIL_PORT" = 8545 ]; then
    DATA_DIR=$PWD/app/data
  else
    DATA_DIR=$(mktemp -d "${TMPDIR:-/tmp}/kyoka-data.XXXXXX")
    OWN_DATA=$DATA_DIR
  fi
fi
export DATA_DIR

# Fetch the contract dependencies if they are absent.
if [ ! -d contracts/lib/erc-8432/src ]; then
  rm -rf contracts/lib/erc-8432
  git clone https://github.com/sgc-web3/erc-8432 contracts/lib/erc-8432
  git -C contracts/lib/erc-8432 checkout 806ba7c6a53d7e9d4aa073e2561a7986415f2bd3
fi
[ -d contracts/lib/forge-std/src ] || (cd contracts && forge install foundry-rs/forge-std --no-git)

ANVIL_PID=
SERVER_PID=
cleanup() {
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null || true
  [ -n "$ANVIL_PID" ] && kill "$ANVIL_PID" 2>/dev/null || true
  [ -n "$OWN_DATA" ] && rm -rf "$OWN_DATA" || true
  [ -n "${DEPLOYMENT_FILE:-}" ] && rm -f "$DEPLOYMENT_FILE" || true
}
trap cleanup EXIT
trap 'exit 143' INT TERM

if ! nc -z 127.0.0.1 "$ANVIL_PORT" 2>/dev/null; then
  anvil --silent --port "$ANVIL_PORT" &
  ANVIL_PID=$!
  until nc -z 127.0.0.1 "$ANVIL_PORT" 2>/dev/null; do sleep 0.2; done
fi

(cd contracts && forge build --quiet)
APPROVER=$(cast wallet address --private-key "$KEY2")
DEPLOY_FILE=contracts/deployments/31337.json
KEEP=$(mktemp "${TMPDIR:-/tmp}/kyoka-deploy.XXXXXX")
cp "$DEPLOY_FILE" "$KEEP" 2>/dev/null || true
(cd contracts && DEPLOYER_KEY=$KEY0 IP_OWNER_KEY=$KEY1 APPROVER=$APPROVER \
  forge script script/Deploy.s.sol --rpc-url "$RPC" --broadcast >/dev/null)
if [ "$PORT" != 3000 ] || [ "$ANVIL_PORT" != 8545 ]; then
  # The terms on chain hold the public URL, so this deployment differs from the default one.
  # The server of this copy reads its own file. The default file stays as it was.
  DEPLOYMENT_FILE=$(mktemp "${TMPDIR:-/tmp}/kyoka-deploy.XXXXXX")
  mv "$DEPLOY_FILE" "$DEPLOYMENT_FILE"
  [ -s "$KEEP" ] && cp "$KEEP" "$DEPLOY_FILE"
  export DEPLOYMENT_FILE
fi
rm -f "$KEEP"

# A new chain needs a new database. Delete only a folder that this script may delete.
if [ -n "$OWN_DATA" ]; then rm -rf "$OWN_DATA"/*
elif [ "$DATA_DIR" = "$PWD/app/data" ]; then rm -rf "$DATA_DIR"
elif [ -e "$DATA_DIR/kyoka.db" ]; then echo "DATA_DIR $DATA_DIR already has a database. Use an empty folder." >&2; exit 1
fi
[ -d app/node_modules ] || (cd app && npm install)
(cd app && npm run build --silent)

cat <<MSG
Anvil accounts:
  0  platform and treasury
  1  IP owner
  2  auto-approver (the server signs with this key)
  3  fan and creator
  4  fan and creator
  5  buyer
Open http://127.0.0.1:$PORT
MSG
APPROVER_KEY=$KEY2 node app/server.mjs &
SERVER_PID=$!
wait "$SERVER_PID"
