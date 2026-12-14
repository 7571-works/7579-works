"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useMarkets, usePortfolio } from "@/hooks/data";
import { TokenIcon } from "@/components/token-icon";

import { holderMint, checkInMessage } from "@/lib/holder-stake";

function holdings(tokens) {
  const balances = new Map();
  for (const token of tokens) {
    const raw = BigInt(token.amount);
    if (raw <= 0n) continue;
    const prior = balances.get(token.mint);
    balances.set(token.mint, { raw: (prior?.raw ?? 0n) + raw, decimals: token.decimals });
  }
  return balances;
}

function formatBalance({ raw, decimals }) {
  const digits = raw.toString().padStart(decimals + 1, "0");
  if (!decimals) return digits;
  const fraction = digits.slice(-decimals).replace(/0+$/, "");
  return digits.slice(0, -decimals) + (fraction ? "." + fraction : "");
}

function matchMarkets(markets, balances, now, days, minimum, includeAll) {
  const rows = [];
  for (const market of markets) {
    const assets = [
      ["Underlying", market.underlyingAsset.mint],
      ["PT", market.ptMint], ["YT", market.ytMint], ["SY", market.syMint]
    ];
    const positions = assets.filter(([, mint]) => balances.has(mint))
      .map(([label, mint]) => label + " " + formatBalance(balances.get(mint)));
    if (!includeAll && !positions.length) continue;
    const remaining = Math.ceil((market.maturityDateUnixTs * 1000 - now) / 86400000);
    const spread = Number.isFinite(market.impliedApy) && Number.isFinite(market.underlyingApy)
      ? (market.impliedApy - market.underlyingApy) * 10000 : null;
    const flags = [];
    if (remaining <= 0) flags.push("Matured");
    else {
      if (remaining <= days) flags.push("Expiry soon");
      if (spread !== null && spread + 1e-9 >= minimum) flags.push("Spread threshold met");
    }
    rows.push({ market, positions, remaining, spread, flags });
  }
  return rows.sort((a,b) => Number(Boolean(b.flags.length)) - Number(Boolean(a.flags.length)) || a.remaining - b.remaining);
}

function csvReport(rows) {
  function cell(value) {
    const text = String(value ?? "");
    const safe = typeof value === "string" && /^\s*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  const header = ["Asset","Platform","Vault","Maturity UTC","Implied APY %","Underlying APY %","Spread bp","Flags"];
  const values = rows.map(({market,spread,flags}) => [
    market.tokenName, market.platformName, market.vaultAddress,
    new Date(market.maturityDateUnixTs * 1000).toISOString(),
    Number.isFinite(market.impliedApy) ? market.impliedApy * 100 : "",
    Number.isFinite(market.underlyingApy) ? market.underlyingApy * 100 : "",
    spread, flags.join(" / ")
  ]);
  return [header, ...values].map(record => record.map(cell).join(",")).join("\r\n");
}

function downloadReport(rows) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csvReport(rows)], {type:"text/csv;charset=utf-8"}));
  link.download = "7579-holder-scan.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

const row = {display:"flex", flexWrap:"wrap", alignItems:"center", gap:12};

