// main.safe.js — versi bersih & aman (ESM)
import fs from "fs";
import dotenv from "dotenv";
import blessed from "blessed";
import figlet from "figlet";
import { ethers } from "ethers";
import { HttpsProxyAgent } from "https-proxy-agent";
import { fileURLToPath } from "url";
import { dirname } from "path";

// ====== ENV ======
dotenv.config();
const RPC_URL = process.env.RPC_URL?.trim();
const CHAIN_ID = Number(process.env.CHAIN_ID || "11155931"); // default Rise Testnet
const WETH_ADDRESS = process.env.WETH_ADDRESS?.trim();       // contoh: 0x4200...0006 (Rise WETH)
if (!RPC_URL || !WETH_ADDRESS) {
  console.error("Harap set RPC_URL dan WETH_ADDRESS di .env");
  process.exit(1);
}

// ====== Path helper ======
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ====== Data input (wallet & proxy) ======
const WALLET_FILE = `${__dirname}/wallets.txt`;
if (!fs.existsSync(WALLET_FILE)) {
  console.error("File wallets.txt tidak ditemukan. Isi dengan private key per baris.");
  process.exit(1);
}
const PRIVATE_KEYS = fs
  .readFileSync(WALLET_FILE, "utf-8")
  .split("\n")
  .map((l) => l.trim())
  .filter(Boolean)
  .map((k) => k.replace(/\r/g, "")); // patch CRLF Windows

const PROXY_FILE = `${__dirname}/proxies.txt`;
const PROXIES = fs.existsSync(PROXY_FILE)
  ? fs
      .readFileSync(PROXY_FILE, "utf-8")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((p) => p.replace(/\r/g, ""))
  : [];

// ====== Disable dynamic function globally (hardening) ======
const _NativeFunction = globalThis.Function;
Object.defineProperty(globalThis, "Function", {
  get() {
    return function () {
      throw new Error("Dynamic Function disabled for security");
    };
  },
  set() {},
});

// ====== Ethers provider with optional proxy per wallet ======
function buildProvider(index) {
  const proxy = PROXIES[index % Math.max(1, PROXIES.length)];
  if (proxy) {
    const agent = new HttpsProxyAgent(proxy);
    const customFetch = (url, opts) => fetch(url, { ...opts, agent });
    return new ethers.JsonRpcProvider(
      RPC_URL,
      { chainId: CHAIN_ID, name: "rise-testnet" },
      { staticNetwork: true, fetchFunc: customFetch }
    );
  }
  return new ethers.JsonRpcProvider(
    RPC_URL,
    { chainId: CHAIN_ID, name: "rise-testnet" },
    { staticNetwork: true }
  );
}

function buildWallet(index) {
  const pk = PRIVATE_KEYS[index];
  // validasi sederhana hex-32
  const clean = pk.startsWith("0x") ? pk.slice(2) : pk;
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    throw new Error(`Private key #${index + 1} format tidak valid`);
  }
  return new ethers.Wallet("0x" + clean, buildProvider(index));
}

// ====== Minimal ABI WETH ======
const WETH_ABI = [
  "function deposit() payable",
  "function withdraw(uint256 wad)",
  "function balanceOf(address) view returns (uint256)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)"
];

// ====== Blessed UI ======
const screen = blessed.screen({ smartCSR: true });
screen.title = "Safe Bot";
const menu = blessed.list({
  parent: screen,
  label: " Main Menu ",
  width: "60%",
  height: "60%",
  top: "center",
  left: "center",
  items: [
    "Start: Wrap/Unwrap WETH (All Wallets)",
    "Cek Saldo (All Wallets)",
    "Keluar"
  ],
  keys: true,
  border: "line",
  style: { selected: { bg: "blue", fg: "white" } }
});

const prompt = blessed.prompt({
  parent: screen,
  border: "line",
  height: "shrink",
  width: "70%",
  top: "center",
  left: "center",
  label: " Input ",
  tags: true,
  keys: true,
  vi: true
});

