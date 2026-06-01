# bangyusparkir

Terminal-style dashboard for monitoring Kairo mining stats and watched Solana
wallet addresses.

Live app:
https://kairo-terminal-dashboard.vercel.app

## Data sources

- Kairo network metrics: `https://score.kairo.win/metrics`
- Wallet score: `https://score.kairo.win/score/{wallet}`
- Miner and token balances: Solana mainnet RPC

USD estimates use the live KAIRO price from the metrics endpoint.
Watched addresses and recent addresses are stored locally in each browser.