function SoftStaking({ owner, holder }) {
  const { signMessage } = useWallet();
  const [receipt, setReceipt] = useState(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [ready, setReady] = useState(false);
  const key = "7579-soft-stake-v1:" + owner;
  useEffect(() => {
    if (!owner) return;
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (saved && Number.isSafeInteger(saved.points) && typeof saved.day === "string") setReceipt(saved);
      setReady(true);
    } catch { setNotice("Enable browser storage to save check-ins."); }
  }, [key, owner]);

  const today = new Date().toISOString().slice(0,10);
  const done = receipt?.day === today;
  function saveProgress(result) {
    const stored = localStorage.getItem(key);
    const current = stored ? JSON.parse(stored) : null;
    if (current && (current.points > result.points ||
        (current.points === result.points && current.day >= result.day))) {
      setReceipt(current);
      return false;
    }
    localStorage.setItem(key, JSON.stringify(result));
    setReceipt(result);
    return true;
  }

  function exportBackup() {
    const backup = JSON.stringify({ version: 1, wallet: owner, receipt });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([backup], {type: "application/json"}));
    link.download = "7579-points-" + owner.slice(0, 6) + "-" + receipt.day + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  async function restore(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setPending(true);
    setNotice("Verifying backup…");
    try {
      if (file.size > 4096) return setNotice("Choose a 7579 points backup.");
      const backup = JSON.parse(await file.text());
      if (backup?.version !== 1 || !backup.receipt) return setNotice("Invalid backup file.");
      if (backup.wallet !== owner) return setNotice("Connect the wallet that created this backup.");
      const { day, points, seal } = backup.receipt;
      const response = await fetch("/api/holder-stake", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({action: "restore", wallet: owner, previous: {day, points, seal}})
      });
      const verified = await response.json();
      if (!response.ok) return setNotice(verified.error || "Verification failed.");
      setNotice(saveProgress(verified) ? "Verified points restored." : "Your saved progress is already equal or higher.");
    } catch {
      setNotice("Restore failed. Check the file, connection and browser storage.");
    } finally {
      setPending(false);
    }
  }

  async function checkIn() {
    setPending(true);
    setNotice("");
    try {
      const bytes = await signMessage(new TextEncoder().encode(checkInMessage(owner, today)));
      const signature = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
      const response = await fetch("/api/holder-stake", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({wallet:owner, day:today, signature, previous:receipt})
      });
      const result = await response.json();
      if (!response.ok) {
        setNotice(result.error || "Could not verify your check-in.");
        return;
      }
      setNotice(saveProgress(result) ? "Balance verified. Check-in saved." : "Progress already saved.");
    } catch { setNotice("Check-in incomplete. Check your connection, wallet and browser storage."); }
    finally { setPending(false); }
  }

  return <section className="panel" id="staking">
    <div style={{...row, justifyContent:"space-between"}}>
      <h2>Soft staking</h2>
      <strong style={{color:"var(--accent)"}}>{receipt?.points ?? 0} loyalty points</strong>
    </div>
    <p>Keep tokens in your wallet. Sign a message once per UTC day to verify a positive balance and earn one non-redeemable point. No lockup, transaction or token payouts.</p>

    {!owner ? <p>Connect your Solana wallet to check in.</p> :
      <div style={row}>
        <button className="primary" disabled={!ready || !holder || !signMessage || pending || done} onClick={checkIn}>
          {pending ? "Please wait…" : done ? "Checked in today" : "Sign daily check-in"}
        </button>
        {!signMessage && <span>Choose a wallet with message signing.</span>}
        {receipt && <span>Last check-in {receipt.day} UTC</span>}
      </div>}
    <div style={{borderTop:"1px solid var(--line)",marginTop:18,paddingTop:16}}>
      <h2>Points backup</h2>
      <p>Save a new file after each check-in. Restore it with the same wallet on another browser before checking in there. The higher total wins. Backups do not combine.</p>
      <div style={row}>
        <button disabled={!receipt || pending} onClick={exportBackup}>Download backup</button>
        <label>Restore backup
          <input style={{display:"block",maxWidth:"100%",marginTop:6}} type="file" accept=".json,application/json" disabled={!owner || pending || !ready} onChange={restore}/>
        </label>
      </div>
    </div>
    <div role="status">{notice}</div>
  </section>;
}