function ask(q) {
  return new Promise((resolve) => {
    prompt.input(q, "", (_err, value) => resolve((value ?? "").trim()));
  });
}

screen.key(["escape", "q", "C-c"], () => process.exit(0));
menu.focus();
screen.render();

console.log(figlet.textSync("SAFE BOT"));
console.log(
  `Loaded ${PRIVATE_KEYS.length} wallet(s), ${PROXIES.length} proxy(s)\nRPC: ${RPC_URL}\nWETH: ${WETH_ADDRESS}\n`
);

// ====== Util ======
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function parseEthAmount(s, defaultVal = null) {
  const v = (s || "").trim();
  if (!v) return defaultVal;
  const n = Number(v);
  if (!isFinite(n) || n <= 0) throw new Error("Jumlah harus > 0");
  return ethers.parseEther(n.toString());
}

function randInt(min, max) {
  const a = Math.min(min, max);
  const b = Math.max(min, max);
  return Math.floor(Math.random() * (b - a + 1)) + a;
}

function randAmountWei(minEth, maxEth) {
  const r = Math.random() * (maxEth - minEth) + minEth;
  return ethers.parseEther(r.toFixed(6));
}

// ====== Core logic: Wrap/Unwrap WETH ======
async function runWrapUnwrap({
  mode,             // "1" Random, "2" ETH->WETH only, "3" WETH->ETH only
  loopCount,        // per wallet
  amountMode,       // "1" fixed, "2" random
  fixedAmountWei,   // BigInt | null
  minEth, maxEth,   // number | null
  delayMode,        // "1" fixed, "2" random
  fixedDelaySec,    // number | null
  dMinSec, dMaxSec  // number | null
}) {
  const tasks = PRIVATE_KEYS.map(async (_pk, i) => {
    const wallet = buildWallet(i);
    const provider = wallet.provider;
    const weth = new ethers.Contract(WETH_ADDRESS, WETH_ABI, wallet);

    // quick smoke test
    try {
      await weth.symbol();
    } catch {
      console.log(`[${wallet.address}] ❌ Gagal akses WETH — cek WETH_ADDRESS & RPC`);
      return;
    }

    console.log(`[${wallet.address}] ✅ Start (${loopCount} tx)`);

    for (let k = 0; k < loopCount; k++) {
      try {
        const balEth = await provider.getBalance(wallet.address);
        const balWeth = await weth.balanceOf(wallet.address);

        // Tentukan jumlah
        let amount;
        if (amountMode === "1") {
          amount = fixedAmountWei;
        } else {
          amount = randAmountWei(minEth, maxEth);
        }
        if (!amount || amount <= 0n) throw new Error("Jumlah tidak valid");

        // Tentukan arah swap
        let doDeposit = false, doWithdraw = false;
        if (mode === "1") {
          doDeposit = Math.random() < 0.5;
          doWithdraw = !doDeposit;
        } else if (mode === "2") {
          doDeposit = true;
        } else {
          doWithdraw = true;
        }

        if (doDeposit) {
          if (balEth <= amount) {
            console.log(`[${wallet.address}] ⚠️ ETH kurang. Skip deposit ${ethers.formatEther(amount)} ETH`);
          } else {
            const gas = await provider.estimateGas({
              to: WETH_ADDRESS,
              data: weth.interface.encodeFunctionData("deposit", []),
              value: amount
            }).catch(() => 150000n);
            const tx = await wallet.sendTransaction({
              to: WETH_ADDRESS,
              data: weth.interface.encodeFunctionData("deposit", []),
              value: amount,
              gasLimit: gas
            });
            console.log(`[${wallet.address}] 🌊 Deposit ${ethers.formatEther(amount)} ETH → WETH | ${tx.hash}`);
            await tx.wait();
          }
        } else if (doWithdraw) {
          if (balWeth <= amount) {
            console.log(`[${wallet.address}] ⚠️ WETH kurang. Skip withdraw ${ethers.formatEther(amount)} WETH`);
          } else {
            const gas = await weth.withdraw.populateTransaction(amount)
              .then(pop => provider.estimateGas({ to: WETH_ADDRESS, data: pop.data }))
              .catch(() => 180000n);
            const tx = await weth.withdraw(amount, { gasLimit: gas });
            console.log(`[${wallet.address}] 🌀 Withdraw ${ethers.formatEther(amount)} WETH → ETH | ${tx.hash}`);
            await tx.wait();
          }
        }
      } catch (e) {
        console.log(`[${wallet.address}] ❌ Error: ${e.message || e}`);
      }

      // Delay
      let delaySec = 30;
      if (delayMode === "1") delaySec = fixedDelaySec;
      else if (delayMode === "2") delaySec = randInt(dMinSec, dMaxSec);
      console.log(`[${wallet.address}] ⏳ Delay ${delaySec}s`);
      await sleep(delaySec * 1000);
    }

    console.log(`[${wallet.address}] ✅ Selesai`);
  });

  await Promise.allSettled(tasks);
}

