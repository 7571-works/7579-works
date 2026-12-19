"use client";
import { useState } from "react";

const word=n=>BigInt(n).toString(16).padStart(64,'0');
function decode(input, records = []){
 const raw=input.trim().toLowerCase();
 if(!/^0xe9ae5c53(?:[0-9a-f]{2})+$/.test(raw)||raw.length>262146)throw Error('Expected execute(bytes32,bytes) calldata.');
 const args=raw.slice(10);
 function take(s,p,n){if(!Number.isSafeInteger(p)||p<0||n<0||p+n>s.length)throw Error('Truncated or invalid encoding.');return s.slice(p,p+n)}
 function num(s,p){const n=BigInt('0x'+take(s,p,64));if(n>131072n)throw Error('Length or offset exceeds input limit.');return Number(n)}
 const mode=take(args,0,64),kind=mode.slice(0,2),behavior=mode.slice(2,4);
 if(!['00','01'].includes(kind)||!['00','01'].includes(behavior)||!/^0+$/.test(mode.slice(4)))throw Error('Supported modes are standard single and batch calls with default or try execution.');
 if(num(args,64)!==64)throw Error('Invalid outer offset.');
 const payload=take(args,192,num(args,128)*2),calls=[];
 function add(target,value,data){let detail=data.length?'Selector  0x'+data.slice(0,8):'Empty calldata';
 if(data.length===136&&['095ea7b3','a9059cbb'].includes(data.slice(0,8))&&/^0{24}/.test(data.slice(8))){
 const approval=data.startsWith('095ea7b3'),amount=BigInt('0x'+data.slice(72));
 detail=(approval?'Approve spender':'Transfer to')+'  0x'+data.slice(32,72)+'\nAmount  '+(approval&&amount===2n**256n-1n?'Unlimited (uint256 max)':amount.toString());}
 records.push({target,value,data,detail});
 calls.push('#'+(calls.length+1)+'  0x'+target+'\nNative value (wei)  '+BigInt('0x'+value)+'\n'+detail)}
 if(kind==='00'){add(take(payload,0,40),take(payload,40,64),payload.slice(104))}
 else{if(num(payload,0)!==32)throw Error('Invalid array offset.');const count=num(payload,64);if(count>256)throw Error('Maximum 256 calls per batch.');
 let next=count*64;for(let i=0;i<count;i++){const offset=num(payload,128+i*64)*2;if(offset!==next)throw Error('Invalid batch tuple offset.');const p=128+offset,addr=take(payload,p,64);if(!addr.startsWith('0'.repeat(24))||num(payload,p+128)!==96)throw Error('Invalid call tuple.');const len=num(payload,p+192);add(addr.slice(24),take(payload,p+64,64),take(payload,p+256,len*2));next+=256+Math.ceil(len/32)*64;}if(payload.length!==128+next)throw Error('Invalid batch length.');}
 return (kind==='00'?'Single':'Batch')+' · '+calls.length+' call(s) · '+(behavior==='00'?'Revert on failure':'Try execution')+'\n\n'+calls.join('\n\n');}

function exampleBatch(amount = 1000){const approval='095ea7b3'+word(34)+word(amount),first=word(17)+word(0)+word(96)+word(68)+approval.padEnd(192,'0'),second=word(51)+word(100)+word(96)+word(0),batch=word(32)+word(2)+word(64)+word(64+first.length/2)+first+second;return '0xe9ae5c53'+'01'.padEnd(64,'0')+word(64)+word(batch.length/2)+batch;}

