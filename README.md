# Rokid Hackathon · Cube Planner

在 Rokid Glasses 2 上扫描或手动录入二阶魔方，复核六面颜色后离线求解。眼镜逐步显示转动方向。

应用源代码在 `examples/cube-planner/`。安装 Node.js 22 或以上版本后构建。

```sh
npm ci
npm test
npm run pack
```

把 `cube-planner.aix` 导入 Rokid AIUI Studio。默认打包可以手动录入、本地拍照取色和离线求解。

## 声网语音与 LLM 识色

1. 将 `.env.example` 复制为 `.env`。填写已开通对话式 AI 引擎的声网项目、WHIP 入口、MiniMax 模型和语音凭据。设置至少 24 个非空白字符的 `BACKEND_API_TOKEN`。
2. 设置后端监听地址后运行 `npm start`。若眼镜在同一局域网并由本机提供服务，可设置 `HOST=0.0.0.0`。按部署环境限制可访问的接口。
3. 将 `examples/cube-planner/configuration.js` 复制为同目录的 `configuration.local.js`。设置眼镜可访问的 `backendURL` 和 `authorization: 'Bearer <BACKEND_API_TOKEN>'`。仅在使用局域网 HTTP 调试时设置 `allowPrivateHttp: true`。
4. 再运行 `npm run pack`，将这份私有 AIX 导入 Studio。选择「语音拍照」，对准当前提示的面后说「拍照」，看到结果后说「确认这一面」。确认六面后应用校验魔方状态并求解。还原时可说「下一步」或「上一步」。

默认从当前声网会话的语音转写读取明确口令，眼镜与后端同网即可测试。要让对话模型直接调用工具，将服务器的 `VOICE_TOOLS_PUBLIC_URL` 设为声网可访问的 HTTPS 地址，并在眼镜配置中设 `toolCallbacks: true` 后重新打包。回调地址接收 `POST /voice/sessions/:id/tools/invoke`，使用后端为每次会话生成的独立凭据。

声网对话智能体随语音会话创建，在会话关闭时释放。拍照工具只确认已开始采集。JPEG 通过经过鉴权的 `/cube/scan` 单独送给视觉模型，LLM 只返回四格颜色。若视觉模型请求失败，页面会标明已切回本地取色。待填格可手动修正。

`CUBE_VISION_URL`、`CUBE_VISION_API_KEY` 和 `CUBE_VISION_MODEL` 可指定单独的 OpenAI Chat Completions 兼容视觉模型。默认使用已配置的 MiniMax 模型。

把 `.env`、`configuration.local.js` 和包含鉴权信息的 AIX 留在本地。声网、MiniMax 等供应商密钥只写入服务器环境。

### 语音和识色接口

| 接口 | 调用时机 |
| --- | --- |
| `POST /voice/sessions` | 与麦克风授权、音频输出同时开始。返回会话 ID、WHIP 地址和临时凭据。 |
| `POST /voice/sessions/:id/start` | 会话创建后启动声网智能体，可与眼镜建立 WHIP 媒体连接同时进行。 |
| 声网 WHIP `POST /pub/:channel` | 等会话凭据和麦克风可用后发起信令，再建立 ICE 媒体通道。媒体和智能体都就绪后才接受语音口令。 |
| `POST /voice/sessions/:id/transcripts` | 语音就绪后读取已转写的口令。启用公网工具回调时改走 `tools/next`、`tools/result` 和 `tools/invoke`。 |
| `POST /voice/sessions/:id/renew`、`/token`、`/rtm-token` | 活动会话按需续租或刷新临时凭据。 |
| `POST /cube/scan` | 拍下一面才上传照片，可以与语音接口并行。同一面只处理一次拍照，复核后再进入下一面。 |
| `POST /voice/sessions/:id/diagnostic`、`/stop` | 前者记录启动阶段及耗时，后者释放会话，两者可并发。失败阶段包括麦克风、WHIP 信令、ICE 和声网智能体。 |

[声网创建对话式智能体](https://docs.shengwang.cn/api-reference/api-ref/conversational-ai/join) · [声网自定义工具](https://docs.shengwang.cn/ai/build/shape-the-conversation/rest-tool)
