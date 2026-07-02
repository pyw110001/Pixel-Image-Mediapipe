import * as THREE from "https://esm.sh/three";
import { createTimeline, animate } from "https://esm.sh/animejs";
import { Pane } from "https://esm.sh/tweakpane";
import * as InfodumpPlugin from "https://esm.sh/tweakpane-plugin-infodump";
import * as EssentialsPlugin from "https://esm.sh/@tweakpane/plugin-essentials";
import { FilesetResolver, HandLandmarker } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.8/vision_bundle.mjs";

// ==========================================
// MEDIAPIPE GESTURE VARIABLES
// ==========================================
const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4], // 拇指
  [0, 5], [5, 6], [6, 7], [7, 8], // 食指
  [5, 9], [9, 10], [10, 11], [11, 12], // 中指
  [9, 13], [13, 14], [14, 15], [15, 16], // 无名指
  [13, 17], [17, 18], [18, 19], [19, 20], // 小指
  [0, 17] // 掌底
];

let handLandmarker = null;
let webcamActive = false;
let smoothedZoom = null;
let showGestureDebug = true;
let hasLoadedMediaPipe = false;
let animationFrameId = null;

const video = document.getElementById('webcam');
const webcamCanvas = document.getElementById('webcam-canvas');
const cameraContainer = document.getElementById('camera-container');

// ==========================================
// SCENE SETUP
// ==========================================
const scene = new THREE.Scene();
scene.background = new THREE.Color("#FF715B"); // 珊瑚红背景

// CAMERA
const camera = new THREE.OrthographicCamera();
camera.position.set(0, 0, 1000);
camera.lookAt(0, 0, 0);
camera.near = 1;
camera.far = 2000;

const cameraAnchor = new THREE.Group();
cameraAnchor.name = "cameraAnchor";
cameraAnchor.add(camera);
scene.add(cameraAnchor);

// RENDERER
const canvas = document.querySelector("canvas.webgl");
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true
});

// ==========================================
// GRID & SHADER DEFINITIONS
// ==========================================
class Grid {
  constructor(gridProperties) {
    this.drawn = false;
    this.shown = false;

    this.gridProperties = gridProperties;
    this.cellProperties = this.calculateCellProperties(gridProperties);

    // 有序抖动阈值矩阵（Dithering Threshold Maps）
    // 算法参考: http://caca.zoy.org/study/part2.html
    this.thresholdMaps = [
      {
        id: "bayer4x4",
        name: "Bayer 4x4",
        data: [
          0, 8, 2, 10,
          12, 4, 14, 6,
          3, 11, 1, 9,
          15, 7, 13, 5
        ]
      },
      {
        id: "bayer8x8",
        name: "Bayer 8x8",
        data: [
          0, 32, 8, 40, 2, 34, 10, 42,
          48, 16, 56, 24, 50, 18, 58, 26,
          12, 44, 4, 36, 14, 46, 6, 38,
          60, 28, 52, 20, 62, 30, 54, 22,
          3, 35, 11, 43, 1, 33, 9, 41,
          51, 19, 59, 27, 49, 17, 57, 25,
          15, 47, 7, 39, 13, 45, 5, 37,
          63, 31, 55, 23, 61, 29, 53, 21
        ]
      },
      {
        id: "halftone",
        name: "Halftone",
        data: [
          24, 10, 12, 26, 35, 47, 49, 37,
          8, 0, 2, 14, 45, 59, 61, 51,
          22, 6, 4, 16, 43, 57, 63, 53,
          30, 20, 18, 28, 33, 41, 55, 39,
          34, 46, 48, 36, 25, 11, 13, 27,
          44, 58, 60, 50, 9, 1, 3, 15,
          42, 56, 62, 52, 23, 7, 5, 17,
          32, 40, 54, 38, 31, 21, 19, 29
        ]
      },
      {
        id: "voidAndCluster",
        name: "Void and Cluster",
        data: [
          131, 187, 8, 78, 50, 18, 134, 89, 155, 102, 29, 95, 184, 73,
          22, 86, 113, 171, 142, 105, 34, 166, 9, 60, 151, 128, 40, 110,
          168, 137, 45, 28, 64, 188, 82, 54, 124, 189, 80, 13, 156, 56,
          7, 61, 186, 121, 154, 6, 108, 177, 24, 100, 38, 176, 93, 123,
          83, 148, 96, 17, 88, 133, 44, 145, 69, 161, 139, 72, 30, 181,
          115, 27, 163, 47, 178, 65, 164, 14, 120, 48, 5, 127, 153, 52,
          190, 58, 126, 81, 116, 21, 106, 77, 173, 92, 191, 63, 99, 12,
          76, 144, 4, 185, 37, 149, 192, 39, 135, 23, 117, 31, 170, 132,
          35, 172, 103, 66, 129, 79, 3, 97, 57, 159, 70, 141, 53, 94,
          114, 20, 49, 158, 19, 146, 169, 122, 183, 11, 104, 180, 2, 165,
          152, 87, 182, 118, 91, 42, 67, 25, 84, 147, 43, 85, 125, 68,
          16, 136, 71, 10, 193, 112, 160, 138, 51, 111, 162, 26, 194, 46,
          174, 107, 41, 143, 33, 74, 1, 101, 195, 15, 75, 140, 109, 90,
          32, 62, 157, 98, 167, 119, 179, 59, 36, 130, 175, 55, 0, 150
        ]
      }
    ];

    this.activeThresholdMapId = this.gridProperties.activeThresholdMapId || this.thresholdMaps[0].id;
  }