function compareExecutions(original, proposed) {
  function read(value, label) {
    const records = [];
    try {
      const summary = decode(value, records).split("\n")[0];
      return { summary, records };
    } catch (error) {
      throw Error(label + ": " + error.message);
    }
  }
  const before = read(original, "Original");
  const after = read(proposed, "Proposed");
  const changes = [];
  if (before.summary !== after.summary) changes.push(before.summary + " → " + after.summary);
  for (let i = 0; i < Math.max(before.records.length, after.records.length); i++) {
    const a = before.records[i], b = after.records[i];
    const fields = [];
    if (!a || !b) {
      const call = a || b;
      fields.push((b ? "Added" : "Removed") + " target 0x" + call.target, BigInt("0x" + call.value) + " wei", call.detail);
    } else {
      if (a.target !== b.target) fields.push("Target  0x" + a.target + " → 0x" + b.target);
      if (a.value !== b.value) fields.push("Native value (wei)  " + BigInt("0x" + a.value) + " → " + BigInt("0x" + b.value));
      if (a.data !== b.data) {
        fields.push("Original  " + a.detail, "Proposed  " + b.detail);
        if (a.detail === b.detail) fields.push("Original bytes  0x" + a.data, "Proposed bytes  0x" + b.data);
      }
    }
    if (fields.length) changes.push("Call " + (i + 1) + "\n" + fields.join("\n"));
  }
  return changes.join("\n\n") || "Execution mode and decoded calls match.";
}

const blankCall = {target:"", value:"0", data:"0x"};

function encodeBatch(entries) {
  // Dynamic tuple offsets start just after the array length.
  let offset = entries.length * 32;
  const offsets = [];
  const tuples = entries.map((entry, index) => {
    const target = entry.target.trim();
    const amount = entry.value.trim();
    const data = entry.data.trim();
    const label = "Call " + (index + 1) + " ";
    if (!/^0x[0-9a-fA-F]{40}$/.test(target) || /^0x0+$/.test(target))
      throw Error(label + "needs a nonzero 20-byte target.");
    if (!/^\d{1,78}$/.test(amount) || BigInt(amount) >= 2n ** 256n)
      throw Error(label + "needs a whole wei amount within uint256.");
    if (!/^0x(?:[0-9a-fA-F]{2})*$/.test(data))
      throw Error(label + "needs complete hex bytes starting with 0x.");
    const bytes = data.slice(2);
    const padded = bytes.padEnd(Math.ceil(bytes.length / 64) * 64, "0");
    const tuple = word(target) + word(amount) + word(96) + word(bytes.length / 2) + padded;
    offsets.push(word(offset));
    offset += tuple.length / 2;
    if (offset + 164 > 131072) throw Error("Batch exceeds the 128 KiB inspector limit.");
    return tuple;
  });
  const payload = word(32) + word(entries.length) + offsets.join("") + tuples.join("");
  const mode = "01".padEnd(64, "0");
  return "0xe9ae5c53" + mode + word(64) + word(payload.length / 2) + payload;
}

function editableCalls(input) {
  const calls = [];
  decode(input, calls);
  if (!calls.length) throw Error("This execution contains no calls.");
  if (input.trim().slice(12,14) !== "00") throw Error("Only revert-on-failure calls can be imported.");
  return calls.map(call => ({
    target:"0x" + call.target,
    value:BigInt("0x" + call.value).toString(),
    data:"0x" + call.data
  }));
}

function reviewBatch(input, limit) {
  const records = [];
  decode(input, records);
  const seen = new Map();
  const flags = [];
  let total = 0n;
  for (const [index, call] of records.entries()) {
    const number = index + 1;
    const key = call.target + call.value + call.data;
    if (seen.has(key)) flags.push("Call " + number + " repeats call " + seen.get(key) + " exactly.");
    else seen.set(key, number);
    total += BigInt("0x" + call.value);
    if (/^095ea7b30{24}[a-f0-9]{40}f{64}$/.test(call.data)) {
      flags.push("Call " + number + " requests an unlimited approval for 0x" + call.data.slice(32, 72) + ".");
    }
  }
  if (limit !== "" && total > BigInt(limit)) {
    flags.push("Total native value exceeds your limit by " + (total - BigInt(limit)) + " wei.");
  }
  return { total, flags };
}

function reviewExample() {
  const entries = editableCalls(exampleBatch(2n ** 256n - 1n));
  return encodeBatch([...entries, entries[1]]);
}

function approvalTimeline(input) {
  const calls = [];
  decode(input, calls);
  const groups = new Map();
  calls.forEach(({ target, data }, index) => {
    if (!/^095ea7b30{24}[a-f0-9]{104}$/.test(data)) return;
    const spender = data.slice(32, 72);
    const key = target + spender;
    if (!groups.has(key)) groups.set(key, { target, spender, steps: [] });
    const amount = BigInt("0x" + data.slice(72));
    let label = amount.toString() + " raw units";
    if (amount === 0n) label = "Revoke (0)";
    if (amount === 2n ** 256n - 1n) label = "Unlimited";
    groups.get(key).steps.push({ number: index + 1, label });
  });
  return Array.from(groups.values());
}

