import { Connection, PublicKey } from "https://esm.sh/@solana/web3.js@1.95.4?bundle&target=es2020";

const SCORER_URL = "https://score.kairo.win";
const DEFAULT_RPC_URL =
  "https://mainnet.helius-rpc.com/?api-key=eea40423-0fd8-4254-aada-f627b5ff6a66";
const PROGRAM_ID = new PublicKey("6MS8n87aRsXE5RjyVXuf9wcfARn5ut4m2YhBFE3kairo");
const MINT = new PublicKey("HEZhbPyEoCNtEuiJh7hLuG8uuyiceUp2yduCVFKkairo");
const GLOBAL_SEED = new TextEncoder().encode("global-v2");
const MINER_SEED = new TextEncoder().encode("miner-v2");

const EMISSION_SPIKE_KAIRO = 957_238.647208;
const EMISSION_SPIKE_H_SECONDS = 185_703;
const EMISSION_BASE_KAIRO = 19_042_761.352792;
const EMISSION_BASE_H_SECONDS = 31_536_000;
const ASYMPTOTE_KAIRO = 20_000_000;
const HASHRATE_HALFLIFE_SECONDS = 36 * 3600;

const els = {
  syncStatus: document.querySelector("#syncStatus"),
  lastSync: document.querySelector("#lastSync"),
  blockId: document.querySelector("#blockId"),
  networkGrid: document.querySelector("#networkGrid"),
  walletForm: document.querySelector("#walletForm"),
  walletInput: document.querySelector("#walletInput"),
  recentCount: document.querySelector("#recentCount"),
  recentAccounts: document.querySelector("#recentAccounts"),
  rpcInput: document.querySelector("#rpcInput"),
  refreshBtn: document.querySelector("#refreshBtn"),
  clearBtn: document.querySelector("#clearBtn"),
  autoBtn: document.querySelector("#autoBtn"),
  accountTotals: document.querySelector("#accountTotals"),
  accountsList: document.querySelector("#accountsList"),
  eventLog: document.querySelector("#eventLog"),
  feesChart: document.querySelector("#feesChart"),
  burnChart: document.querySelector("#burnChart"),
  feesTotal: document.querySelector("#feesTotal"),
  burnTotal: document.querySelector("#burnTotal"),
};

const state = {
  metrics: null,
  global: null,
  accounts: [],
  accountData: new Map(),
  auto: true,
  busy: false,
  logs: [],
  connection: null,
  rpcUrl: localStorage.getItem("kairo.rpcUrl") || DEFAULT_RPC_URL,
  recentAccounts: loadRecentAccounts(),
};

els.rpcInput.value = state.rpcUrl;

function getConnection() {
  if (!state.connection) {
    state.connection = new Connection(state.rpcUrl, "confirmed");
  }
  return state.connection;
}

function setStatus(mode, text) {
  els.syncStatus.className = `status-dot ${mode || ""}`.trim();
  els.syncStatus.textContent = text;
}

function log(line) {
  const stamp = new Date().toLocaleTimeString();
  state.logs.unshift(`[${stamp}] ${line}`);
  state.logs = state.logs.slice(0, 9);
  els.eventLog.textContent = state.logs.join("\n");
}

function timeoutSignal(ms) {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

async function fetchJson(url, ms = 15_000) {
  const res = await fetch(url, { signal: timeoutSignal(ms), cache: "no-store" });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

function shortWallet(wallet) {
  return wallet.length > 14 ? `${wallet.slice(0, 6)}...${wallet.slice(-6)}` : wallet;
}

function fmt(n, digits = 0) {
  if (n == null || !Number.isFinite(Number(n))) return "--";
  return Number(n).toLocaleString(undefined, { maximumFractionDigits: digits });
}

function fmtKairo(n, digits = 4) {
  return `${fmt(n, digits)} KAIRO`;
}

function fmtUsd(n) {
  if (n == null || !Number.isFinite(Number(n))) return "--";
  const v = Number(n);
  if (v === 0) return "$0";
  return v < 0.01 ? `$${v.toPrecision(2)}` : `$${v.toLocaleString(undefined, { maximumFractionDigits: 4 })}`;
}

function kairoUsdRate() {
  const price = Number(state.metrics?.kairoUsd);
  return Number.isFinite(price) && price > 0 ? price : null;
}

function fmtKairoUsdEstimate(kairo, suffix = "") {
  const price = kairoUsdRate();
  const amount = Number(kairo);
  if (!price || !Number.isFinite(amount)) return "USD estimate pending";
  return `~ ${fmtUsd(amount * price)}${suffix}`;
}

function usdEstimateLine(kairo, suffix = "") {
  return `<small class="usd-value">${fmtKairoUsdEstimate(kairo, suffix)}</small>`;
}

function fmtTime(ts) {
  if (!ts) return "--";
  return new Date(Number(ts) * 1000).toLocaleString();
}

function safeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => {
    const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" };
    return map[ch];
  });
}

