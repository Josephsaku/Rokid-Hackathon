import { ServiceError } from "./errors.js";

const MAX_JPEG_BYTES = 384 * 1024;
export const MAX_CUBE_BODY = Math.ceil(MAX_JPEG_BYTES / 3) * 4 + 128;
const colors = new Map([
  ["white", "U"],
  ["red", "R"],
  ["green", "F"],
  ["yellow", "D"],
  ["orange", "L"],
  ["blue", "B"],
]);
const prompt = `Read the four individual sticker colors of the centered 2×2 Rubik's Cube face seen head-on.
Ignore other sides, the background and the cube bevels. Read as shown in the image, row-major: top left, top right, bottom left, bottom right.
Use only white, red, green, yellow, orange, blue, or null for an obscured, reflective, ambiguous or missing sticker. Never infer a color from the other stickers. If a frontal 2×2 face cannot be located return four nulls.
Return only a JSON object of the shape {"colors":[null,null,null,null]}, replacing each null only when you can see the color.`;

export function createCubeRecognizer({
  url,
  apiKey,
  model,
  fetcher = globalThis.fetch,
}) {
  const endpoint = new URL(url);
  if (
    endpoint.protocol !== "https:" ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    !apiKey ||
    !model
  ) {
    throw new TypeError(
      "Configure the HTTPS Cube vision endpoint, API key and model.",
    );
  }
  return async (image, signal) => {
    if (
      typeof image !== "string" ||
      image.length > MAX_CUBE_BODY ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(image) ||
      image.length % 4 !== 0
    ) {
      throw new ServiceError(400, "INVALID_CUBE_IMAGE");
    }
    const jpeg = Buffer.from(image, "base64");
    if (
      jpeg.length < 5 ||
      jpeg.length > MAX_JPEG_BYTES ||
      jpeg[0] !== 0xff ||
      jpeg[1] !== 0xd8 ||
      jpeg[2] !== 0xff
    ) {
      throw new ServiceError(400, "INVALID_CUBE_IMAGE");
    }
    const deadline = AbortSignal.timeout(12000);
    const requestSignal = signal
      ? AbortSignal.any([signal, deadline])
      : deadline;
    try {
      const response = await fetcher(endpoint, {
        method: "POST",
        redirect: "error",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        signal: requestSignal,
        body: JSON.stringify({
          model,
          ...(model === "MiniMax-M3" ? { thinking: { type: "disabled" } } : {}),
          ...(["MiniMax-M4", "MiniMax-M3.1-Flash"].includes(model)
            ? { reasoning_effort: "low" }
            : {}),
          max_completion_tokens: 768,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                {
                  type: "image_url",
                  image_url: { url: `data:image/jpeg;base64,${image}` },
                },
              ],
            },
          ],
        }),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new ServiceError(502, "CUBE_MODEL_UNAVAILABLE");
      }
      const content = (await response.json()).choices?.[0]?.message?.content;
      if (typeof content !== "string" || content.length > 1024) {
        throw new ServiceError(502, "INVALID_CUBE_MODEL_RESULT");
      }
      const values = JSON.parse(
        content.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ""),
      ).colors;
      if (
        !Array.isArray(values) ||
        values.length !== 4 ||
        values.some((value) => value !== null && !colors.has(value))
      ) {
        throw new ServiceError(502, "INVALID_CUBE_MODEL_RESULT");
      }
      return { stickers: values.map((value) => colors.get(value) ?? "") };
    } catch (error) {
      if (error instanceof ServiceError) throw error;
      if (deadline.aborted) throw new ServiceError(504, "CUBE_MODEL_TIMEOUT");
      throw new ServiceError(502, "CUBE_MODEL_UNAVAILABLE");
    }
  };
}