function timelineExample() {
  const [grant, payment] = editableCalls(exampleBatch(2n ** 256n - 1n));
  const [revoke] = editableCalls(exampleBatch(0));
  return encodeBatch([grant, payment, revoke]);
}

function transferSummary(input) {
  const calls = [];
  decode(input, calls);
  const recipients = new Map();
  let other = 0;
  function add(address, asset, amount, number) {
    if (!recipients.has(address)) recipients.set(address, new Map());
    const totals = recipients.get(address);
    if (!totals.has(asset)) totals.set(asset, { amount: 0n, calls: [] });
    const total = totals.get(asset);
    total.amount += amount;
    total.calls.push(number);
  }
  calls.forEach(({ target, value, data }, index) => {
    const wei = BigInt("0x" + value);
    if (wei > 0n) add(target, "native", wei, index + 1);
    if (/^a9059cbb0{24}[a-f0-9]{104}$/.test(data)) {
      add(data.slice(32, 72), target, BigInt("0x" + data.slice(72)), index + 1);
    } else if (data) {
      other++;
    }
  });
  return { recipients, other };
}

function transferExample() {
  const address = number => "0x" + word(number).slice(-40);
  function transfer(token, amount) {
    return {target: address(token), value: "0", data: "0xa9059cbb" + word(34) + word(amount)};
  }
  return encodeBatch([
    transfer(17, 750),
    {target: address(51), value: "100", data: "0x"},
    transfer(17, 250),
    transfer(68, 30)
  ]);
}

function splitBudget(rows, totalWeight, budget) {
  if (!/^\d{1,78}$/.test(budget) || BigInt(budget) < 1n || BigInt(budget) >= 2n ** 256n)
    throw Error("Enter a positive whole budget within uint256.");
  const total = BigInt(budget);
  let remaining = total;
  for (const row of rows) {
    const numerator = total * row.amount;
    row.amount = numerator / totalWeight;
    row.remainder = numerator % totalWeight;
    remaining -= row.amount;
  }
  // Stable sorting breaks ties in input order without changing the call order.
  const ranked = [...rows].sort((a,b) => a.remainder === b.remainder ? 0 : a.remainder > b.remainder ? -1 : 1);
  for (const row of ranked.slice(0, Number(remaining))) {
    row.amount += 1n;
    row.roundedUp = true;
  }
  if (rows.some(row => row.amount === 0n))
    throw Error("A recipient would receive zero. Increase the budget or adjust the weights.");
  return total;
}

function buildPayouts(list, token, budget = null) {
  const address = /^0x[0-9a-fA-F]{40}$/;
  if (token !== null && (!address.test(token) || BigInt(token) === 0n))
    throw Error("Enter a nonzero ERC-20 contract address.");
  const seen = new Map();
  const rows = [];
  let total = 0n;
  for (const [index, line] of list.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const fields = line.split(",").map(field => field.trim());
    const [recipient, amount] = fields;
    const row = "Row " + (index + 1);
    if (fields.length !== 2 || !address.test(recipient) || BigInt(recipient) === 0n)
      throw Error(row + " needs a nonzero address and one amount.");
    if (!/^\d{1,78}$/.test(amount) || BigInt(amount) === 0n || BigInt(amount) >= 2n ** 256n)
      throw Error(row + " needs a positive whole amount within uint256.");
    const id = recipient.toLowerCase();
    if (seen.has(id)) throw Error(row + " repeats the recipient on row " + seen.get(id) + ".");
    seen.set(id, index + 1);
    if (seen.size > 256) throw Error("Use at most 256 recipients.");
    total += BigInt(amount);
    rows.push({ recipient, amount: BigInt(amount) });
  }
  if (!rows.length) throw Error("Add at least one recipient.");
  if (budget !== null) total = splitBudget(rows, total, budget);
  const entries = rows.map(({recipient, amount}) => token === null
    ? { target:recipient, value:amount.toString(), data:"0x" }
    : { target:token, value:"0", data:"0xa9059cbb" + word(recipient) + word(amount) });
  return { encoded:encodeBatch(entries), count:entries.length, total:total.toString(), rows };
}