function metric(label, value, sub = "") {
  return `<div class="metric"><span class="label">${label}</span><strong>${value}</strong>${
    sub ? `<span class="sub">${sub}</span>` : ""
  }</div>`;
}

function readU64(view, offset) {
  return view.getBigUint64(offset, true);
}

function readI64(view, offset) {
  return view.getBigInt64(offset, true);
}

function readU128(view, offset) {
  const lo = view.getBigUint64(offset, true);
  const hi = view.getBigUint64(offset + 8, true);
  return (hi << 64n) + lo;
}

function readPubkey(data, offset) {
  return new PublicKey(data.slice(offset, offset + 32)).toBase58();
}

function dataBytes(info) {
  if (!info?.data) return null;
  return new Uint8Array(info.data);
}

function parseGlobal(info) {
  const data = dataBytes(info);
  if (!data || data.length < 236) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let o = 8;
  const global = {
    authority: readPubkey(data, o),
    oraclePubkey: readPubkey(data, o + 32),
    mint: readPubkey(data, o + 64),
    treasury: readPubkey(data, o + 96),
  };
  o += 128;
  global.genesisTs = readI64(view, o);
  o += 8;
  global.lastUpdateTs = readI64(view, o);
  o += 8;
  global.accRewardPerHash = readU128(view, o);
  o += 16;
  global.totalHashRate = readU64(view, o);
  o += 8;
  global.totalMintedBase = readU64(view, o);
  o += 8;
  global.premineObserved = readU64(view, o);
  o += 8;
  global.initFeeLamports = readU64(view, o);
  o += 8;
  global.topoffFeeLamports = readU64(view, o);
  o += 8;
  global.minScore = readU64(view, o);
  o += 8;
  global.maxScore = readU64(view, o);
  o += 8;
  global.attestationValiditySecs = readI64(view, o);
  o += 8;
  global.active = data[o] === 1;
  global.paused = data[o + 1] === 1;
  return global;
}

function parseMiner(info, owner) {
  const data = dataBytes(info);
  if (!data || data.length < 137) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let o = 8;
  const miner = { owner: readPubkey(data, o) };
  o += 32;
  miner.hashRate = readU64(view, o);
  o += 8;
  miner.effectiveHashRate = readU64(view, o);
  o += 8;
  miner.lastTopupTs = readI64(view, o);
  o += 8;
  miner.rewardDebt = readU128(view, o);
  o += 16;
  miner.accruedBase = readU64(view, o);
  o += 8;
  miner.joinedTs = readI64(view, o);
  o += 8;
  miner.attestationExpiry = readI64(view, o);
  miner.ownerMatches = miner.owner === owner.toBase58();
  return miner;
}

function globalPda() {
  return PublicKey.findProgramAddressSync([GLOBAL_SEED], PROGRAM_ID)[0];
}

function minerPda(owner) {
  return PublicKey.findProgramAddressSync([MINER_SEED, owner.toBuffer()], PROGRAM_ID)[0];
}

function cumulativeEmissionKairo(elapsedSecs) {
  if (elapsedSecs <= 0) return 0;
  const emitted =
    EMISSION_SPIKE_KAIRO * (1 - Math.pow(2, -elapsedSecs / EMISSION_SPIKE_H_SECONDS)) +
    EMISSION_BASE_KAIRO * (1 - Math.pow(2, -elapsedSecs / EMISSION_BASE_H_SECONDS));
  return Math.min(emitted, ASYMPTOTE_KAIRO);
}

