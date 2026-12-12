# Rokid Hackathon · Cube Planner

在 Rokid Glasses 2 上扫描或手动录入二阶魔方，复核六面颜色后离线求解。眼镜逐步显示转动方向。

应用源代码在 `examples/cube-planner/`。使用 Rokid AIX CLI 打包后在 AIUI Studio 中导入。

```sh
node --test tests/cube-planner.test.js
npx @yodaos-pkg/aix-cli@0.13.0 pack examples/cube-planner -o cube-planner.aix -O
```