function PayoutBuilder({onInspect}) {
  const [weighted, setWeighted] = useState(false);
  const [budget, setBudget] = useState("");
  const [list, setList] = useState("");
  const [asset, setAsset] = useState("native");
  const [token, setToken] = useState("");
  const [result, setResult] = useState(null);
  const [message, setMessage] = useState("");
  function clearPreview() {
    setResult(null);
    setMessage("");
  }
  function preview() {
    try {
      setResult(buildPayouts(list, asset === "native" ? null : token.trim(), weighted ? budget : null));
      setMessage("");
    } catch (error) {
      setResult(null);
      setMessage(error.message);
    }
  }
  const field = {display:"block", width:"100%", boxSizing:"border-box", margin:"8px 0", font:"inherit", background:"var(--bg)", color:"var(--text)", padding:10, border:"1px solid var(--line)"};
  const controls = {display:"flex", flexWrap:"wrap", alignItems:"center", gap:10};
  return <section className="panel" id="payouts" style={{scrollMarginTop:90}}>
    <h2>Payout Builder</h2>
    <p>Paste up to 256 {weighted ? "address,weight" : "address,amount"} rows without a header. Use wei or raw token units. This creates unsigned ERC-7579 calldata only.</p>
    <div style={controls}>
      <label>Allocation <select value={weighted ? "weights" : "fixed"} onChange={event=>{
        clearPreview();
        setWeighted(event.target.value === "weights");
      }}>
        <option value="fixed">Fixed amounts</option>
        <option value="weights">Weighted split</option>
      </select></label>
      <label>Asset <select value={asset} onChange={e=>{clearPreview(); setAsset(e.target.value); setList(""); setBudget("");}}>
        <option value="native">Native · wei</option><option value="token">ERC-20 · raw units</option>
      </select></label>
      <button onClick={()=>{
        clearPreview();
        if (weighted) {
          setBudget("1000");
          setList(["11","22","33"].map(id => "0x" + id.repeat(20) + ",1").join("\n"));
        } else setList("0x" + "11".repeat(20) + ",750\n0x" + "22".repeat(20) + ",250");
        if (asset === "token") setToken("0x" + "33".repeat(20));
      }}>Load example rows</button>
    </div>
    {asset === "token" && <label>Token contract<input style={field} value={token} spellCheck={false} onChange={e=>{clearPreview(); setToken(e.target.value);}}/></label>}
    {weighted && <>
      <label>Total budget ({asset === "native" ? "wei" : "raw units"})<input style={field} inputMode="numeric" value={budget} onChange={e=>{clearPreview(); setBudget(e.target.value);}}/></label>
      <p>Use positive whole weights. Leftover units go to the largest fractional shares, with ties resolved in row order.</p>
    </>}
    <label>Recipients<textarea style={field} rows={4} spellCheck={false} maxLength={65536} value={list} placeholder="0x…,750" onChange={e=>{clearPreview(); setList(e.target.value);}}/></label>
    <button className="primary" onClick={preview}>Preview payouts</button>
    {result && <>
      <p style={{overflowWrap:"anywhere"}}>{result.count} recipients · {result.total} {asset === "native" ? "wei" : "raw units"}</p>
      {weighted && result.rows.map(row => <div key={row.recipient} style={{padding:"8px 0",overflowWrap:"anywhere",borderTop:"1px solid var(--line)"}}>
        {row.recipient} · <strong style={{color:"var(--accent)"}}>{row.amount.toString()}</strong>{row.roundedUp && " (includes 1 rounding unit)"}
      </div>)}
      <textarea aria-label="Unsigned payout calldata" style={field} readOnly rows={2} onFocus={e=>e.target.select()} value={result.encoded}/>
      <div style={controls}>
        <button onClick={()=>{
          onInspect(result.encoded);
          document.getElementById("transfers")?.scrollIntoView();
        }}>Inspect transfers</button>
        <button onClick={async()=>{
          try { await navigator.clipboard.writeText(result.encoded); setMessage("Copied calldata."); }
          catch { setMessage("Select the calldata above to copy manually."); }
        }}>Copy calldata</button>
      </div>
    </>}
    <p role="status">{message}</p>
  </section>;
}