function dailyEmissionKairo(elapsedSecs) {
  return cumulativeEmissionKairo(elapsedSecs + 86_400) - cumulativeEmissionKairo(elapsedSecs);
}

function effectiveHashRate(base, lastTopupTs, nowSecs = Math.floor(Date.now() / 1000)) {
  const elapsed = nowSecs - Number(lastTopupTs);
  if (elapsed <= 0) return base;
  const halvings = Math.min(63, Math.floor(elapsed / HASHRATE_HALFLIFE_SECONDS));
  return Math.floor(base / 2 ** halvings);
}

function projectedDailyKairo(hashRate, totalHashRate, elapsedSecs) {
  if (!totalHashRate) return 0;
  return (dailyEmissionKairo(elapsedSecs) * hashRate) / totalHashRate;
}

function computeClaimableBase(global, miner, nowSecs) {
  const acc = BigInt(global.accRewardPerHash);
  const total = BigInt(global.totalHashRate);
  const genesis = BigInt(global.genesisTs);
  const last = BigInt(global.lastUpdateTs);
  let accNow = acc;
  if (total > 0n && BigInt(nowSecs) > last && genesis > 0n) {
    const elapsedNow = Number(BigInt(nowSecs) - genesis);
    const elapsedLast = Number(last - genesis);
    const deltaKairo = cumulativeEmissionKairo(elapsedNow) - cumulativeEmissionKairo(elapsedLast);
    const deltaBase = BigInt(Math.max(0, Math.floor(deltaKairo * 1e6)));
    accNow = acc + ((deltaBase << 64n) / total);
  }
  const pending = ((accNow - BigInt(miner.rewardDebt)) * BigInt(miner.hashRate)) >> 64n;
  return BigInt(miner.accruedBase) + pending;
}

function currentClaimable(data) {
  if (!state.global || !data?.miner) return 0;
  return Number(computeClaimableBase(state.global, data.miner, Math.floor(Date.now() / 1000))) / 1e6;
}

function accountProjection(data) {
  if (!state.global || !data?.miner) return 0;
  const now = Math.floor(Date.now() / 1000);
  const elapsed = Math.max(0, now - Number(state.global.genesisTs));
  const full = Number(data.miner.hashRate);
  const eff = effectiveHashRate(full, data.miner.lastTopupTs, now);
  return projectedDailyKairo(eff, Number(state.global.totalHashRate || 0n), elapsed);
}

async function fetchGlobal() {
  const info = await getConnection().getAccountInfo(globalPda(), "confirmed");
  return parseGlobal(info);
}

async function fetchTokenBalance(owner) {
  const accounts = await getConnection().getParsedTokenAccountsByOwner(owner, { mint: MINT }, "confirmed");
  return accounts.value.reduce((sum, item) => {
    const amount = item.account.data.parsed.info.tokenAmount.uiAmount || 0;
    return sum + amount;
  }, 0);
}

async function fetchAccount(wallet) {
  const owner = new PublicKey(wallet);
  const pda = minerPda(owner);
  const [score, minerInfo, tokenBalance] = await Promise.allSettled([
    fetchJson(`${SCORER_URL}/score/${wallet}`, 45_000),
    getConnection().getAccountInfo(pda, "confirmed"),
    fetchTokenBalance(owner),
  ]);

  const data = {
    wallet,
    pda: pda.toBase58(),
    score: null,
    miner: null,
    tokenBalance: 0,
    error: "",
    refreshedAt: Date.now(),
  };

  if (score.status === "fulfilled") data.score = score.value;
  if (minerInfo.status === "fulfilled") data.miner = parseMiner(minerInfo.value, owner);
  if (tokenBalance.status === "fulfilled") data.tokenBalance = tokenBalance.value;

  const failures = [score, minerInfo, tokenBalance]
    .filter((item) => item.status === "rejected")
    .map((item) => item.reason?.message || String(item.reason));
  if (failures.length) data.error = failures.join(" | ");

  return data;
}