  calculateCellProperties(gridProperties) {
    const rows = gridProperties.rows || 1;
    const columns = gridProperties.columns || 1;
    const cellSize = gridProperties.cellSize || 1;
    const cellThickness = gridProperties.cellThickness || cellSize;
    const spacing = gridProperties.spacing || 1;

    const objectCount = rows * columns;
    const properties = new Array(objectCount);

    const positions = (i, r, c) => {
      const row = Math.floor(i / c);
      const column = i % c;
      const x = (column - (c - 1) / 2) * spacing;
      const y = (-row + (r - 1) / 2) * spacing;
      const z = 0;

      return { x, y, z, row, column };
    };

    for (let i = 0; i < objectCount; i++) {
      properties[i] = {};
      properties[i].id = i;

      const { x, y, z, row, column } = positions(i, rows, columns);
      properties[i].x = x;
      properties[i].y = y;
      properties[i].z = z;
      properties[i].row = row;
      properties[i].column = column;

      properties[i].cellSize = cellSize;
      properties[i].cellThickness = cellThickness;
    }

    return properties;
  }

  calculateAttributes() {
    const calculateThreshold = (row, column, matrixConfig) => {
      const { data } = matrixConfig;
      const size = Math.sqrt(data.length);
      const scale = data.length;
      const matrixRow = row % size;
      const matrixColumn = column % size;
      const index = matrixColumn + matrixRow * size;
      return data[index] / scale;
    };

    const count = this.cellProperties.length;
    const rowArray = new Float32Array(count);
    const columnArray = new Float32Array(count);

    const thresholdArrays = {};
    this.thresholdMaps.forEach(config => {
      thresholdArrays[config.id] = new Float32Array(count);
    });

    for (let i = 0; i < count; i++) {
      const { row, column } = this.cellProperties[i];
      rowArray[i] = row;
      columnArray[i] = column;

      this.thresholdMaps.forEach(config => {
        thresholdArrays[config.id][i] = calculateThreshold(row, column, config);
      });
    }

    const attributes = {};
    attributes.aRow = new THREE.InstancedBufferAttribute(rowArray, 1);
    attributes.aColumn = new THREE.InstancedBufferAttribute(columnArray, 1);
    this.thresholdMaps.forEach(config => {
      attributes[config.id] = new THREE.InstancedBufferAttribute(thresholdArrays[config.id], 1);
    });

    return attributes;
  }

