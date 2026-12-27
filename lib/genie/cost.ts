/** What one model reply cost, from the token counts the provider reports. Claude Haiku 5.5 list prices per million. */
const PRICE = { input: 0.1, cacheRead: 0.01, cacheWrite: 0.125, output: 0.5 };

export type Usage = { inputTokens?: number; outputTokens?: number; inputTokenDetails?: { cacheReadTokens?: number; cacheWriteTokens?: number } };

export function costUsd(usage: Usage) {
  const read = usage.inputTokenDetails?.cacheReadTokens ?? 0;
  const write = usage.inputTokenDetails?.cacheWriteTokens ?? 0;
  return (((usage.inputTokens ?? 0) - read - write) * PRICE.input + read * PRICE.cacheRead +
    write * PRICE.cacheWrite + (usage.outputTokens ?? 0) * PRICE.output) / 1e6;
}
