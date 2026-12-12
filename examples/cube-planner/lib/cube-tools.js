export function createCubeTools(page) {
  const tool = (name, description, action) => ({
    name,
    description,
    parameters: {
      type: "object",
      properties: {},
      required: [],
      additionalProperties: false,
    },
    execute(_, { signal }) {
      signal.throwIfAborted();
      return action();
    },
  });
  return [
    tool(
      "takeCubePhoto",
      "在用户明确说拍照或重拍时，拍摄眼镜当前提示的魔方面。",
      () => page.takeVoicePhoto(),
    ),
    tool("getCubeState", "读取当前待拍面、照片状态、颜色或求解步骤。", () =>
      page.cubeState(),
    ),
    tool(
      "confirmCubeFace",
      "用户明确说确认这一面或下一面时，确认当前面的颜色并继续。",
      () => page.confirmVoiceFace(),
    ),
    tool("nextCubeStep", "用户说下一步时，切换到下一条还原指令。", () =>
      page.voiceStep(1),
    ),
    tool("previousCubeStep", "用户说上一步时，回看上一条还原指令。", () =>
      page.voiceStep(-1),
    ),
  ];
}