  init() {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const attributes = this.calculateAttributes();

    geometry.setAttribute("aRow", attributes.aRow);
    geometry.setAttribute("aColumn", attributes.aColumn);
    geometry.setAttribute("aThreshold", attributes[this.activeThresholdMapId]);

    // Simplex Noise 2D GLSL
    const simplexNoise = `
      vec3 mod289(vec3 x) {
        return x - floor(x * (1.0 / 289.0)) * 289.0;
      }
    
      vec2 mod289(vec2 x) {
        return x - floor(x * (1.0 / 289.0)) * 289.0;
      }
    
      vec3 permute(vec3 x) {
        return mod289(((x*34.0)+10.0)*x);
      }
    
      float snoise(vec2 v) {
        const vec4 C = vec4(0.211324865405187,
                            0.366025403784439,
                           -0.577350269189626,
                            0.024390243902439);
        vec2 i  = floor(v + dot(v, C.yy) );
        vec2 x0 = v -   i + dot(i, C.xx);
    
        vec2 i1;
        i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
        vec4 x12 = x0.xyxy + C.xxzz;
        x12.xy -= i1;
        
        i = mod289(i);
        vec3 p = permute( permute( i.y + vec3(0.0, i1.y, 1.0 ))
      		+ i.x + vec3(0.0, i1.x, 1.0 ));
        
        vec3 m = max(0.5 - vec3(dot(x0,x0), dot(x12.xy,x12.xy), dot(x12.zw,x12.zw)), 0.0);
        m = m*m ;
        m = m*m ;
        
        vec3 x = 2.0 * fract(p * C.www) - 1.0;
        vec3 h = abs(x) - 0.5;
        vec3 ox = floor(x + 0.5);
        vec3 a0 = x - ox;
        
        m *= 1.79284291400159 - 0.85373472095314 * ( a0*a0 + h*h );
        
        vec3 g;
        g.x  = a0.x  * x0.x  + h.x  * x0.y;
        g.yz = a0.yz * x12.xz + h.yz * x12.yw;
        return 130.0 * dot(m, g);
      }
    `;

    const vertexShader = `
      uniform float uRowSize;
      uniform float uColumnSize;
      uniform float uDitherProgress;
      uniform float uGridOffsetStart;
      uniform float uGridOffsetEnd;
      uniform sampler2D uTexture;

      attribute float aRow;
      attribute float aColumn;
      attribute float aThreshold;

      varying vec3 vColor;
      varying vec3 vNormal;

      mat3 scale(vec3 _scale){
          return mat3(_scale.x, 0.0, 0.0,
                  0.0, _scale.y, 0.0,
                  0.0, 0.0, _scale.z);
      }
      
      ${simplexNoise}

      void main() {
        vec2 st = vec2(aColumn, uRowSize - 1.0 - aRow) / vec2(uColumnSize - 1.0, uRowSize - 1.0);
        float bayerThreshold = aThreshold;
        float rowId = aRow / uRowSize;
        float columnId = aColumn / uColumnSize;

        vec4 textureColor = texture2D(uTexture, st);
        float initialColor = 0.0;
        float targetColor = textureColor.r;
        float borderWidth = 2.0;

        float cellDelayIndex = snoise(vec2(rowId, columnId) * 80.7);
        cellDelayIndex = smoothstep(-1.0, 1.0, cellDelayIndex);
        
        float animationDuration = 0.15;
        float animationDelay = cellDelayIndex * (1.0 - animationDuration);
        float animationEnd = animationDelay + animationDuration;
        float animationProgress = smoothstep(animationDelay, animationEnd, uDitherProgress);

        float ditheredColor = step(bayerThreshold, targetColor);
        float ditherProgress = smoothstep(0.0, 1.0, animationProgress); 
        float finalColor = mix(initialColor, ditheredColor, ditherProgress);
        
        // 边缘黑边框检测
        float isBorder = clamp(
          step(aColumn + 0.1, borderWidth) + 
          step(uColumnSize - borderWidth, aColumn) + 
          step(aRow + 0.1, borderWidth) + 
          step(uRowSize - borderWidth, aRow), 
        0.0, 1.0);
        
        finalColor *= (1.0 - isBorder);
        
        float cellOffsetProgress = finalColor;
        float cellOffset = mix(uGridOffsetStart, uGridOffsetEnd, cellOffsetProgress);

        vec4 cellLocalPosition = vec4(position, 1.0);
        vec4 cellPosition = modelMatrix * instanceMatrix * cellLocalPosition;
        cellPosition.z += cellOffset;

        vec4 modelNormal = modelMatrix * instanceMatrix * vec4(normal, 0.0);

        gl_Position = projectionMatrix * viewMatrix * cellPosition;
        vColor = vec3(finalColor);
        vNormal = normalize(modelNormal.xyz);
      }
    `;

    const fragmentShader = `
      varying vec3 vColor;
      varying vec3 vNormal;

      void main() {
        float shadow = dot(normalize(vec3(0.0, 1.0, 1.0)), normalize(vNormal));
        vec3 color = vColor * (0.9 + 0.6 * shadow);
        color = clamp(vec3(0.0), vec3(1.0), color);
        gl_FragColor = vec4(color, 1.0);
      }
    `;

    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uRowSize: { value: this.gridProperties.rows || 1 },
        uColumnSize: { value: this.gridProperties.columns || 1 },
        uGridOffsetStart: { value: 0 },
        uGridOffsetEnd: { value: 0 },
        uTexture: { value: new THREE.Texture() },
        uDitherProgress: { value: 0 }
      }
    });

    const mesh = new THREE.InstancedMesh(
      geometry,
      material,
      this.cellProperties.length
    );

    const group = new THREE.Group();
    group.add(mesh);

    this.group = group;
    this.geometry = geometry;
    this.material = material;
    this.instance = mesh;
    this.attributes = attributes;

    // 更新每个实例化方块的坐标和大小
    for (let i = 0; i < this.cellProperties.length; i++) {
      const properties = this.cellProperties[i];
      const { x, y, z, cellSize, cellThickness } = properties;

      const objectRef = new THREE.Object3D();
      objectRef.position.set(x, y, z);
      objectRef.scale.set(cellSize, cellSize, cellThickness);
      objectRef.updateMatrix();

      this.instance.setMatrixAt(i, objectRef.matrix);
    }

    this.instance.instanceMatrix.needsUpdate = true;
    this.drawn = true;
  }

  showAt(scene) {
    if (!this.drawn) {
      this.init();
    }
    if (!this.shown) {
      scene.add(this.group);
      this.shown = true;
    }
  }

  hideFrom(scene) {
    if (this.shown) {
      scene.remove(this.group);
      this.shown = false;
    }
  }

  // 动态更新纹理方法 (来自 Canvas)
  updateTextureFromCanvas(canvasElement) {
    if (this.material && this.material.uniforms.uTexture) {
      const texture = new THREE.CanvasTexture(canvasElement);
      texture.colorSpace = THREE.SRGBColorSpace;
      
      // 释放旧纹理以防止内存泄露
      if (this.material.uniforms.uTexture.value) {
        this.material.uniforms.uTexture.value.dispose();
      }
      
      this.material.uniforms.uTexture.value = texture;
      this.material.needsUpdate = true;
      
      // 非播放状态下，强行渲染当前帧
      if (!isPlaying) renderer.render(scene, camera);
    }
  }
}

