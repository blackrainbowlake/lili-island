# 小狸的呼噜岛（Purr Island / Lili Island）

面向**小学一年级**儿童的 3D 伴学互动岛屿：以中华田园狸花猫「小狸」为学习伙伴，将**数学、语文、英语**融入钓鱼、开宝箱、识字花田、海港邮局等 3D 场景，并配备带防误触锁的**家长后台（四合一可插拔题源 + 双轨语音 + 学情错题看板）**。

---

## 一、另一台电脑开始前的准备

本项目采用纯 Web 3D + Node 原生 SQLite 架构，**无需**安装 Unity / Godot / Blender / Python 或 C++ 编译工具。另一台电脑只需准备以下 **3 项基础环境**：

| 环境 | 最低要求 | 推荐版本 / 说明 |
| :--- | :--- | :--- |
| **Git** | 任意新版 | 用于克隆与同步仓库代码 |
| **Node.js** | `>= 22.14` | 推荐 **Node.js 24 LTS**（后端使用 Node 原生内置 `node:sqlite`，不可用 Node 18/20） |
| **pnpm** | `>= 10.x` | 安装命令：`npm install -g pnpm` |

> **Windows PowerShell 提示**：如果运行 `pnpm` 报“无法加载脚本 / ExecutionPolicy”错误，可用 CMD 执行，或在 PowerShell 运行一次：
> ```powershell
> Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
> ```

---

## 二、拉取代码与启动命令

```bash
# 1. 克隆仓库
git clone https://github.com/blackrainbowlake/lili-island.git
cd lili-island

# 2. 安装前后端依赖
pnpm --dir server install
pnpm --dir client install

# 3. 终端 1：启动后端服务（默认端口 3001，首次启动自动建库并写入 143 道一年级内置题）
pnpm --dir server dev

# 4. 终端 2：启动前端 3D 游戏界面（默认端口 5173）
pnpm --dir client dev
```

### 访问与验证
- **电脑端试玩**：打开浏览器访问 `http://localhost:5173`
- **平板 / 手机（同 Wi-Fi 局域网）**：访问前端终端输出的 `Network` 地址（如 `http://192.168.x.x:5173`）
- **家长后台**：点击右上角「家长后台」，支持大人乘法锁或默认 PIN 码 `1234`
- **运行后端 56 项 API 集成测试**：
  ```bash
  pnpm --dir server test
  ```
- **运行全量类型检查与生产构建**：
  ```bash
  pnpm typecheck
  pnpm build:client
  ```

---

## 三、目录结构说明

- `client/`：React + TypeScript + Three.js 3D 呼噜岛前端与家长后台（`client/public/models/` 已包含全部 10 个自制 `.glb` 3D 模型）
- `server/`：Express 5 + `node:sqlite` 本地后端与四合一题源引擎（内置题库 / 自定义导入 / AI 动态出题 / 外部 URL 订阅）
- `shared/`：前后端共享 TypeScript 类型契约（`shared/types.ts`）
- `assets_preview/`：3D 模型多视角渲染校验图
- `API_CONTRACT.md`：前后端接口契约文档
