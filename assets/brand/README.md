# LocalFlow 品牌图标

## 设计

“三节点递进”：三个圆角节点由连续路径连接，从左下向右上推进，表达项目阶段、任务关系与记忆接续。当前采用中等明度、适度饱和的蓝紫底色、象牙白路径和清晰青绿末端，恢复颜色与层次，减少泛白覆盖，并避开最初版本的大面积深靛蓝。图形不含文字，适合 Dock、安装盘和 App 内小尺寸使用。

`localflow-icon.png` 是当前 0.5.4 的 PNG 母版，1254×1254，保留透明通道。使用内置 image_gen 生成；未使用 CLI/API 回退。生成母版后只用系统 sips 做平台所需尺寸采样，再由 iconutil 打成 ICNS，不以尺寸转换重新设计图案。

## 文件与重建

- 母版：`assets/brand/localflow-icon.png`
- App 内图标：`assets/LocalFlow.iconset/icon_128x128@2x.png`
- macOS 图标集：`assets/LocalFlow.iconset/`，16–1024px
- App 与 DMG 使用：`assets/icon.icns`

运行 `npm run icons` 可从母版重建图标集与 ICNS；App/DMG 打包命令也会先自动执行这一步。不要再生成字母 L 占位图。调整设计时修改/替换母版并保留设计说明，App 内、Dock、安装盘使用同一身份。

## 初版设计提示词（0.5.1）

```text
Use case: logo-brand. Asset type: final production macOS app icon for LocalFlow, a professional offline project manager with agent memory inheritance. Create ONE highly polished square app icon, front-facing orthographic, no mockup, no presentation board, no text or letters. A beautifully proportioned macOS rounded-square squircle tile in deep indigo to soft violet, restrained luminous depth, clean satin finish, subtle edge highlights. In the center, a bold distinctive ivory continuous folded path connects THREE substantial rounded nodes/cards, flowing from a lower-left starting node through a middle node toward a top-right active node, symbolizing structured project progress and connected retained context. The terminal node has a restrained mint/aqua accent. Make the connected motif one coherent elegant symbol, not a generic graph, not a letter L, not a literal brain, not a checklist. Few large geometric forms with generous negative space, thick clear joins, no tiny details, high contrast, instantly recognizable at Dock and 32px sizes. Centered balanced composition. Icon tile occupies approximately 84 percent of canvas width and height with generous symmetric transparent padding around its rounded silhouette. Transparent canvas outside the tile, no opaque white background, no cast shadow outside the tile, no glow outside the silhouette. No lettering, no labels, no watermarks, no extra tiles or variants. Deliver a single 1024x1024 PNG-style production icon with true alpha transparency.
```

提示词中 1024 为期望尺寸；实际工具母版为 1254，交付的 ICNS 最大表示经系统采样为 1024。0.5.2 在同一设计上调整构图留白，没有修改 UI 图标容器尺寸。


## 构图调整提示词（0.5.2）

```text
Use case: precise-object-edit. Target is the existing LocalFlow app icon. Perform ONLY a framing/scale correction. The current icon tile occupies only 83% of image width and 80% of height, making it too small in the Dock. Zoom the EXISTING complete icon up so its rounded-square tile occupies 96% of BOTH canvas width and height, leaving only a thin even 2% transparent margin on each side. Keep the entire tile visible, never clip its rounded corners. Keep the three rising connected nodes, ivory path, mint terminal node, indigo/violet colors, materials, and relative internal layout exactly the same. Preserve the design rather than redesign it. The icon should visually fill its square canvas, comfortably bold and substantial. No large transparent border, no cast shadow outside the tile, no stray speckles or halo. Absolutely no text, no extra elements, no mockup. True transparent pixels outside the silhouette. Output one square PNG app icon.
```

工具编辑的实际结果按 alpha ≥200 的可见主体边界测量：宽度从 83.1% 提高到 93.7%，高度从 80.0% 提高到 91.1%，约增加 14% 的可见高度。提示词中的 96% 是目标值，交付说明以上述实际测量为准；低 alpha 边缘不会被当作主体来夸大占比。母版保留完整圆角轮廓，并由同一转换流程派生所有平台尺寸。