// ==========================================
// INITIATE OBJECTS
// ==========================================
const imageGrid = new Grid({
  name: "image-grid",
  rows: 400,
  columns: 400,
  cellSize: 1,
  cellThickness: 0.5,
  spacing: 1,
  gridType: 1,
  cellColor: "#AAAAAA",
  activeThresholdMapId: "voidAndCluster"
});

imageGrid.showAt(scene);

// ==========================================
// SET INITIAL STATES
// ==========================================
camera.zoom = 70;
camera.updateProjectionMatrix();
cameraAnchor.position.set(180, 0, 0);
cameraAnchor.rotation.reorder("ZXY");
cameraAnchor.rotation.z = Math.PI * 0.25;
cameraAnchor.rotation.x = Math.PI * 0.35;

imageGrid.material.uniforms.uDitherProgress.value = 0.04;
imageGrid.material.uniforms.uGridOffsetStart.value = 0;
imageGrid.material.uniforms.uGridOffsetEnd.value = 0.35;

renderer.render(scene, camera);

// ==========================================
// ANIMATION TIMELINE
// ==========================================
let isPlaying = true;
let animationPanel;
let animationPlayButton;
let pane;

const timeline = createTimeline({
  onUpdate: self => {
    const progress = self.iterationProgress;
    const zoomLevel = (1 - progress) * 99 + 1;
    if (animationPanel) animationPanel.value = zoomLevel;

    renderer.render(scene, camera);
  },
  onComplete: () => {
    isPlaying = false;
    if (animationPlayButton) animationPlayButton.title = "重启动画";
    if (animationPlayButton) animationPlayButton.disabled = false;
    if (animationPanel) animationPanel.disabled = false;
    pane.expanded = true;
  }
});

