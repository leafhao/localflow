# LocalFlow 品牌图标

## 设计

“三节点递进”：三个圆角节点由连续路径连接，从左下向右上推进，表达项目阶段、任务关系与记忆接续。紫蓝底色延续现有识别色，象牙白路径提升对比，薄荷绿末端表示当前活跃节点。图形不含文字，适合 Dock、安装盘和 App 内小尺寸使用。

`localflow-icon.png` 是选定的原始 PNG 母版，1254×1254，保留透明通道。使用内置 image_gen 生成；未使用 CLI/API 回退。生成母版后只用系统 sips 做平台所需尺寸采样，再由 iconutil 打成 ICNS，不以尺寸转换重新设计图案。

## 文件与重建

- 母版：`assets/brand/localflow-icon.png`
- App 内图标：`assets/LocalFlow.iconset/icon_128x128@2x.png`
- macOS 图标集：`assets/LocalFlow.iconset/`，16–1024px
- App 与 DMG 使用：`assets/icon.icns`

运行 `npm run icons` 可从母版重建图标集与 ICNS；App/DMG 打包命令也会先自动执行这一步。不要再生成字母 L 占位图。调整设计时修改/替换母版并保留设计说明，App 内、Dock、安装盘使用同一身份。

## 选定母版的生成提示词

```text
Use case: logo-brand. Asset type: final production macOS app icon for LocalFlow, a professional offline project manager with agent memory inheritance. Create ONE highly polished square app icon, front-facing orthographic, no mockup, no presentation board, no text or letters. A beautifully proportioned macOS rounded-square squircle tile in deep indigo to soft violet, restrained luminous depth, clean satin finish, subtle edge highlights. In the center, a bold distinctive ivory continuous folded path connects THREE substantial rounded nodes/cards, flowing from a lower-left starting node through a middle node toward a top-right active node, symbolizing structured project progress and connected retained context. The terminal node has a restrained mint/aqua accent. Make the connected motif one coherent elegant symbol, not a generic graph, not a letter L, not a literal brain, not a checklist. Few large geometric forms with generous negative space, thick clear joins, no tiny details, high contrast, instantly recognizable at Dock and 32px sizes. Centered balanced composition. Icon tile occupies approximately 84 percent of canvas width and height with generous symmetric transparent padding around its rounded silhouette. Transparent canvas outside the tile, no opaque white background, no cast shadow outside the tile, no glow outside the silhouette. No lettering, no labels, no watermarks, no extra tiles or variants. Deliver a single 1024x1024 PNG-style production icon with true alpha transparency.
```

提示词中 1024 为期望尺寸；实际工具母版为 1254，交付的 ICNS 最大表示经系统采样为 1024。候选边缘清理版本未选入仓库。