// ====== Menu handler ======
menu.on("select", async (_item, idx) => {
  if (idx === 0) {
    const mode = await ask("Pilih mode swap: [1] Random, [2] ETH→WETH only, [3] WETH→ETH only");
    if (!["1", "2", "3"].includes(mode)) return;

    const amountMode = await ask("Pilih mode jumlah: [1] Fixed, [2] Random Range");
    if (!["1", "2"].includes(amountMode)) return;

    let fixedAmountWei = null, minEth = null, maxEth = null;
    if (amountMode === "1") {
      const a = await ask("Masukkan jumlah ETH/WETH tetap (contoh: 0.01)");
      fixedAmountWei = parseEthAmount(a);
    } else {
      const amin = await ask("Masukkan jumlah minimum (contoh: 0.001)");
      const amax = await ask("Masukkan jumlah maksimum (contoh: 0.005)");
      minEth = Number(amin);
      maxEth = Number(amax);
      if (!isFinite(minEth) || !isFinite(maxEth) || minEth <= 0 || maxEth <= 0)
        return console.log("Input range tidak valid.");
      if (minEth > maxEth) [minEth, maxEth] = [maxEth, minEth];
    }

    const loops = await ask("Berapa kali transaksi per wallet?");
    const loopCount = Math.max(1, Number(loops) | 0);

    const delayMode = await ask("Pilih mode delay: [1] Fixed, [2] Random");
    if (!["1", "2"].includes(delayMode)) return;

    let fixedDelaySec = 30, dMinSec = 20, dMaxSec = 60;
    if (delayMode === "1") {
      const d = await ask("Masukkan delay fix (detik)");
      fixedDelaySec = Math.max(1, Number(d) | 0);
    } else {
      const d1 = await ask("Masukkan delay min (detik)");
      const d2 = await ask("Masukkan delay max (detik)");
      dMinSec = Math.max(1, Number(d1) | 0);
      dMaxSec = Math.max(dMinSec, Number(d2) | 0);
    }

    await runWrapUnwrap({
      mode, loopCount, amountMode, fixedAmountWei, minEth, maxEth, delayMode, fixedDelaySec, dMinSec, dMaxSec
    });

    console.log("✅ Semua wallet selesai.");
  } else if (idx === 1) {
    // Cek saldo cepat
    for (let i = 0; i < PRIVATE_KEYS.length; i++) {
      const w = buildWallet(i);
      const provider = w.provider;
      const weth = new ethers.Contract(WETH_ADDRESS, WETH_ABI, w);
      try {
        const [be, bw] = await Promise.all([
          provider.getBalance(w.address),
          weth.balanceOf(w.address)
        ]);
        console.log(`[${w.address}] ETH=${ethers.formatEther(be)} | WETH=${ethers.formatEther(bw)}`);
      } catch (e) {
        console.log(`[${w.address}] ❌ Gagal cek saldo: ${e.message || e}`);
      }
    }
  } else {
    process.exit(0);
  }
});