const updateDitherProgress = animate(imageGrid.material.uniforms.uDitherProgress, {
  value: 1,
  duration: 10000,
  ease: "linear"
});
timeline.sync(updateDitherProgress, 0);

const rotateCamera = animate(cameraAnchor.rotation, {
  x: 0,
  y: 0,
  z: 0,
  duration: 14000,
  ease: "inOutSine"
});
timeline.sync(rotateCamera, 0);

const zoomOut = animate(camera, {
  zoom: 0.9,
  duration: 14000,
  onUpdate: () => {
    camera.updateProjectionMatrix();
  },
  ease: "inOutSine"
});
timeline.sync(zoomOut, 0);

const panning = animate(cameraAnchor.position, {
  x: 0,
  duration: 5000,
  ease: "inOutCubic"
});
timeline.sync(panning, 9000);

// ==========================================
// TWEAKPANE CONTROLS
// ==========================================
pane = new Pane({ title: "交互式有序抖动", expanded: false });
pane.registerPlugin(InfodumpPlugin);
pane.registerPlugin(EssentialsPlugin);

pane.addBlade({
  view: 'infodump',
  content: `
  这是一个基于三维粒子方块渲染的 **有序抖动 (Ordered Dithering)** 可视化效果。
  
  - 每一个像素块在三维空间中的高度（Z 轴偏移）代表了其在该位置的灰度亮暗程度。
  - 缩放拉近或转动视角，您可以清晰地看到每个点阵高度不同的粒子块。
  - 您可以切换下面不同的阈值算法（Threshold Map）来查看它们生成的独特黑白点阵图案。
  - 支持 **图片上传/直接拖入图片**，即刻生成专属于您的 3D 抖动像素画。
  `,
  markdown: true
});

pane.addBlade({ view: 'separator' });

// 矩阵切换绑定
const thresholdMapsList = imageGrid.thresholdMaps ? imageGrid.thresholdMaps : [];
pane.addBinding(imageGrid, 'activeThresholdMapId', {
  view: 'radiogrid',
  size: [2, Math.ceil(imageGrid.thresholdMaps.length / 2)],
  cells: (x, y) => ({
    title: `${thresholdMapsList[x + 2 * y].name}`,
    value: thresholdMapsList[x + 2 * y].id
  }),
  groupName: 'map',
  label: '抖动算法'
}).on('change', ev => {
  imageGrid.geometry.setAttribute("aThreshold", imageGrid.attributes[ev.value]);
  imageGrid.geometry.attributes.aThreshold.needsUpdate = true;

  if (!isPlaying) {
    renderer.render(scene, camera);
  }
});

