# Legal AI — Scenario Simulation（法律 AI 场景模拟）

十个法律场景的互动式对话演练：拖拽选择场景 → 扮演当事人 → 与 AI 扮演的对方对话。
支持「AI来帮帮」、僵局提示、成功/未成功结束语，以及没有 AI 服务时的本地模拟。

## 一、自己电脑上运行（真实 AI）

1. 安装 Node.js 20+。
2. 把 `.env.example` 复制为 `.env`，在 `DEEPSEEK_API_KEY=` 后面填入你的 DeepSeek Key。
3. 双击 `start-ai.bat`，浏览器打开 `http://127.0.0.1:8787/`。
4. **黑色窗口不能关**。Key 只保存在你电脑的 `.env` 里，**绝对不要发给别人或上传 GitHub**。

## 二、同一 WiFi 给队友看（局域网，真实 AI）

`.env` 中加入（本机已加）：

```text
HOST=0.0.0.0
```

重启 `start-ai.bat` 后，黑色窗口会打印类似：

```text
局域网地址（WLAN）：http://192.168.43.229:8787/
```

把 **WLAN 那条地址** 发给队友（要连同一个 WiFi）。若打不开：
在 Windows 防火墙里允许 Node.js 访问「专用网络」，或放行 TCP 8787 端口。

- 你电脑和黑窗口要一直开着；换 WiFi 后 IP 会变，重看黑窗口打印的地址。
- 所有人共用你的 DeepSeek 额度。仅用于学习模拟，请勿输入真实姓名、电话等隐私信息。

## 三、上传 GitHub / GitHub Pages（静态，无真实 AI）

GitHub Pages 只能托管 HTML/CSS/JS，**不能运行 `server.js`、不能安全放 Key**。
Pages 上的页面会显示「本地模拟 / 前端模拟回复」，不是真正的 AI。

1. 新建 GitHub 仓库（例如 `legal-ai-scenario`）。
2. 上传运行所需文件：`scenario-simulation.html`、`index.html`、`css/`、`js/`、`ai-config.js`、`ai-scenario-simulation.html`、`.env.example`、`README.md`、`start-ai.bat`、`AI使用说明.md`（可选：`交付-十场景/`）。
   **不要上传 `.env`**（`.gitignore` 已忽略它，也不要用强制添加）。
3. 仓库 Settings → Pages → Source: Deploy from a branch → `main` → `/ (root)` → Save。
4. 几分钟后：`https://<用户名>.github.io/<仓库名>/` 。

## 四、公网队友也要用真实 AI？

需要把 `server.js` 部署到 Node 云主机（Render、Railway 等），并配置环境变量
`DEEPSEEK_API_KEY`、`HOST=0.0.0.0`、`AUTO_OPEN=0`。不建议把 Key 写进任何前端文件。
