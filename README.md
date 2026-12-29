# 青铜大立人像 · 数字点云展陈

基于 Three.js 与真实 GLB 的交互式数字考古展陈，最终版 3.0。

## 展陈功能

- 180000 基础点构成完整人像，十秒循环聚合与消散。
- 高冠、双手、衣纹三个探索部位，局部高清点云融合原 GLB 的真实几何和材质。
- 整体与局部 360° 旋转、垂直视角、滚轮缩放、平滑镜头和返回全貌。
- 正面停稳后显示可点击热点，侧面、背面和局部探索时隐藏。
- 按需构建局部点云，最多缓存两份，退出时释放资源。

![双手局部探索](preview/hands.jpg)

## 发布 GitHub Pages

本项目无需构建，网站完整位于 `docs/`。在仓库 **Settings → Pages → Build and deployment** 中选择：

1. Source: **Deploy from a branch**。
2. Branch: **main**，目录 **/docs**，点击 Save。
3. 等 GitHub 显示部署完成，使用 Pages 给出的公开网址访问。

全部资源使用相对路径，可在 GitHub 项目子路径下运行。访客无需安装软件或启动本地服务，发布后也不依赖作者电脑保持开机。首次访问会加载约 13 MB 的 GLB，建议使用支持 WebGL2 的现代浏览器。

## 本地开发

安装 Node.js 后运行 `node server.cjs`，按终端显示的网址访问。无需安装 npm 依赖。也可用任意静态 HTTP 服务发布 `docs/`；不要直接以 file:// 打开网页。

## 代码与资源

应用入口：`docs/showcase.js`；控制器：`docs/interaction-control.js`；局部高清采样与材质融合：`docs/detail-quality.js`；展陈参数：`docs/showcase-config.js`。

应用代码采用 MIT 许可证。Three.js 和原 GLB 的授权边界分别见 `licenses/THREE-LICENSE.txt` 与 `ASSETS.md`。模型的真实三角形、纹理和双手原始形状未修改；近距离清晰度受原 GLB 精度限制。

## 模型传输与校验

原 GLB 按字节分段保存在 `docs/assets/models/bronze-*.bin`，网页并行下载后校验长度与 SHA-256，重组原始 GLB 再交给 GLTFLoader。原模型 SHA-256：`3deb6c1116c09a7cac4fdb2e5802d0f019330ceb4738319fad5d37f56e0ef19a`。分段仅改变传输方式，不改变几何、材质或纹理。
