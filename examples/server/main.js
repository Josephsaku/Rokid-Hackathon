import { createServer } from "node:http";
import { createAgoraAgentFactory } from "./agora.js";
import { createCubeRecognizer } from "./cube-vision.js";
import { guideModels } from "./guide-models.js";
import { bearerAuthorizer, createVoiceHandler } from "./http.js";
import { createDiagnosticLogger } from "./logging.js";
import { createSessionService } from "./sessions.js";

const env = process.env;
const log = createDiagnosticLogger();
const appId = env.AGORA_APP_ID;
const certificate = env.AGORA_APP_CERTIFICATE;
if (!env.AGORA_WHIP_BASE_URL)
  throw new Error("Configure the China WHIP endpoint in AGORA_WHIP_BASE_URL.");
const models = guideModels(env);
const service = createSessionService({
  appId,
  certificate,
  baseURL: env.AGORA_WHIP_BASE_URL,
  toolsPublicURL: env.VOICE_TOOLS_PUBLIC_URL,
  createAgent: createAgoraAgentFactory({
    appId,
    certificate,
    area: env.AGORA_AREA || "CN",
    enableInterruption: true,
    log,
  }),
  log,
});
const recognizeCube = createCubeRecognizer({
  url: env.CUBE_VISION_URL || models.llm.url,
  apiKey: env.CUBE_VISION_API_KEY || models.llm.api_key,
  model: env.CUBE_VISION_MODEL || models.llm.params.model,
});
const server = createServer(
  createVoiceHandler({
    service,
    recognizeCube,
    authorize: bearerAuthorizer(env.BACKEND_API_TOKEN),
    allowedOrigins: (env.ALLOWED_ORIGINS || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
    log,
  }),
);
server.requestTimeout = 20000;
server.headersTimeout = 10000;
const sweeper = setInterval(() => void service.sweep(), 10000);
sweeper.unref();
server.listen(Number(env.PORT || 8787), env.HOST || "127.0.0.1", () => {
  log("server.listening", {
    port: server.address().port,
    voiceTools: Boolean(env.VOICE_TOOLS_PUBLIC_URL),
  });
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, async () => {
    clearInterval(sweeper);
    server.close();
    const deadline = setTimeout(() => process.exit(1), 20000);
    try {
      await service.close();
      clearTimeout(deadline);
    } catch {
      console.error("Cloud session cleanup could not be confirmed.");
    }
  });
}
