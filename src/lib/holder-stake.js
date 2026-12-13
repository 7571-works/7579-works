export const holderMint = "AaXEAAnSe8XGq6heydeXQ9Y7Suememoxsz6JEMUdefi";

export function checkInMessage(wallet, day) {
  return [
    "7579works.xyz | Soft staking check-in",
    "Wallet " + wallet,
    "Mint " + holderMint,
    "UTC date " + day,
    "Verify my balance for one loyalty point. No transaction or token transfer."
  ].join("\n");
}