function normalizeWallets(text) {
  const pieces = text
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  const out = [];
  const seen = new Set();
  for (const item of pieces) {
    try {
      const normalized = new PublicKey(item).toBase58();
      if (!seen.has(normalized)) {
        seen.add(normalized);
        out.push(normalized);
      }
    } catch {
      log(`skip invalid wallet: ${item}`);
    }
  }
  return out;
}

function normalizeStoredAccounts(items) {
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(items) ? items : []) {
    try {
      const raw = typeof item === "string" ? item : item?.wallet;
      const normalized = new PublicKey(String(raw)).toBase58();
      if (!seen.has(normalized)) {
        seen.add(normalized);
        out.push(normalized);
      }
    } catch {
      // Ignore stale local entries silently.
    }
  }
  return out;
}

function loadRecentAccounts() {
  const byWallet = new Map();
  const add = (wallet, updatedAt = Date.now()) => {
    try {
      const normalized = new PublicKey(String(wallet)).toBase58();
      const current = byWallet.get(normalized);
      if (!current || current.updatedAt < updatedAt) {
        byWallet.set(normalized, { wallet: normalized, updatedAt });
      }
    } catch {
      // Ignore stale local entries silently.
    }
  };

  try {
    const raw = localStorage.getItem("kairo.recentAccounts.v1");
    const parsed = JSON.parse(raw || "[]");
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        add(typeof item === "string" ? item : item?.wallet, Number(item?.updatedAt || Date.now()));
      }
    }
  } catch {
    // Keep going; the current watchlist and old saved lists may still migrate.
  }

  try {
    const oldLists = JSON.parse(localStorage.getItem("kairo.watchlists.v1") || "[]");
    if (Array.isArray(oldLists)) {
      for (const list of oldLists) {
        for (const wallet of normalizeStoredAccounts(list.accounts)) {
          add(wallet, Number(list.updatedAt || Date.now()));
        }
      }
    }
  } catch {
    // Ignore old malformed saved lists.
  }

  const savedAccounts = (localStorage.getItem("kairo.accounts") || "")
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  for (const wallet of savedAccounts) {
    add(wallet, Date.now());
  }

  return [...byWallet.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 30);
}

function persistRecentAccounts() {
  localStorage.setItem("kairo.recentAccounts.v1", JSON.stringify(state.recentAccounts));
}

function touchRecentAccounts(accounts, { silent = false } = {}) {
  const normalized = normalizeStoredAccounts(accounts);
  if (!normalized.length) {
    if (!silent) log("no wallet to remember");
    return;
  }

  const now = Date.now();
  const byWallet = new Map(state.recentAccounts.map((item) => [item.wallet, item]));
  for (const wallet of normalized) {
    byWallet.set(wallet, { wallet, updatedAt: now });
  }

  state.recentAccounts = [...byWallet.values()]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 30);
  persistRecentAccounts();
  renderRecentAccounts();
  if (!silent) log(`recent updated: ${normalized.length} wallet(s)`);
}

function removeRecentAccount(wallet) {
  state.recentAccounts = state.recentAccounts.filter((item) => item.wallet !== wallet);
  persistRecentAccounts();
  renderRecentAccounts();
  log(`removed recent: ${shortWallet(wallet)}`);
}

function addRecentToWatch(wallet) {
  const accounts = normalizeStoredAccounts([...state.accounts, wallet]);
  setAccounts(accounts);
  localStorage.removeItem("kairo.accountsCleared");
  log(`added to monitor: ${shortWallet(wallet)}`);
  refreshAll("recent");
}

function setAccounts(accounts) {
  state.accounts = accounts;
  localStorage.setItem("kairo.accounts", accounts.join("\n"));
  if (accounts.length) localStorage.removeItem("kairo.accountsCleared");
  els.walletInput.value = accounts.join("\n");
  renderAccounts();
  renderTotals();
  renderRecentAccounts();
}