pane.addBlade({ view: 'separator' });

// 手动调节相机滑块
animationPanel = pane.addBlade({
  view: 'slider',
  label: '缩放 (Zoom)',
  min: 1,
  max: 100,
  value: 100,
  disabled: true
}).on('change', ev => {
  const time = 1 - (ev.value - 1) / 99;
  timeline.seek(time * timeline.iterationDuration);

  if (timeline.progress === 1) {
    animationPlayButton.title = "重新播放";
  } else if (!isPlaying) {
    animationPlayButton.title = "继续播放";
  } else {
    animationPlayButton.title = "暂停";
  }
});

pane.addBlade({ view: 'separator' });

// 动画按钮
animationPlayButton = pane.addButton({
  title: '暂停',
  label: "时间线控制"
});

animationPlayButton.on('click', () => {
  if (timeline.progress === 1) {
    timeline.restart();
    isPlaying = true;
    animationPlayButton.title = "暂停";
    animationPanel.disabled = true;
  } else {
    if (isPlaying) {
      timeline.pause();
      isPlaying = false;
      animationPlayButton.title = "继续播放";
      animationPanel.disabled = false;
    } else {
      timeline.play();
      isPlaying = true;
      animationPlayButton.title = "暂停";
      animationPanel.disabled = true;
    }
  }
});

pane.addBlade({ view: 'separator' });

// 图片上传按钮
pane.addButton({
  title: '选择本地图片',
  label: '上传图片'
}).on('click', () => {
  document.getElementById('image-upload').click();
});

pane.addBlade({ view: 'separator' });

// 手势控制参数绑定
const gestureParams = {
  enabled: false,
  showDebug: true
};

const enabledBinding = pane.addBinding(gestureParams, 'enabled', {
  label: '启用手势缩放'
}).on('change', async (ev) => {
  if (ev.value) {
    await startGestureControl(enabledBinding, gestureParams);
  } else {
    stopGestureControl();
  }
});

pane.addBinding(gestureParams, 'showDebug', {
  label: '显示手势骨骼'
}).on('change', (ev) => {
  showGestureDebug = ev.value;
  const webcamCanvas = document.getElementById('webcam-canvas');
  if (webcamCanvas) {
    webcamCanvas.style.display = ev.value ? 'block' : 'none';
  }
});

// ==========================================
// RESIZE & LAYOUT
// ==========================================
const resize = (width, height, pixelRatio) => {
  const boundingBoxSize = 400;
  const aspectRatio = width / height;

  if (aspectRatio < 1) {
    camera.left = -boundingBoxSize / 2;
    camera.right = boundingBoxSize / 2;
    camera.top = boundingBoxSize / 2 / aspectRatio;
    camera.bottom = -boundingBoxSize / 2 / aspectRatio;
  } else {
    camera.left = -boundingBoxSize / 2 * aspectRatio;
    camera.right = boundingBoxSize / 2 * aspectRatio;
    camera.top = boundingBoxSize / 2;
    camera.bottom = -boundingBoxSize / 2;
  }

  camera.aspect = aspectRatio;
  camera.updateProjectionMatrix();

  renderer.setSize(width, height);
  renderer.setPixelRatio(Math.min(pixelRatio, 2));

  if (!isPlaying) renderer.render(scene, camera);
};

resize(window.innerWidth, window.innerHeight, window.devicePixelRatio);

window.addEventListener("resize", () => {
  resize(window.innerWidth, window.innerHeight, window.devicePixelRatio);
});

// ==========================================
// IMAGE PROCESSING & UPLOADS
// ==========================================

