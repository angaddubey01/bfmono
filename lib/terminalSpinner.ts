// backend only, idk how to represent that yet? #BOOTCAMPTASK l1
const moonFrames = ["🌑", "🌒", "🌓", "🌔", "🌕", "🌖", "🌗", "🌘", "🌑"];

function spinner(isATTY: boolean, frames = moonFrames) {
  let i = 0;
  const frameDuration = 80;
  let lastFormattedDuration = "0.0";
  const interval = setInterval(async () => {
    const frame = frames[i++ % frames.length];
    const duration = (i * frameDuration) / 1000;
    lastFormattedDuration = duration.toFixed(1);
    if (isATTY) {
      try {
        await Deno.stdout.write(
          new TextEncoder().encode(`\r${frame} Elapsed: ${lastFormattedDuration}s `),
        );
      } catch (_) {
        // ignore write errors on non-tty
      }
    }
  }, frameDuration);

  return {
    interval,
    getLastDuration() {
      return lastFormattedDuration;
    },
  };
}

export default function startSpinner(label?: string) {
  const isATTY = Deno.stdout.isTerminal();
  const { interval, getLastDuration } = spinner(isATTY);
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    clearInterval(interval);
    if (isATTY) {
      try {
        // Clear the current line and move cursor to start
        const clearLine = "\r\x1b[2K";
        const suffix = label ? `✅ ${label} in ${getLastDuration()}s` : "";
        const msg = suffix ? `${clearLine}${suffix}\n` : `${clearLine}`;
        Deno.stdout.writeSync(new TextEncoder().encode(msg));
      } catch (_) {
        // ignore cleanup errors
      }
    }
  };
}
