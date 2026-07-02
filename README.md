# 3D 交互式有序抖动与 MediaPipe 手势缩放效果

这是一个基于 WebGL (使用 **Three.js**) 和 **MediaPipe Vision (Hand Landmarker)** 的交互式三维图像有序抖动（Ordered Dithering）可视化项目。

它可以将一张灰度图像转换成 $400 \times 400 = 160,000$ 个独立三维实例化粒子方块（Instanced Mesh）。粒子方块的 Z 轴偏移高度代表像素亮暗度，并支持利用摄像头通过右手的捏合/张开手势对画面进行实时缩放控制。

## ✨ 项目特性

1. **GPU 实例化渲染（3D Instanced Mesh）**：
   - 粒子网格包含 16 万个独立方块，依靠 Three.js GPU 实例化技术，在浏览器中可稳定维持 60 FPS 流畅旋转和缩放。
2. **多抖动阈值矩阵（Threshold Maps）**：
   - 内置 Bayer 4x4、Bayer 8x8、Halftone、Void and Cluster 四种经典有序抖动算法，可在控制面板中实时一键切换。
3. **MediaPipe 手势缩放控制（Pinch-to-Zoom）**：
   - 采用 Google `@mediapipe/tasks-vision` 的神经网络模型进行高精度手部 21 关节点追踪。
   - **只响应右手**（并发检测 2 只手并智能过滤左手），通过计算右手食指尖与大拇指尖的 3D 空间直线距离，映射并控制相机缩放。
   - 搭载指数移动平均低通平滑滤波器（EMA Filter）防止数据抖动，且在手势控制时自动暂停常规 Anime.js 时间线动画。
4. **两类自定义图片导入方式**：
   - **本地选择**：在右上角 Tweakpane 面板中点击“选择本地图片”。
   - **无感拖拽**：直接拖拽任意图片（JPG, PNG, WEBP）至浏览器窗口，背景会自动显示精美的毛玻璃虚化模糊遮罩和拖放指引。
5. **智能缩放适配（Cover Crop）**：
   - 所有上传/拖入的图片均在 JS 中通过 Canvas 进行 Object-fit: cover 覆盖裁剪并缩放至 $400 \times 400$ 纹理，既保留图片核心细节，又完美防止粒子网格发生拉伸变形。

## 🛠️ 技术栈

- 3D 引擎：[Three.js](https://threejs.org/) (通过 `esm.sh` 引入)
- 动画库：[Anime.js](https://animejs.com/) (时间线过渡与相机旋转)
- 手势识别：[Google MediaPipe Tasks-Vision](https://developers.google.com/mediapipe/solutions/vision/hand_landmarker) (Hand Landmarker 模型)
- UI 控制面板：[Tweakpane](https://cocopon.github.io/tweakpane/) & Essentials & Infodump 插件
- 构建工具：[Vite](https://vitejs.dev/)

## 🚀 快速开始

### 1. 克隆并进入目录

```bash
git clone https://github.com/pyw110001/Pixel-Image-Mediapipe.git
cd Pixel-Image-Mediapipe
```

### 2. 安装依赖

```bash
npm install
```

### 3. 本地运行

```bash
npm run dev
```

打开终端输出的本地地址（默认为 `http://localhost:5173/`）即可开始体验！

## 🖐️ 手势操作指南

1. 进入页面后，在右上角 Tweakpane 面板中勾选 **“启用手势缩放”** 并允许浏览器使用摄像头。
2. 页面左下角将显示悬浮摄像头，并带有一个霓虹色 2D 手部骨骼调试图层（可在面板中一键关闭骨骼显示）。
3. 在摄像头视野前抬起右手：
   - **合拢食指和拇指**（捏合）：主画面的 3D 方块图案会逐渐拉远缩小（Zoom Out）。
   - **张开食指和拇指**：主画面的 3D 方块图案会逐渐拉近放大（Zoom In）。
   - 不断合拢与张开，画面会平滑、丝滑地随之拉远拉近。