function TransferSummary({ input, onExample }) {
  let summary;
  let error;
  if (input.trim()) {
    try { summary = transferSummary(input); }
    catch (reason) { error = reason.message; }
  }
  return <section className="panel" id="transfers" style={{scrollMarginTop:90}}>
    <div className="panel-head" style={{flexWrap:"wrap"}}>
      <h2>Transfer Summary</h2>
      <button onClick={() => onExample(transferExample())}>Try four calls</button>
    </div>
    <p>Requested native value and direct ERC-20 transfer calls grouped by recipient. Token amounts use raw units. Actual outcomes depend on contract execution.</p>
    <div aria-live="polite">
      {error && <p>{error}</p>}
      {!input.trim() && <p>Paste calldata above or load the example.</p>}
      {summary && <>
        <p>Recipients · {summary.recipients.size} &nbsp; Other calls with unparsed data · {summary.other}</p>
        {Array.from(summary.recipients, ([address, totals]) =>
          <article key={address} style={{borderTop:"1px solid var(--line)",padding:"12px 0",overflowWrap:"anywhere"}}>
            <strong>Recipient 0x{address}</strong>
            {Array.from(totals, ([asset, total]) =>
              <div key={asset} style={{marginTop:10}}>
                <span>{asset === "native" ? "Native value" : "Token 0x" + asset}</span>
                <div style={{display:"flex",gap:12,flexWrap:"wrap"}}>
                  <strong style={{color:"var(--accent)"}}>{total.amount.toString()} {asset === "native" ? "wei" : "raw units"}</strong>
                  <span>{total.calls.length > 1 ? "Calls " : "Call "}{total.calls.join(", ")}</span>
                </div>
              </div>)}
          </article>)}
      </>}
    </div>
  </section>;
}

function ApprovalTimeline({input, onExample}) {
  let groups = [];
  let error;
  if (input.trim()) {
    try { groups = approvalTimeline(input); }
    catch (reason) { error = reason.message; }
  }
  return <section className="panel" id="approvals" style={{scrollMarginTop:90}}>
    <div className="panel-head" style={{flexWrap:"wrap"}}>
      <h2>Approval Timeline</h2>
      <button onClick={() => onExample(timelineExample())}>Try grant and revoke</button>
    </div>
    <p>Direct approve calls grouped by contract and spender, interpreted as ERC-20 amounts. The same selector can represent an NFT approval. Actual allowances depend on execution.</p>
    <div aria-live="polite">
      {error ? <p>{error}</p> : !input.trim() ? <p>Paste calldata above or load the example.</p> :
        !groups.length ? <p>No standard direct approve calls found.</p> :
        groups.map(({target, spender, steps}) =>
          <article key={target + spender} style={{borderTop:"1px solid var(--line)",padding:"12px 0",overflowWrap:"anywhere"}}>
            <strong>Contract 0x{target}</strong>
            <p>Spender 0x{spender}</p>
            {steps.map(({number, label}, index) =>
              <div key={number} style={{display:"flex",gap:12,flexWrap:"wrap",padding:"6px 0"}}>
                <span>Call {number}</span>
                <strong style={{color:label === "Unlimited" ? "#ffbd76" : "var(--accent)"}}>{label}</strong>
                {index === steps.length - 1 && <span>Last request</span>}
              </div>)}
          </article>)}
    </div>
  </section>;
}

