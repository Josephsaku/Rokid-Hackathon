import configuration from "../configuration.js";
import { FACES } from "./cube.js";
import {
  createAgoraVoiceSession,
  createHttpVoiceBackend,
} from "./agora-aiui/voice.js";
import { acquire } from "./agora-aiui/errors.js";

export const cloudEnabled = Boolean(
  configuration.backendURL && configuration.authorization,
);
export const useToolCallbacks = configuration.toolCallbacks === true;

export function createCubeVoice(tools) {
  return createAgoraVoiceSession({
    backend: createHttpVoiceBackend({
      baseURL: configuration.backendURL,
      authorization: configuration.authorization,
      allowPrivateHttp: configuration.allowPrivateHttp,
    }),
    parallelStart: true,
    timeout: 25000,
    tools: useToolCallbacks ? tools : [],
  });
}

export async function recognizeCloudPhoto(canvas, signal) {
  const blob = await canvas.convertToBlob({
    type: "image/jpeg",
    quality: 0.86,
  });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (!bytes.length || bytes.length > 384 * 1024)
    throw new Error("照片大小无法上传。");
  signal.throwIfAborted();
  const blocks = [];
  for (let offset = 0; offset < bytes.length; offset += 3072) {
    blocks.push(
      window.btoa(
        String.fromCharCode(...bytes.subarray(offset, offset + 3072)),
      ),
    );
  }
  const request = new AbortController();
  const abort = () => request.abort();
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 18000);
  try {
    const response = await acquire(
      fetch(configuration.backendURL.replace(/\/$/, "") + "/cube/scan", {
        method: "POST",
        redirect: "error",
        headers: {
          Authorization: configuration.authorization,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ image: blocks.join("") }),
        signal: request.signal,
      }),
      request.signal,
    );
    if (!response.ok) throw new Error("云端未返回颜色。");
    const { stickers } = await acquire(response.json(), request.signal);
    if (
      !Array.isArray(stickers) ||
      stickers.length !== 4 ||
      stickers.some((sticker) => sticker !== "" && !FACES.includes(sticker))
    ) {
      throw new Error("云端返回的颜色格式无效。");
    }
    return stickers;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}