相同 128×128 尺寸对比：

| 0.5.1 | 0.5.2 |
|---|---|
| ![调整前](../../docs/images/icon-before-0.5.1.png) | ![调整后](../../docs/images/icon-after-0.5.2.png) |


## 浅色配色调整提示词（0.5.3）

```text
Use case: precise-object-edit. Edit ONLY the palette, lighting and material finish of this existing LocalFlow app icon. Preserve the exact squircle silhouette, the three rising connected rounded nodes and continuous path, their positions and proportions, and the current tightly framed LARGE icon footprint. Do NOT shrink the icon or add transparent margins. User finds the current dark saturated indigo/violet uncomfortable. Replace the deep navy/electric-purple tile with a fresh LIGHT soft periwinkle/lavender-blue satin tile, mostly colors around #A8BAF2 and #BCB5EA with gentle pale-blue transitions. No dark navy areas, no blackish purple troughs, no neon purple rim. Substantially lift all large background areas; keep shadows soft and shallow, medium lavender at darkest. Reduce dramatic glossy reflections and metallic shine to a calm satin finish with softly rounded dimensional edges. Preserve the ivory-white three-node path with enough definition against the lighter tile through subtle cool edge shading; the symbol must remain clear at small icon sizes. Shift the terminal node to a softer fresh mint #8CDFCA, avoiding fluorescent cyan. Overall mood: light, clean, comfortable, friendly professional productivity software. Keep the image centered and the complete tile visible at the SAME large canvas occupancy as input (roughly 94 percent width / 91 percent height). True alpha transparency outside the silhouette, no extra outer shadow or glow. No text, no letters, no mockups, no new elements, no redesign. Return one square final production icon PNG.
```

使用内置 image_gen 在上一版母版上调整配色和光照，未使用其他工具进行创意修图。保持原三节点、连续路径、圆角轮廓及紧凑构图，平台尺寸由既有转换流程生成。

同尺寸配色对比：

| 0.5.2 深色 | 0.5.3 柔和浅色 |
|---|---|
| ![深色](../../docs/images/icon-dark-0.5.2.png) | ![浅色](../../docs/images/icon-light-0.5.3.png) |


## 当前中等明度配色提示词（0.5.4）

```text
Use case: precise-object-edit. This is the existing LocalFlow app icon. Change ONLY the tile color/finish and the mint node color. Preserve the exact three-node connected symbol, proportions, positions, rounded-square silhouette, and the large tight canvas occupancy. The current very pale pastel icon looks washed-out like faded laundry. Restore clear COLOR BODY and moderate saturation, with MEDIUM brightness halfway between dark navy and this pale pastel. Main tile should be a confident mid-tone cornflower/iris blue, colors approximately #6680D8 and #7B6ACF; richer medium blue shadows around #4D60B5, with small localized highlights around #A0AFE6. Most of the tile must stay MID-TONE BLUE, not pale lavender or white. No milky white veil, no desaturated powdery tint, no broad white glare, no washed-out upper half. At the same time no dark navy, blackish indigo or electric neon purple. Keep a smooth premium satin/glass finish with clearly defined restrained depth and saturated color, but no excessive neon rim. Keep the white/ivory symbol crisp with good contrast. Terminal node should be a distinct moderately saturated jade/mint #53BFAE with a subtle lighter highlight, not fluorescent cyan and not bleached pastel. This is a balanced colorful professional productivity icon, clean and substantial. Maintain the entire footprint of the reference, approximately 94 percent width and 91 percent height; do not add padding or crop corners. True alpha transparency outside the tile with clean edges and no stray dots. No text, no letters, no mockup, no new elements. Output ONE square production icon PNG.
```

使用内置 image_gen 沿用上一版图案调整颜色，母版仍保留透明通道。派生尺寸与平台格式继续由既有机械转换流程生成。


同尺寸配色范围：

| 0.5.2 偏深 | 0.5.4 中等明度 | 0.5.3 偏浅 |
|---|---|---|
| ![偏深](../../docs/images/icon-dark-0.5.2.png) | ![中等明度](../../docs/images/icon-balanced-0.5.4.png) | ![偏浅](../../docs/images/icon-light-0.5.3.png) |