function BatchReview({ input, onExample }) {
  const [limit, setLimit] = useState("");
  const valid = limit === "" || /^\d{1,80}$/.test(limit);
  let report;
  let error;
  if (input && valid) {
    try { report = reviewBatch(input, limit); }
    catch (err) { error = err.message; }
  }
  return <section className="panel" id="review" style={{scrollMarginTop:90}}>
    <h2>Batch Review</h2>
    <p>Check the calldata above for repeated calls and unlimited approvals. Set a limit on total native value across all calls. This review checks encoded instructions only.</p>
    <div style={{display:"flex",flexWrap:"wrap",alignItems:"end",gap:12}}>
      <label>Batch limit (wei)
        <input inputMode="numeric" maxLength={80} value={limit} placeholder="Optional"
          style={{display:"block",width:"100%",marginTop:6}} onChange={event=>setLimit(event.target.value)}/>
      </label>
      <button onClick={() => {
        setLimit("150");
        onExample(reviewExample());
      }}>Load flagged example</button>
    </div>
    <div aria-live="polite" style={{overflowWrap:"anywhere"}}>
      {!valid && <p>Enter a whole number of wei, or clear the limit.</p>}
      {error && <p>{error}</p>}
      {report && <>
        <p><strong style={{color:"var(--accent)"}}>{report.total.toString()} wei total · {report.flags.length} flags</strong></p>
        {report.flags.map(flag => <div key={flag} style={{padding:"10px 0",borderTop:"1px solid var(--line)"}}>{flag}</div>)}
      </>}
    </div>
  </section>;
}

function Composer({ original, onCompare }) {
  const [entries, setEntries] = useState([blankCall]);
  const [output, setOutput] = useState(null);
  const [message, setMessage] = useState("");
  function reset(next) {
    setEntries(next);
    setOutput(null);
    setMessage("");
  }
  function move(index, step) {
    const next = entries.slice();
    const [entry] = next.splice(index, 1);
    next.splice(index + step, 0, entry);
    reset(next);
  }
  function build() {
    try {
      const encoded = encodeBatch(entries);
      setOutput({encoded, preview:decode(encoded)});
      setMessage("");
    } catch (error) { setMessage(error.message); }
  }
  const controls = {display:"flex", flexWrap:"wrap", gap:8, alignItems:"center"};
  return <section className="panel" id="composer" style={{scrollMarginTop:90}}>
    <h2>Batch Composer</h2>
    <p>Build ERC-7579 calldata locally. The batch uses revert-on-failure mode. Preview shows encoded requests only. This tool never signs or sends.</p>
    <div style={controls}>
      <button onClick={() => reset(editableCalls(exampleBatch()))}>Load example</button>
      <button disabled={!original.trim()} onClick={() => {
        try { reset(editableCalls(original)); }
        catch (error) { setMessage(error.message); }
      }}>Import from decoder</button>
    </div>
    {entries.map((entry,index) => <div key={index} style={{borderTop:"1px solid var(--line)",marginTop:16,paddingTop:12}}>
      <div style={controls}>
        <strong>Call {index+1}</strong>
        <button disabled={!index} onClick={()=>move(index,-1)}>Up</button>
        <button disabled={index===entries.length-1} onClick={()=>move(index,1)}>Down</button>
        <button disabled={entries.length===1} onClick={()=>reset(entries.filter((_,i)=>i!==index))}>Remove</button>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,220px),1fr))",gap:12,margin:"12px 0"}}>
        {Object.entries({target:"Target address",value:"Native value (wei)",data:"Call data (hex)"}).map(([key,label]) =>
          <label key={key} style={{minWidth:0}}>{label}
            <input style={{display:"block",width:"100%",boxSizing:"border-box"}} value={entry[key]} spellCheck={false} autoCapitalize="none"
              onChange={event=>reset(entries.map((item,i)=>i===index?{...item,[key]:event.target.value}:item))}/>
          </label>)}
      </div>
    </div>)}
    <div style={controls}>
      <button disabled={entries.length>=256} onClick={()=>reset([...entries,blankCall])}>Add call</button>
      <button className="primary" onClick={build}>Build and inspect</button>
    </div>
    {output && <>
      <pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",font:"inherit"}}>{output.preview}</pre>
      <textarea readOnly aria-label="Encoded batch" rows={3} style={{width:"100%",boxSizing:"border-box"}} value={output.encoded} onFocus={e=>e.target.select()}/>
      <div style={controls}>
        <button onClick={async ()=>{
          try { await navigator.clipboard.writeText(output.encoded); setMessage("Batch copied."); }
          catch { setMessage("Select the encoded batch above to copy manually."); }
        }}>Copy batch</button>
        <button disabled={!original.trim()} onClick={()=>onCompare(output.encoded)}>Compare with decoder input</button>
      </div>
    </>}
    <p role="status">{message}</p>
  </section>;
}