async function refreshAll(reason = "auto") {
  if (state.busy) return;
  state.busy = true;
  setStatus("", "syncing");
  try {
    const [metrics, global] = await Promise.all([
      fetchJson(`${SCORER_URL}/metrics`, 15_000),
      fetchGlobal(),
    ]);
    state.metrics = metrics;
    state.global = global;
    renderNetwork();
    renderCharts();

    if (state.accounts.length) {
      const results = await Promise.allSettled(state.accounts.map(fetchAccount));
      for (const result of results) {
        if (result.status === "fulfilled") {
          state.accountData.set(result.value.wallet, result.value);
        } else {
          log(`account fetch failed: ${result.reason?.message || result.reason}`);
        }
      }
    }

    els.lastSync.textContent = `sync ${new Date().toLocaleTimeString()}`;
    setStatus("online", "online");
    log(`${reason}: metrics + ${state.accounts.length} account(s) synced`);
  } catch (error) {
    setStatus("error", "error");
    log(`sync failed: ${error.message || error}`);
  } finally {
    state.busy = false;
    renderAccounts();
    renderTotals();
  }
}

function renderNetwork() {
  const m = state.metrics;
  if (!m) {
    els.networkGrid.innerHTML = metric("status", "--", "waiting for metrics");
    return;
  }
  const change = Number(m.kairoChange24h ?? 0);
  const changeClass = change >= 0 ? "positive" : "negative";
  els.blockId.textContent = `block ${fmt(m.blockId)}`;
  els.networkGrid.innerHTML = [
    metric("$KAIRO", fmtUsd(m.kairoUsd), `<span class="${changeClass}">${change >= 0 ? "+" : ""}${fmt(change, 2)}%</span>`),
    metric("total mined", fmtKairo(m.minedKairo, 3), "network mined"),
    metric("network hashrate", fmt(m.totalHashRate), `${fmt(m.miners)} miners`),
    metric("fees collected", `${fmt(m.feesSol, 2)} SOL`, `${fmt(m.initCount)} init / ${fmt(m.topoffCount)} topoff`),
    metric("buyback", `${fmt(m.buybackSol, 2)} SOL`, `${fmt(m.kairoBought, 2)} KAIRO bought`),
    metric("burned", fmtKairo(m.kairoBurned, 2), `${fmt(m.burnTxs)} burn txs`),
    metric("current supply", fmtKairo(m.currentSupply, 2), m.capped ? "cap reached" : "cap open"),
    metric("SOL", fmtUsd(m.solUsd), `updated ${new Date(m.updatedAt).toLocaleTimeString()}`),
  ].join("");
}

