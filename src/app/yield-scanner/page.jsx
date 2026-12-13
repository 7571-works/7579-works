"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useMarkets } from "@/hooks/data";
import { TokenIcon } from "@/components/token-icon";

const fields = {
  apy: "Min implied APY (%)",
  spread: "Min spread (bp)",
  days: "Max days left"
};
const defaults = { apy: "", spread: "", days: "" };

function scan(markets, filters, now) {
  const rows = [];
  for (const market of markets) {
    const { impliedApy, underlyingApy, maturityDateUnixTs } = market;
    const days = Math.ceil((maturityDateUnixTs * 1000 - now) / 86400000);
    if (!(days > 0) || market.marketStatus !== "active") continue;
    if (!Number.isFinite(impliedApy) || !Number.isFinite(underlyingApy)) continue;
    const spread = (impliedApy - underlyingApy) * 10000;
    if (filters.apy !== "" && impliedApy * 100 + 1e-9 < Number(filters.apy)) continue;
    if (filters.spread !== "" && spread + 1e-9 < Number(filters.spread)) continue;
    if (filters.days !== "" && days > Number(filters.days)) continue;
    rows.push({ market, days, spread });
  }
  return rows.sort((a, b) => b.spread - a.spread);
}

const bar = { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" };
const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,175px),1fr))", gap: 16 };

export default function YieldScanner() {
  const feed = useMarkets();
  const [filters, setFilters] = useState(defaults);
  const [share, setShare] = useState("");
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const next = { ...defaults };
    for (const key of Object.keys(fields)) {
      const value = params.get(key);
      if (value && Number.isFinite(Number(value))) next[key] = String(Number(value));
    }
    setFilters(next);
  }, []);

  function apply(next) {
    setFilters(next);
    setShare("");
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(next)) {
      if (value === "") url.searchParams.delete(key);
      else url.searchParams.set(key, value);
    }
    window.history.replaceState(window.history.state, "", url);
  }

  async function copy() {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      if (url === window.location.href) setShare("Copied");
    } catch {
      if (url === window.location.href) setShare(url);
    }
  }

  const rows = scan(feed.data?.markets || [], filters, Date.now());
  const invalid = filters.days !== "" && (!Number.isInteger(Number(filters.days)) || Number(filters.days) < 1);
  return <div className="terminal">
    <header className="page-title">
      <h1>Yield Scanner</h1>
      <p>Compare implied APY with underlying APY. A spread of +100 bp means the implied rate is one percentage point higher.</p>
    </header>
    <section className="panel">
      <div style={grid}>
        {Object.entries(fields).map(([key, label]) => <label key={key}>{label}
          <input type="number" placeholder="Any" style={{display:"block",width:"100%",marginTop:8}}
            min={key === "days" ? 1 : undefined} step={key === "days" ? 1 : "any"}
            value={filters[key]} onChange={event => apply({...filters, [key]:event.target.value})} />
        </label>)}
      </div>
      <div style={{...bar, marginTop:18}}>
        <button onClick={() => apply({...defaults, spread:"100"})}>+100 bp or more</button>
        <button onClick={() => apply({...defaults, days:"90"})}>Within 90 days</button>
        <button onClick={() => apply(defaults)}>Reset</button>
        <button className="primary" disabled={invalid} onClick={copy}>{share === "Copied" ? "Link copied" : "Copy scan link"}</button>
      </div>
      {share && share !== "Copied" && <input aria-label="Scan link" readOnly style={{width:"100%"}} value={share} onFocus={e=>e.target.select()} />}
      <p>Shared links save the filters. Results update with the market feed.</p>
    </section>
    <section className="panel">
      <div style={{...bar,justifyContent:"space-between"}}>
        <h2 aria-live="polite">Active markets {feed.data && !invalid ? "· " + rows.length : ""}</h2>
        <button disabled={feed.isFetching} onClick={()=>feed.refetch()}>{feed.isFetching ? "Refreshing…" : "Refresh"}</button>
      </div>
      {feed.isError && <p role="alert">Refresh failed. Any visible rates are from the last successful reading.</p>}
      {invalid ? <p>Enter a positive whole number of days.</p> : feed.isPending ? <p>Loading rates…</p> :
        !rows.length && feed.data ? <p>No matches with both rates available. Try resetting the filters.</p> :
        rows.map(({market, days, spread}) => <Link key={market.vaultAddress} href={"/markets/"+market.vaultAddress}
          style={{...grid,alignItems:"center",padding:"16px 0",borderTop:"1px solid var(--line)"}}>
          <span style={bar}><TokenIcon name={market.tokenName} mint={market.underlyingAsset.mint}/>
            <strong>{market.tokenName}</strong> {market.platformName}</span>
          <span>Implied {(market.impliedApy*100).toFixed(2)}%<br/>Underlying {(market.underlyingApy*100).toFixed(2)}%</span>
          <strong style={{color:spread >= 0 ? "var(--positive)" : "var(--text)"}}>{spread > 0 ? "+" : ""}{spread.toFixed(1)} bp</strong>
          <span>{days}d · {new Date(market.maturityDateUnixTs*1000).toISOString().slice(0,10)} UTC ↗</span>
        </Link>)}
    </section>
  </div>;
}
