import { createHmac, verify } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { serverConnection } from "@/lib/solana";
import { checkRateLimit } from "@/lib/rate-limit";
import { holderMint, checkInMessage } from "@/lib/holder-stake";

function seal(wallet, day, points) {
  return createHmac("sha256", process.env.ORDER_SIGNING_SECRET)
    .update(JSON.stringify(["7579-soft-stake-v1", holderMint, wallet, day, points]))
    .digest("hex");
}

function fail(error, status = 400) {
  return Response.json({ error }, { status });
}

export async function POST(request) {
  try { checkRateLimit(request, 15); }
  catch { return fail("Please retry in a minute.", 429); }
  const body = await request.json().catch(() => null);
  if (body?.action === "restore") {
    const { wallet, previous } = body;
    if (!process.env.ORDER_SIGNING_SECRET) return fail("Verification unavailable.", 503);
    if (typeof wallet !== "string" || !previous || typeof previous.day !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(previous.day) || previous.day > new Date().toISOString().slice(0,10) ||
        !Number.isSafeInteger(previous.points) || previous.points < 1 ||
        previous.seal !== seal(wallet, previous.day, previous.points)) {
      return fail("This backup could not be verified for the connected wallet.");
    }
    const { day, points, seal: signature } = previous;
    return Response.json({ day, points, seal: signature });
  }
  if (!body || typeof body.wallet !== "string" || !/^[a-f0-9]{128}$/.test(body.signature))
    return fail("A signed wallet check-in is required.");
  const { wallet, signature, previous } = body;
  const day = new Date().toISOString().slice(0, 10);
  if (body.day !== day) return fail("Check your UTC date and sign again.");
  let owner;
  try { owner = new PublicKey(wallet); }
  catch { return fail("Invalid wallet."); }
  if (owner.toBase58() !== wallet || !PublicKey.isOnCurve(owner.toBytes())) return fail("Invalid signer.");
  // Ed25519 public key wrapped in the standard SPKI header for Node verification.
  const key = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), owner.toBuffer()]);
  if (!verify(null, Buffer.from(checkInMessage(wallet, day)), { key, format:"der", type:"spki" }, Buffer.from(signature,"hex")))
    return fail("Wallet signature did not match.", 403);
  if (!process.env.ORDER_SIGNING_SECRET) return fail("Check-ins are unavailable.", 503);
  let points = 1;
  if (previous) {
    if (!Number.isSafeInteger(previous.points) || previous.points < 1 || previous.day > day ||
        previous.seal !== seal(wallet, previous.day, previous.points))
      return fail("The saved check-in could not be verified.");
    if (previous.day === day) return Response.json(previous);
    points += previous.points;
  }
  try {
    const accounts = await serverConnection().getParsedTokenAccountsByOwner(owner, {mint:new PublicKey(holderMint)});
    const held = accounts.value.some(({account}) => BigInt(account.data.parsed.info.tokenAmount.amount) > 0n);
    if (!held) return fail("A positive 7579 Works balance is required.", 403);
  } catch { return fail("Could not verify your Solana balance. Retry shortly.", 503); }
  return Response.json({day, points, seal:seal(wallet,day,points)});
}