function chart(svg, values, color) {
  const width = 640;
  const height = 160;
  const pad = 12;
  const max = Math.max(1e-9, ...values);
  const step = (width - pad * 2) / Math.max(1, values.length - 1);
  const points = values
    .map((value, i) => {
      const x = pad + i * step;
      const y = height - pad - (value / max) * (height - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const bars = values
    .map((value, i) => {
      const x = pad + i * step - Math.max(2, step * 0.32) / 2;
      const barH = (value / max) * (height - pad * 2);
      const y = height - pad - barH;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(2, step * 0.32).toFixed(
        1,
      )}" height="${barH.toFixed(1)}" fill="${color}" opacity="0.46"></rect>`;
    })
    .join("");
  svg.innerHTML = `
    <line x1="${pad}" x2="${width - pad}" y1="${height - pad}" y2="${height - pad}" stroke="var(--line-2)" />
    <polyline points="${points}" fill="none" stroke="${color}" stroke-width="3" vector-effect="non-scaling-stroke" />
    ${bars}
  `;
}

function renderCharts() {
  const hourly = state.metrics?.hourly || [];
  const activeStart = hourly.findIndex((item) => item.feesSol || item.buybackSol || item.kairoBurned);
  const slice = hourly.slice(activeStart >= 0 ? Math.max(0, activeStart - 1) : Math.max(0, hourly.length - 18));
  chart(els.feesChart, slice.map((item) => item.feesSol), "var(--green)");
  chart(els.burnChart, slice.map((item) => item.kairoBurned), "var(--gold)");
  els.feesTotal.textContent = `${fmt(state.metrics?.feesSol, 2)} SOL`;
  els.burnTotal.textContent = fmtKairo(state.metrics?.kairoBurned, 2);
}

function breakdownValue(score, key) {
  const value = score?.breakdown?.[key];
  if (value == null) return 0;
  return Number(value);
}

function factor(label, value) {
  const v = Math.max(0, Math.min(1, Number(value) || 0));
  return `<div class="factor"><span>${label}</span><meter min="0" max="1" value="${v}"></meter></div>`;
}

function renderAccounts() {
  if (!state.accounts.length) {
    els.accountsList.innerHTML = `<div class="empty-state">$ accounts --empty</div>`;
    return;
  }

  els.accountsList.innerHTML = state.accounts
    .map((wallet) => {
      const data = state.accountData.get(wallet);
      if (!data) {
        return `<article class="account-row"><div class="account-head"><code class="wallet-code">${safeText(
          wallet,
        )}</code><span class="badge">queued</span></div><div class="account-foot">waiting for sync</div></article>`;
      }

      const miner = data.miner;
      const score = data.score;
      const status = data.error ? "error" : miner ? "mining" : "preview";
      const badge = data.error ? "error" : miner ? "mining" : "not mining";
      const now = Math.floor(Date.now() / 1000);
      const baseHr = miner ? Number(miner.hashRate) : Number(score?.score ?? 0);
      const effHr = miner ? effectiveHashRate(baseHr, miner.lastTopupTs, now) : baseHr;
      const claimable = currentClaimable(data);
      const projected = accountProjection(data);
      const accrued = miner ? Number(miner.accruedBase) / 1e6 : 0;

      return `
        <article class="account-row">
          <div class="account-head">
            <code class="wallet-code">${safeText(wallet)}</code>
            <span class="badge ${status}">${badge}</span>
          </div>
          <div class="account-metrics">
            <div><span>claimable mined</span><strong>${fmtKairo(claimable, 5)}</strong>${usdEstimateLine(claimable)}</div>
            <div><span>projected / day</span><strong>${fmtKairo(projected, 3)}</strong>${usdEstimateLine(projected, " / day")}</div>
            <div><span>effective hash</span><strong>${fmt(effHr)}</strong></div>
            <div><span>full hash</span><strong>${fmt(baseHr)}</strong></div>
            <div><span>wallet balance</span><strong>${fmtKairo(data.tokenBalance, 4)}</strong>${usdEstimateLine(data.tokenBalance)}</div>
            <div><span>settled accrued</span><strong>${fmtKairo(accrued, 5)}</strong></div>
            <div><span>joined</span><strong>${miner ? fmtTime(miner.joinedTs) : "--"}</strong></div>
            <div><span>last topoff</span><strong>${miner ? fmtTime(miner.lastTopupTs) : "--"}</strong></div>
            <div><span>attestation</span><strong>${miner ? fmtTime(miner.attestationExpiry) : "--"}</strong></div>
            <div><span>miner PDA</span><strong>${shortWallet(data.pda)}</strong></div>
          </div>
          <div class="factors">
            ${factor("age", breakdownValue(score, "age"))}
            ${factor("trades", breakdownValue(score, "trade"))}
            ${factor("volume", breakdownValue(score, "vol"))}
            ${factor("hold", breakdownValue(score, "hold"))}
          </div>
          <div class="account-foot">
            <span>score ${fmt(score?.score)}</span>
            <span>${data.error ? `<span class="error-text">${safeText(data.error)}</span>` : `updated ${new Date(data.refreshedAt).toLocaleTimeString()}`}</span>
          </div>
        </article>
      `;
    })
    .join("");
}

function renderTotals() {
  let mining = 0;
  let claimable = 0;
  let projected = 0;
  let balance = 0;
  let effHash = 0;
  for (const wallet of state.accounts) {
    const data = state.accountData.get(wallet);
    if (!data) continue;
    if (data.miner) mining += 1;
    claimable += currentClaimable(data);
    projected += accountProjection(data);
    balance += data.tokenBalance || 0;
    if (data.miner) {
      effHash += effectiveHashRate(
        Number(data.miner.hashRate),
        data.miner.lastTopupTs,
        Math.floor(Date.now() / 1000),
      );
    }
  }

  els.accountTotals.innerHTML = [
    metric("accounts", fmt(state.accounts.length), `${fmt(mining)} mining`),
    metric("total claimable", fmtKairo(claimable, 5), fmtKairoUsdEstimate(claimable)),
    metric("total projected", fmtKairo(projected, 3), fmtKairoUsdEstimate(projected, " / day")),
    metric("total balance", fmtKairo(balance, 4), fmtKairoUsdEstimate(balance)),
    metric("est. total value", fmtKairo(claimable + balance, 4), fmtKairoUsdEstimate(claimable + balance)),
    metric("effective hash", fmt(effHash), "watchlist"),
    metric("network share", `${fmt(state.metrics?.totalHashRate ? (effHash / state.metrics.totalHashRate) * 100 : 0, 5)}%`),
  ].join("");
}

function renderRecentAccounts() {
  const sorted = [...state.recentAccounts].sort((a, b) => b.updatedAt - a.updatedAt);
  els.recentCount.textContent = `${fmt(sorted.length)} recent`;

  if (!sorted.length) {
    els.recentAccounts.innerHTML = `<div class="saved-empty">$ no recent addresses yet</div>`;
    return;
  }

  const active = new Set(state.accounts);
  els.recentAccounts.innerHTML = sorted
    .map((item) => {
      const isWatching = active.has(item.wallet);
      return `
        <div class="saved-row ${isWatching ? "active" : ""}" data-wallet="${safeText(item.wallet)}">
          <div class="saved-meta">
            <div class="saved-name">${safeText(shortWallet(item.wallet))}</div>
            <div class="saved-detail">${safeText(item.wallet)} · ${new Date(item.updatedAt).toLocaleString()}</div>
          </div>
          <div class="saved-actions">
            <button type="button" class="load-list" data-action="add" data-wallet="${safeText(item.wallet)}" ${
              isWatching ? "disabled" : ""
            }>${isWatching ? "watching" : "add"}</button>
            <button type="button" class="delete-list" data-action="remove" data-wallet="${safeText(
              item.wallet,
            )}">remove</button>
          </div>
        </div>
      `;
    })
    .join("");
}

function hydrate() {
  const saved = localStorage.getItem("kairo.accounts") || "";
  let accounts = normalizeWallets(saved);
  const manuallyCleared = localStorage.getItem("kairo.accountsCleared") === "1";
  if (!accounts.length && !manuallyCleared && state.recentAccounts.length) {
    accounts = state.recentAccounts.map((item) => item.wallet);
  }
  setAccounts(accounts);
  if (accounts.length) touchRecentAccounts(accounts, { silent: true });
  renderNetwork();
  renderCharts();
  renderTotals();
  renderRecentAccounts();
  log("terminal ready");
}

els.walletForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const accounts = normalizeWallets(els.walletInput.value);
  localStorage.removeItem("kairo.accountsCleared");
  setAccounts(accounts);
  touchRecentAccounts(accounts);
  refreshAll("manual");
});