export default function ExecutionLens() {
  const [input, setInput] = useState("");
  const [result, setResult] = useState("");
  const [proposed, setProposed] = useState("");
  const [comparison, setComparison] = useState("");
  function compare(a, b) {
    try { setComparison(compareExecutions(a, b)); }
    catch (error) { setComparison(error.message); }
  }
  function loadExample(value) {
    setInput(value);
    setComparison("");
    inspect(value);
  }
  function inspect(value) {
    try { setResult(decode(value)); }
    catch (error) { setResult(error.message); }
  }
  const [summary, ...calls] = result.split("\n\n");
  return <div className="terminal">
    <header className="page-title"><h1>Execution Lens</h1><p>Inspect the calls inside an ERC-7579 execution before signing. <a href="#composer" style={{color:"var(--accent)"}}>Build a batch ↓</a> · <a href="#review" style={{color:"var(--accent)"}}>Review calls ↓</a> · <a href="#approvals" style={{color:"var(--accent)"}}>Approval timeline ↓</a> · <a href="#transfers" style={{color:"var(--accent)"}}>Transfer summary ↓</a> · <a href="#payouts" style={{color:"var(--accent)"}}>Build payouts ↓</a></p></header>
    <div className="panel">
      <div className="panel-head"><h2><label htmlFor="execution-data">Execute calldata</label></h2></div>
      <textarea id="execution-data" rows={4} maxLength={262146} spellCheck={false} autoCapitalize="none" placeholder="0xe9ae5c53…" value={input}
        style={{width:"100%",boxSizing:"border-box",resize:"vertical",background:"var(--bg)",color:"var(--text)",border:"1px solid var(--line)",padding:12,font:"inherit"}}
        onChange={event => { setComparison(""); setInput(event.target.value); setResult(""); }} />
      <div style={{display:"flex",flexWrap:"wrap",gap:8,marginTop:12}}>
        <button className="primary" onClick={() => inspect(input)}>Decode calls</button>
        <button onClick={() => { const value = exampleBatch(); setComparison(""); setInput(value); inspect(value); }}>Try example batch</button>
      </div>
    </div>
    <BatchReview input={input} onExample={loadExample}/>
    <PayoutBuilder onInspect={loadExample}/>
    <TransferSummary input={input} onExample={loadExample}/>
    <ApprovalTimeline input={input} onExample={loadExample}/>
    <section className="panel" aria-live="polite"><h2>Decoded calls</h2>
      <p>{summary || "Paste calldata or load the example batch to inspect its calls."}</p>
      {calls.map((call, index) => <pre key={index} style={{margin:0,padding:"12px 0",borderTop:"1px solid var(--line)",font:"inherit",whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{call}</pre>)}
    </section>
    <Composer original={input} onCompare={value => {
      setProposed(value);
      compare(input,value);
      document.getElementById("batch-diff")?.scrollIntoView();
    }} />
    <section className="panel" id="batch-diff" style={{scrollMarginTop:90}}>
      <h2>Batch Diff</h2>
      <p>Use the calldata above as the original. Paste a proposed execution below to compare calls by position.</p>
      <label htmlFor="proposed-execution">Proposed calldata</label>
      <textarea id="proposed-execution" rows={4} value={proposed} maxLength={262146} spellCheck={false} autoCapitalize="none"
        style={{display:"block",width:"100%",boxSizing:"border-box",background:"var(--bg)",color:"var(--text)",border:"1px solid var(--line)",padding:12,font:"inherit"}}
        onChange={e => {setProposed(e.target.value); setComparison("");}} />
      <div style={{display:"flex",flexWrap:"wrap",gap:8,marginTop:12}}>
        <button className="primary" onClick={() => compare(input, proposed)}>Compare executions</button>
        <button onClick={() => {
          const a = exampleBatch(), b = exampleBatch(2n**256n-1n);
          setInput(a); inspect(a); setProposed(b); compare(a,b);
        }}>Try approval change</button>
      </div>
      <div aria-live="polite">{comparison && <pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",font:"inherit"}}>{comparison}</pre>}</div>
    </section>
  </div>;
}
