const commands = new Map([
  ["拍照", "photo"],
  ["拍一下", "photo"],
  ["重拍", "photo"],
  ["请拍照", "photo"],
  ["帮我拍照", "photo"],
  ["确认这一面", "confirm"],
  ["确认这面", "confirm"],
  ["下一面", "confirm"],
  ["下一步", "next"],
  ["上一步", "previous"],
]);

function newestCommand(messages, seen) {
  let latest;
  for (const message of messages) {
    if (message.role !== "user" || seen.has(message.id)) continue;
    seen.add(message.id);
    if (seen.size > 128) seen.delete(seen.values().next().value);
    const text = message.text.replace(/[\s，。！、？,.!?]+/g, "");
    latest = commands.get(text);
  }
  return latest;
}

export function watchVoiceCommands(voice, run, onStatus, interval = 1200) {
  const request = new AbortController();
  const seen = new Set();
  let timer;
  let ready;
  const setReady = (connected) => {
    if (ready === connected) return;
    ready = connected;
    onStatus(connected);
  };
  async function poll() {
    timer = undefined;
    try {
      const messages = await voice.getTranscripts({ signal: request.signal });
      if (request.signal.aborted) return;
      setReady(true);
      const command = newestCommand(messages, seen);
      if (command) run(command);
    } catch {
      if (!request.signal.aborted) setReady(false);
    } finally {
      if (!request.signal.aborted) timer = setTimeout(poll, interval);
    }
  }
  void poll();
  return () => {
    request.abort();
    if (timer !== undefined) clearTimeout(timer);
  };
}
