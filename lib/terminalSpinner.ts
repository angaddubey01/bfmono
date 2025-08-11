// backend only, idk how to represent that yet? #BOOTCAMPTASK l1
const moonFrames = ["🌑", "🌒", "🌓", "🌔", "🌕", "🌖", "🌗", "🌘", "🌑"];
function spinner(isATTY: boolean, frames = moonFrames) {
  let i = 0;
  const frameDuration = 80;
  return setInterval(async () => {
    const frame = frames[i++ % frames.length];
    const duration = (i * frameDuration) / 1000;
    const formattedDuration = duration.toFixed(1);
    if (isATTY) {
      try {
        await Deno.stdout.write(
          new TextEncoder().encode(
            `\r${frame} Elapsed: ${formattedDuration}s - `,
          ),
        );
      } catch (_) {
        // ignore
      }
    }
  }, frameDuration);
}

export default function startSpinner() {
  const isATTY = Deno.stdout.isTerminal();
  if (isATTY) {
    try {
      Deno.stdout.write(new TextEncoder().encode("\u001b[?25l"));
    } catch (_) {
      // ignore
    }
  }
  const spinnerInterval = spinner(isATTY);
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    clearInterval(spinnerInterval);
    if (isATTY) {
      try {
        Deno.stdout.write(
          new TextEncoder().encode("\r\x1b[K\u001b[?25h"),
        );
      } catch (_) {
        // ignore
      }
    }
  };
}