els.recentAccounts.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest("button[data-action][data-wallet]");
  if (!button) return;

  const wallet = button.dataset.wallet;
  if (!wallet) return;

  if (button.dataset.action === "add") {
    addRecentToWatch(wallet);
    return;
  }

  if (button.dataset.action === "remove") {
    removeRecentAccount(wallet);
  }
});

els.refreshBtn.addEventListener("click", () => refreshAll("manual"));

els.clearBtn.addEventListener("click", () => {
  state.accountData.clear();
  localStorage.setItem("kairo.accountsCleared", "1");
  setAccounts([]);
  log("monitor cleared; recent kept");
});

els.autoBtn.addEventListener("click", () => {
  state.auto = !state.auto;
  els.autoBtn.setAttribute("aria-pressed", String(state.auto));
  els.autoBtn.textContent = state.auto ? "auto on" : "auto off";
  log(`auto ${state.auto ? "enabled" : "disabled"}`);
});

els.rpcInput.addEventListener("change", () => {
  const next = els.rpcInput.value.trim() || DEFAULT_RPC_URL;
  state.rpcUrl = next;
  state.connection = null;
  localStorage.setItem("kairo.rpcUrl", next);
  log("rpc endpoint updated");
  refreshAll("rpc");
});

hydrate();
refreshAll("boot");

setInterval(() => {
  renderAccounts();
  renderTotals();
}, 1000);

setInterval(() => {
  if (state.auto) refreshAll("auto");
}, 15_000);