export default function HolderDesk() {
  const { publicKey } = useWallet();
  const feed = useMarkets();
  const wallet = usePortfolio();
  const [days, setDays] = useState("7");
  const [minimum, setMinimum] = useState("100");
  const [onlyFlags, setOnlyFlags] = useState(false);
  const [wide, setWide] = useState(false);
  const owner = publicKey?.toBase58();
  const portfolio = owner && wallet.data?.wallet === owner ? wallet.data : null;
  const ready = portfolio && feed.data;
  const balances = holdings(portfolio?.tokens ?? []);
  const holder = !wallet.isError && balances.has(holderMint);
  const includeAll = holder && wide;
  const rows = ready ? matchMarkets(feed.data.markets, balances, Date.now(), Number(days), Number(minimum), includeAll) : [];
  const flagged = rows.filter(item => item.flags.length);
  const shown = onlyFlags ? flagged : rows;
  return <div className="terminal">
    <header className="page-title"><h1>Holder Desk</h1>
      <p>Find listed markets for your Solana tokens. Track principal (PT), yield (YT), standardized yield (SY) and underlying balances by mint.</p>
    </header>
    <SoftStaking key={owner || 'offline'} owner={owner} holder={holder} />
    <section className="panel">
      <h2>7579 Works · Holder access</h2>
      <p style={{overflowWrap:"anywhere"}}>{holderMint}</p>
      {holder ? <div style={row}>
        <strong style={{color:"var(--positive)"}}>Unlocked · {formatBalance(balances.get(holderMint))} held</strong>
        <label><input type="checkbox" checked={includeAll} onChange={event => setWide(event.target.checked)} /> Scan all markets</label>
        <button className="primary" disabled={!shown.length || feed.isError} onClick={() => downloadReport(shown)}>Export {shown.length} rows (.csv)</button>
      </div> : <p>Hold any positive balance of this Solana token and connect your wallet to unlock market-wide expiry and spread checks plus CSV export.</p>}
    </section>
    <section className="panel">
      <div style={row}>
        <label>Expiry window <select value={days} onChange={event => setDays(event.target.value)}>
          {[1,7,14,30,90].map(n => <option key={n} value={n}>{n}d</option>)}
        </select></label>
        <label>Minimum spread <select value={minimum} onChange={event => setMinimum(event.target.value)}>
          {[0,50,100,250,500].map(n => <option key={n} value={n}>{n} bp</option>)}
        </select></label>
        <label><input type="checkbox" checked={onlyFlags} onChange={event => setOnlyFlags(event.target.checked)} /> Flagged only</label>
        {owner && <button className="primary" disabled={wallet.isFetching || feed.isFetching} onClick={() => {
          wallet.refetch();
          feed.refetch();
        }}>Refresh</button>}
      </div>
      <p>Flags update while this page is open. Spread equals implied APY minus underlying APY. A shared token balance can appear under several maturities.</p>
    </section>
    <section className="panel" aria-live="polite">
      {!owner ? <><h2>Connect your Solana wallet</h2><p>Use Connect in the header to match your holdings. This view reads public balances without a signature.</p><Link href="/yield-scanner">Browse all markets ↗</Link></> :
        wallet.isError || feed.isError ? <p role="alert">Could not refresh holdings or markets. Retry with Refresh.</p> :
        !ready ? <p>Matching token accounts to markets…</p> :
        <>
          <h2>{rows.length} {includeAll ? 'listed markets' : 'matched markets'} · {flagged.length} flagged</h2>
          {portfolio.errors?.length > 0 && <p role="alert">Some wallet data is unavailable. Matches may be incomplete.</p>}
          {!shown.length && <p>{rows.length ? "No markets match these thresholds." : "No matching token balances found in the current market feed."}</p>}
          {shown.map(({market,positions,remaining,spread,flags}) =>
            <article key={market.vaultAddress} style={{borderTop:"1px solid var(--line)",padding:"16px 0"}}>
              <div style={row}>
                <TokenIcon name={market.tokenName} mint={market.underlyingAsset.mint}/>
                <Link href={"/markets/"+market.vaultAddress}>{market.tokenName} · {market.platformName} ↗</Link>
                <strong style={{color:"var(--accent)"}}>{flags.join(" · ")}</strong>
              </div>
              <p style={{overflowWrap:"anywhere"}}>{positions.join(" · ") || "Outside wallet"}</p>
              <div style={row}>
                <span>{new Date(market.maturityDateUnixTs*1000).toISOString().slice(0,10)} UTC {remaining > 0 && "· "+remaining+"d left"}</span>
                <span>{spread === null ? "Spread unavailable" : spread.toFixed(1)+" bp spread"}</span>
              </div>
            </article>)}
        </>}
    </section>
  </div>;
}