// 将任意尺寸图片加载并以 Object-fit: cover 方式裁剪绘制到 400x400 Canvas，然后更新至 3D 实例化网格纹理
function loadAndProcessImage(urlOrDataUrl) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 400;
    const ctx = canvas.getContext('2d');

    const imgAspect = img.width / img.height;
    let sX = 0, sY = 0, sW = img.width, sH = img.height;

    // Cover crop 算法
    if (imgAspect > 1) {
      // 宽图：裁剪两侧
      sW = img.height;
      sX = (img.width - sW) / 2;
    } else {
      // 长图：裁剪上下
      sH = img.width;
      sY = (img.height - sH) / 2;
    }

    ctx.drawImage(img, sX, sY, sW, sH, 0, 0, 400, 400);
    imageGrid.updateTextureFromCanvas(canvas);
  };
  img.src = urlOrDataUrl;
}

// 初始化默认演示图片
loadAndProcessImage('./default_image.png');

// 监听文件上传选择事件
const imageUploadInput = document.getElementById('image-upload');
imageUploadInput.addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (file) {
    const reader = new FileReader();
    reader.onload = (event) => {
      loadAndProcessImage(event.target.result);
    };
    reader.readAsDataURL(file);
  }
});

// ==========================================
// DRAG AND DROP HANDLERS
// ==========================================
const dropzone = document.getElementById('dropzone');

window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  document.body.classList.add('dragover');
});

// 监听拖拽经过，必须要 preventDefault 才能允许释放
dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
});

dropzone.addEventListener('dragleave', (e) => {
  e.preventDefault();
  if (e.relatedTarget === null || !dropzone.contains(e.relatedTarget)) {
    document.body.classList.remove('dragover');
  }
});

dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  document.body.classList.remove('dragover');

  const files = e.dataTransfer.files;
  if (files && files.length > 0) {
    const file = files[0];
    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (event) => {
        loadAndProcessImage(event.target.result);
      };
      reader.readAsDataURL(file);
    }
  }
});

// ==========================================
// MEDIAPIPE GESTURE DETECT FUNCTIONS
// ==========================================

async function startGestureControl(enabledBinding, gestureParams) {
  if (webcamActive) return;
  
  try {
    cameraContainer.style.display = 'block';
    
    if (!hasLoadedMediaPipe) {
      console.log('Loading MediaPipe HandLandmarker...');
      const vision = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.8/wasm"
      );
      handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
          delegate: "GPU"
        },
        runningMode: "VIDEO",
        numHands: 2
      });
      hasLoadedMediaPipe = true;
      console.log('MediaPipe HandLandmarker loaded.');
    }
    
    // 强制赋予静音与playsinline属性以避开浏览器自动播放限制
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');

    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 } }
    });
    video.srcObject = stream;
    webcamActive = true;
    
    const onMetadataLoaded = () => {
      webcamCanvas.width = video.videoWidth;
      webcamCanvas.height = video.videoHeight;
      predictWebcam();
      video.removeEventListener('loadedmetadata', onMetadataLoaded);
    };
    video.addEventListener('loadedmetadata', onMetadataLoaded);
    
  } catch (err) {
    console.error('Error starting camera/MediaPipe:', err);
    alert('无法启动摄像头或加载手势识别模型。' +
          '\n错误类型: ' + err.name + 
          '\n具体原因: ' + err.message + 
          '\n请确保已授予浏览器摄像头访问权限，并在系统设置中允许浏览器访问摄像头。');
    gestureParams.enabled = false;
    enabledBinding.refresh();
    stopGestureControl();
  }
}

function stopGestureControl() {
  webcamActive = false;
  
  if (video.srcObject) {
    const tracks = video.srcObject.getTracks();
    tracks.forEach(track => track.stop());
    video.srcObject = null;
  }
  
  if (animationFrameId) {
    cancelAnimationFrame(animationFrameId);
    animationFrameId = null;
  }
  
  cameraContainer.style.display = 'none';
  const ctx = webcamCanvas.getContext('2d');
  ctx.clearRect(0, 0, webcamCanvas.width, webcamCanvas.height);
  smoothedZoom = null;
}

