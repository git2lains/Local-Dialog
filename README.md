# Local Dialog

![License: MIT](https://img.shields.io/badge/License-MIT-7c6dfa.svg)
![Cloudflare Pages](https://img.shields.io/badge/Deploy-Cloudflare%20Pages-f38020.svg)
![WebRTC P2P](https://img.shields.io/badge/Protocol-WebRTC%20DataChannel-10b981.svg)
![TypeScript](https://img.shields.io/badge/Language-TypeScript-3178c6.svg)

**Local Dialog** 是一个基于 **Cloudflare Pages** 与 **WebRTC (`RTCDataChannel`)** 构建的内网点对点（P2P）文件与多媒体传输助手。配对成功后即可像即时聊天软件一样，在局域网或跨网络设备之间安全直传文字、图片、视频、音频及任意大文件。

---

## 核心特性

- **WebRTC DTLS 端到端加密直连**
  - 所有文本、媒体与文件数据均在浏览器之间通过 `RTCDataChannel` 点对点传输，不经过服务器中转，也不在云端落盘存储。
  - 状态栏实时展示链路类型（`P2P 局域网直连` / `WebRTC 加密直连` / `中继加密连接`）与 RTT 延迟。
- **四种灵活配对方式**
  1. **局域网自动发现**：基于出口 IP 哈希隔离网络分组，并结合浏览器同源 `BroadcastChannel` 实现多标签页毫秒级发现。
  2. **专属传输房间**：本地生成 6 位房间码、邀请链接（`/?room=XXXXXX`）与离线二维码，扫码或打开链接即可自动完成握手。
  3. **手动输入对端 ID 连接**：支持输入对方完整 UUID、前 8 位短前缀或 6 位房间码发起直连。
  4. **离线免服务器直连**：适用于完全无外网的纯内网/热点环境，双方手动互换两段 `LD1:` SDP 连接码即可建立 WebRTC 直连。
- **即时对话式多媒体交互**
  - **文字消息**：支持多行输入（`Enter` 发送、`Shift+Enter` 换行）、URL 自动识别与一键复制。
  - **图片传输**：气泡内联缩略图预览、点击全屏灯箱查看原图，支持 `Ctrl+V` 直接粘贴剪贴板截图发送。
  - **音视频传输**：接收完成后直接在聊天气泡内调用原生 HTML5 `<video>` / `<audio>` 播放器预览。
  - **大文件流式分片**：采用双通道架构（`chat-control` 控制通道 + `file-transfer` 二进制通道），64 KB 分片懒读取、`bufferedAmountLowThreshold` 背压流控与分段 `Blob` 聚合防内存溢出，支持实时速率/进度展示、取消传输、全窗口拖拽发送及“自动保存”开关。
- **系统原生分享面板双向接入（零侵入 PWA 快传）**
  - **入站快传（系统分享 → Local Dialog）**：通过 Web App Manifest `share_target` 与 Service Worker + IndexedDB 本地暂存，将应用安装到主屏幕后即可在 Android（小米 / OPPO / vivo / Chrome / Edge）及桌面系统「分享」菜单中直接选择 **Local Dialog** 投送原图、视频、文档与文本，不经任何服务器中转。
  - **出站快传（Local Dialog → AirDrop / 系统分享 / 相册）**：接收完成的媒体与文本消息支持零拷贝调起 `Web Share API`，在 iPhone / iPad 上可一键“隔空投送 (AirDrop)”或“存储图像”至相册，在 Android / 鸿蒙设备上可直接调起系统互传面板。
  - **离线应用外壳**：Service Worker 采用 Network-First 策略缓存静态资源，配合 `LD1:` 离线连接码在无外网纯热点环境下也可打开使用。

---

## 技术架构

- **前端界面**：React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Lucide Icons + `qrcode`
- **边缘信令**：Cloudflare Pages Functions (`functions/api/signal.ts`)
  - 默认**零配置即用**：自动使用内存存储结合 Cloudflare Edge Cache (`caches.default`) 完成信令投递与设备发现。
  - **可选 D1 持久化**：绑定 Cloudflare D1 数据库 (`env.DB`) 后自动切换为 SQLite 持久化信令，支持跨边缘节点高可用。

### 目录结构

```text
Local-Dialog/
├── functions/
│   └── api/signal.ts          # Cloudflare Pages Functions 信令与设备发现接口
├── migrations/
│   └── 0001_init.sql          # 可选 Cloudflare D1 数据库表结构
├── public/
│   ├── icons/                 # PWA 多尺寸 PNG / SVG 应用图标
│   ├── _headers               # Cloudflare Pages 安全响应头与 PWA 缓存策略
│   ├── _redirects             # SPA 路由回退配置
│   ├── manifest.webmanifest   # PWA 清单与 Web Share Target 配置
│   └── sw.js                  # 零侵入 Service Worker（系统分享拦截 + 离线外壳）
├── shared/
│   ├── shareHelpers.ts        # 分享文本拼接与 MIME 推断纯函数
│   ├── signalingCore.ts       # 运行时无关的信令核心与 TTL/ACK 管理
│   └── types.ts               # 前后端共享类型定义
├── src/
│   ├── components/            # 侧边栏、对话面板、气泡、灯箱、配对与系统分享弹窗
│   ├── lib/
│   │   ├── pwaInstall.ts      # Service Worker 注册与 PWA 安装提示 Hook
│   │   ├── shareTarget.ts     # IndexedDB 系统分享消费与 Web Share API 封装
│   │   ├── signalingClient.ts # /api/signal 轮询 + BroadcastChannel 混合信令客户端
│   │   ├── utils.ts           # 设备识别、非 HTTPS 兼容 UUID/剪贴板、SDP 编解码
│   │   └── webrtc.ts          # WebRTC 双通道 P2P 会话与流式分片引擎
│   ├── types/chat.ts          # 会话与消息状态模型
│   ├── App.tsx                # 应用主状态协调与路由参数处理
│   └── index.css              # Tailwind v4 样式与深色主题定制
├── tests/
│   ├── verify-share.mts       # 系统分享、MIME 推断与 PWA 清单单元测试
│   └── verify-signaling.mts   # 信令核心单元测试
├── vite.config.ts             # Vite 配置与本地 /api/signal 开发中间件
└── wrangler.toml              # Cloudflare Pages 部署与可选 D1 绑定配置
```

---

## 快速开始

### 环境要求
- Node.js >= 22（支持直接运行 TypeScript 测试脚本）
- npm >= 10

### 本地开发与测试

```bash
# 1. 安装依赖
npm install

# 2. 启动本地开发服务器（已开启 --host，支持同局域网手机通过本机 IP 访问）
npm run dev

# 3. 运行类型检查与信令单元测试
npm run typecheck
npm run test:signal

# 4. 本地模拟完整 Cloudflare Pages + Functions 运行时
npm run preview:pages
```

---

## 部署到 Cloudflare Pages

### 方式一：通过 GitLab 自动部署（推荐）
1. 在 Cloudflare Dashboard 中进入 **Workers & Pages** → **Create** → **Pages** → **Connect to Git**。
2. 选择本仓库，配置构建参数：
   - **Build command**：`npm run build`
   - **Build output directory**：`dist`
3. 点击 **Save and Deploy**，无需额外环境变量或数据库即可直接上线使用。

### 方式二：使用 Wrangler CLI 部署

```bash
npm run deploy
```

### 可选进阶：启用 Cloudflare D1 数据库
若需要跨边缘节点（多 PoP）更稳定的全局房间信令持久化，可绑定免费的 D1 数据库：

```bash
# 创建 D1 数据库
npx wrangler d1 create local-dialog-db

# 应用表结构迁移（首次请求也会自动建表）
npx wrangler d1 migrations apply local-dialog-db
```

随后取消 [wrangler.toml](./wrangler.toml) 中 `[[d1_databases]]` 区块的注释并填入生成的 `database_id` 即可。

---

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源，署名 **lains**。

---

## 作者主页

- 个人网站：[https://git2lains.github.io/personal-site](https://git2lains.github.io/personal-site)
