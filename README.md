# 荼Tu送你一个圣诞礼物 🎄

**Grand Luxury Interactive Christmas Tree** — 一个可以在手机和电脑上用手势玩的交互式 3D 圣诞树。

打开摄像头，挥挥手就能让两万多颗金色粒子散开成星河、聚合成圣诞树，捏合手指还能把树上的拍立得照片拉到眼前看。

## 在线体验

部署后把链接发到微信里就能直接打开玩，不需要登录，手势识别全部在本地浏览器里运行，不经过任何服务器。

## 手势

| 手势 | 效果 |
| --- | --- |
| 张开手掌 | 粒子散开成星河（CHAOS） |
| 握拳 | 粒子聚合成圣诞树（FORMED） |
| 拇指 + 食指捏合 | 打开一张拍立得照片（每次打开自动轮换下一张），松开自动收回 |
| 单食指 | 牵引粒子跟随指尖 |
| V 字手势 | 粒子拼出 MERRY CHRISTMAS |

手势判定做了双阈值迟滞 + 连续帧确认，捏合是「捏住保持打开、松开才关闭」的距离控制，不闪烁、不误触；手机和电脑摄像头都调校过，识别回调零丢帧。

## 特性

- 24,000 颗金色粒子 + 彩球、礼盒、拍立得相框，React Three Fiber 实时渲染
- 散开状态是扁平螺旋星系盘，带蓝色星带
- Bloom 辉光经过压制，树心不会过曝成一团白光
- MediaPipe 手部模型和 WASM 全部打包在本地（`public/mediapipe/`），不依赖任何 CDN，弱网和微信内置浏览器也能加载
- 支持上传自己的照片挂到树上

## 本地运行

```sh
npm install
npm run dev
```

生产构建：

```sh
npm run build
```

把 `dist/` 部署到任意静态托管（EdgeOne Pages、Cloudflare Pages、Netlify、GitHub Pages 等）即可，链接可直接在微信中打开并使用摄像头。

## 技术栈

React 19 · TypeScript · Vite · Three.js / React Three Fiber · MediaPipe Tasks Vision · Tailwind CSS 4

## 说明

本项目使用 Google AI Studio + Gemini 辅助开发，交互创意参考了网上的交互圣诞树作品，代码与手势调校为独立实现。

## License

MIT
