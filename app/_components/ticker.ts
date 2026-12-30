// A steady tick that keeps its rhythm in a background tab. Browsers slow the timers of hidden tabs down (as little as once a
// minute); a tiny worker keeps its own clock and nudges the page. Falls back to a plain timer if workers are not allowed.
export function startTicker(everyMs: number, onTick: () => void): () => void {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(function(){postMessage(1)},${Math.round(everyMs)})`], { type: "text/javascript" }));
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = onTick;
    return () => w.terminate();
  } catch {
    const id = setInterval(onTick, everyMs);
    return () => clearInterval(id);
  }
}
