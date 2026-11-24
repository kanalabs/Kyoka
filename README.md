# Kyoka

Kyoka is a market for fan works of an official IP. The demo IP is Moriusa.

## What phase 1 does

- A fan joins the membership and gets a license from the IP owner.
- The fan makes a digital image (fan art, sticker, wallpaper, or icon) and submits it.
- The IP owner, or an approver, signs an approval for each work.
- The creator publishes the work on chain. The work is a derivative asset of the IP asset.
- A buyer pays in a stablecoin (USDSC) from their own wallet.
- The market contract splits each payment to the creator (70%), the IP owner (20%), and the platform (10%) in the same transaction.
- Every user signs with their own wallet. The server holds no key for a user action.

## Architecture

- ERC-8432 registry (`contracts/lib/erc-8432`, unmodified). It holds the IP asset, the license terms, the license agreements, and each fan work as a derivative record.
- `KyokaMarket` (`contracts/src`). It checks membership and license, checks the approval, takes the sale, and splits the payment.
- `KyokaMembership`. A free, non-transferable membership token.
- Server (`app/server.mjs`). It stores the files, runs the review queue, and keeps an index of market events. The chain is the source of truth for price, sales, and ownership.
- Client module (`app/web/client.js`). It wraps every user action for a wallet. The UI calls only this module.
- `app/web/shared.js`. It builds the approval typed data. The server and the client both use it.

## Run locally

You need Node 24, Foundry (`forge`, `anvil`, `cast`), and `git`.

```sh
./dev.sh
```

The script starts anvil, deploys the contracts, builds the UI, and starts the server on http://127.0.0.1:3000. The script uses the public anvil keys. They are for a local chain only.

Run the end-to-end check in a second terminal:

```sh
node app/e2e.mjs
```

The check needs a fresh `./dev.sh`. A second run on the same chain fails.

Run the browser test the same way. It drives Google Chrome with `puppeteer-core` and needs a fresh `./dev.sh` too:

```sh
cd app && npm run test:browser
```

Env: `BASE_URL` (default `http://127.0.0.1:3100`), `CHROME_PATH` (macOS default), `SHOTS_DIR` (default: a new temporary folder).

## A second copy

Set `PORT`, `ANVIL_PORT`, and `DATA_DIR` to run a second copy beside the first one. The tests above use this:

```sh
PORT=3100 ANVIL_PORT=8555 ./dev.sh
BASE_URL=http://127.0.0.1:3100 RPC_URL=http://127.0.0.1:8555 node app/e2e.mjs
```

The defaults are 3000, 8545, and `app/data`. The script deletes only `app/data` or a folder that it made with `mktemp`. A second copy uses its own deployment file, so `contracts/deployments/31337.json` stays as it was.

## Deploy to Soneium Minato

1. Get test ETH for the deployer and the IP owner from the Soneium Minato faucet.
2. Deploy the contracts. Set `PAY_TOKEN` to a USDSC token address. Without it, the script deploys the test token.

```sh
cd contracts
DEPLOYER_KEY=<key> IP_OWNER_KEY=<key> APPROVER=<address> PUBLIC_URL=<public url> \
  forge script script/Deploy.s.sol --rpc-url https://rpc.minato.soneium.org --broadcast
```

The script writes `contracts/deployments/1946.json`.

3. Start the server.

```sh
CHAIN_ID=1946 RPC_URL=https://rpc.minato.soneium.org PUBLIC_URL=<public url> node app/server.mjs
```

Server settings: `CHAIN_ID` (default 31337), `RPC_URL`, `PUBLIC_URL`, `PORT`, `HOST`, `APPROVER_KEY` (optional, signs approvals of icons), `JPY_PER_USD` (display only).
Use the same `PUBLIC_URL` for the deploy and the server. The registry stores URLs that start with it.

## What is not real yet

- The test token. On the testnet, the deploy script uses `MockUSDSC` unless you set `PAY_TOKEN`. Anyone can mint it.
- The age check. The "18 or older" setting is a self-declaration. A direct contract call skips it.
- ERC-8432 is a Draft. The registry is unaudited reference code and has an admin key.
- Soneium has published no shared registry address, so we deploy our own.
- The legal texts in `contracts/legal` are drafts.
- Startale login works on mainnet only.