let lastVideoTime = -1;
function predictWebcam() {
  if (!webcamActive) return;
  
  if (video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    
    const startTimeMs = performance.now();
    const results = handLandmarker.detectForVideo(video, startTimeMs);
    
    const ctx = webcamCanvas.getContext('2d');
    ctx.clearRect(0, 0, webcamCanvas.width, webcamCanvas.height);
    
    if (results.landmarks && results.landmarks.length > 0) {
      // 遍历所有被检测到的手，寻找“右手”（Right Hand）
      let rightHandIdx = -1;
      for (let i = 0; i < results.landmarks.length; i++) {
        const handHandedness = results.handedness[i];
        if (handHandedness && handHandedness[0] && handHandedness[0].categoryName === 'Right') {
          rightHandIdx = i;
          break;
        }
      }

      // 如果检测到了右手，则执行手势缩放逻辑
      if (rightHandIdx !== -1) {
        const landmarks = results.landmarks[rightHandIdx];
        const handedness = results.handedness[rightHandIdx];
        
        if (showGestureDebug) {
          drawHand(landmarks, handedness);
        }
        
        const thumbTip = landmarks[4];
        const indexTip = landmarks[8];
        
        const dx = thumbTip.x - indexTip.x;
        const dy = thumbTip.y - indexTip.y;
        const dz = thumbTip.z - indexTip.z;
        const distance = Math.sqrt(dx*dx + dy*dy + dz*dz);
        
        // 距离映射算法：[0.03, 0.16] -> [1, 100]
        let t = (distance - 0.03) / (0.16 - 0.03);
        t = Math.max(0, Math.min(1, t)); 
        const targetZoom = t * 99 + 1;
        
        // 低通平滑滤波器
        if (smoothedZoom === null) {
          smoothedZoom = targetZoom;
        } else {
          smoothedZoom = smoothedZoom * 0.85 + targetZoom * 0.15;
        }
        
        // 动画冲突处理
        if (isPlaying) {
          timeline.pause();
          isPlaying = false;
          if (animationPlayButton) animationPlayButton.title = "继续播放";
          if (animationPanel) animationPanel.disabled = false;
        }
        
        if (animationPanel) {
          animationPanel.value = smoothedZoom;
        }
      } else {
        // 如果视野里没有右手，则清空手势预览图层
        const ctx = webcamCanvas.getContext('2d');
        ctx.clearRect(0, 0, webcamCanvas.width, webcamCanvas.height);
      }
    } else {
      // 未检测到任何手势时清空预览图层
      const ctx = webcamCanvas.getContext('2d');
      ctx.clearRect(0, 0, webcamCanvas.width, webcamCanvas.height);
    }
  }
  
  if (webcamActive) {
    animationFrameId = requestAnimationFrame(predictWebcam);
  }
}

function drawHand(landmarks, handednessList) {
  const ctx = webcamCanvas.getContext('2d');
  const isRightHand = handednessList[0].categoryName === 'Right';
  const drawColor = isRightHand ? '#3b82f6' : '#ef4444'; 

  // 1. 绘制骨架连线
  HAND_CONNECTIONS.forEach(([start, end]) => {
    const ptStart = landmarks[start];
    const ptEnd = landmarks[end];
    if (ptStart && ptEnd) {
      ctx.beginPath();
      ctx.moveTo(ptStart.x * webcamCanvas.width, ptStart.y * webcamCanvas.height);
      ctx.lineTo(ptEnd.x * webcamCanvas.width, ptEnd.y * webcamCanvas.height);
      ctx.strokeStyle = drawColor + '85'; 
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  });

  // 2. 绘制关节节点
  landmarks.forEach((lm, lmIdx) => {
    const isTip = [4, 8, 12, 16, 20].includes(lmIdx);
    ctx.beginPath();
    ctx.arc(lm.x * webcamCanvas.width, lm.y * webcamCanvas.height, isTip ? 6 : 4.5, 0, 2 * Math.PI);
    ctx.fillStyle = isTip ? '#ffffff' : drawColor;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#000000';
    ctx.stroke();
  });
}
