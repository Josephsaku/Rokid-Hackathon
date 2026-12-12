import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  applyMoves,
  DEMO_SCRAMBLE,
  solvedStickers,
} from "../examples/cube-planner/lib/cube.js";
import { createCubeTools } from "../examples/cube-planner/lib/cube-tools.js";
import { watchVoiceCommands } from "../examples/cube-planner/lib/voice-commands.js";
import { createCubeRecognizer } from "../examples/server/cube-vision.js";
import { createToolRelay } from "../examples/server/tools.js";
import { localTools } from "../src/local-tools.js";

test("the vision request includes the JPEG and returns four stickers in image order", async () => {
  const model = "MiniMax-M3";
  const image = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xd9]).toString(
    "base64",
  );
  let result = { colors: ["green", "red", null, "orange"] };
  const recognize = createCubeRecognizer({
    url: "https://vision.example.test/v1/chat/completions",
    apiKey: "test-key",
    model,
    fetcher: async (url, options) => {
      assert.equal(options.headers.Authorization, "Bearer test-key");
      const request = JSON.parse(options.body);
      assert.equal(request.model, model);
      assert.equal(
        request.messages[0].content[1].image_url.url,
        "data:image/jpeg;base64," + image,
      );
      return Response.json({
        choices: [{ message: { content: JSON.stringify(result) } }],
      });
    },
  });
  assert.deepEqual(await recognize(image), { stickers: ["F", "R", "", "L"] });
  result = { colors: ["blue", "red"] };
  await assert.rejects(recognize(image), { code: "INVALID_CUBE_MODEL_RESULT" });
  await assert.rejects(recognize("ZmFrZQ=="), { code: "INVALID_CUBE_IMAGE" });
});

test("a voice photo starts capture immediately and six confirmed faces reach the solver", async () => {
  const ink = await readFile(
    new URL(
      "../examples/cube-planner/pages/planner/index.ink",
      import.meta.url,
    ),
    "utf8",
  );
  const faces = applyMoves(solvedStickers(), DEMO_SCRAMBLE);
  const logic = ink
    .match(/<script setup>([\s\S]*?)<\/script>/)[1]
    .replace(
      "../../lib/cube.js",
      new URL("../examples/cube-planner/lib/cube.js", import.meta.url).href,
    )
    .replace(
      "../../lib/cube-tools.js",
      new URL("../examples/cube-planner/lib/cube-tools.js", import.meta.url)
        .href,
    )
    .replace(
      "../../lib/voice-commands.js",
      new URL("../examples/cube-planner/lib/voice-commands.js", import.meta.url)
        .href,
    )
    .replace(
      /import .* from '\.\.\/\.\.\/lib\/cloud\.js';/,
      `
      const cloudEnabled = true;
      const createCubeVoice = () => { throw new Error('no voice network in test'); };
      const faces = ${JSON.stringify(faces)};
      let offset = 0;
      const recognizeCloudPhoto = async () => faces.slice(offset, offset += 4);
    `,
    )
    .replace(
      /import .* from '\.\.\/\.\.\/lib\/scan\.js';/,
      `
      const captureFace = async (_, __, options) => {
        if (options.systemPreview) throw new Error('Voice should request a direct photo');
        return { canvas: {}, areas: [] };
      };
      const drawFacePhoto = () => {};
    `,
    )
    .replace("import wx from 'wx';", "const wx = {};");
  const { default: definition } = await import(
    "data:text/javascript," + encodeURIComponent(logic)
  );
  const page = {
    ...definition,
    data: structuredClone(definition.data),
    setData(data) {
      Object.assign(this.data, data);
    },
    scheduleFacePhoto() {},
    startCubeVoice() {},
  };
  page.onShow();
  page.tapVoice();
  page.confirmGrip();
  const session = new AbortController();
  const toolList = createCubeTools(page);
  const run = (name) =>
    toolList.find((tool) => tool.name === name).execute({}, session);
  for (let face = 1; face <= 6; face += 1) {
    assert.deepEqual(
      [run("getCubeState").status, page.data.faceNumber],
      ["waiting", face],
    );
    assert.equal(run("takeCubePhoto").status, "capturing");
    assert.equal(run("takeCubePhoto").status, "capturing");
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(run("getCubeState").status, "review");
    assert.equal(page.data.scanSource, "LLM 识色");
    run("confirmCubeFace");
  }
  assert.equal(run("getCubeState").status, "steps");
  assert.equal(run("nextCubeStep").stepNumber, 2);
  assert.equal(run("previousCubeStep").stepNumber, 1);
});

test("Shengwang sees standard tool descriptors without photo bytes", () => {
  const registry = localTools(createCubeTools({}));
  const relay = createToolRelay({
    definitions: registry.definitions,
    url: "https://voice.example.test/voice/sessions/id/tools/invoke",
  });
  assert.equal(relay.cloudTools.length, 5);
  const photo = relay.cloudTools.find(
    (tool) => tool.function.name === "takeCubePhoto",
  );
  assert.deepEqual(photo.server.body.arguments, {});
  assert.equal(photo.execution.mode, "sync");
  assert.equal(photo.server.timeout_ms, 10_000);
});

test("voice commands without a public callback ignore assistant and duplicate messages", async () => {
  const seen = [];
  const user = { id: "u1", role: "user", text: "请拍照。" };
  const reply = { id: "a1", role: "assistant", text: "拍照" };
  const snapshots = [
    [reply, user],
    [reply, user],
    [reply, user, { id: "u2", role: "user", text: "不要拍照" }],
    [reply, user, { id: "u3", role: "user", text: "确认这一面" }],
  ];
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      stop();
      reject(new Error("Did not receive the voice commands."));
    }, 500);
    const stop = watchVoiceCommands(
      {
        async getTranscripts() {
          return snapshots.shift() ?? [];
        },
      },
      (command) => {
        seen.push(command);
        if (command === "confirm") {
          stop();
          clearTimeout(timeout);
          resolve();
        }
      },
      () => {},
      1,
    );
  });
  assert.deepEqual(seen, ["photo", "confirm"]);
});
