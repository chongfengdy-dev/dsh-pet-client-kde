# DSH Pet — Linux 客户端（kde桌面环境）

DeepSeek Harness 的状态指示器：**托盘图标 = 四色状态灯**，左键呼出/收起对话窗口。

```
托盘状态灯（蓝=dsh 在跑 / 灰=dsh 停了，橙闪/绿） · 点击呼出对话（顺手反色闪一下） · dsh 服务启停 · 模式切换 · 单实例 · **手动启动（不设自启）**
```

---

## 一、快速开始

### 一键部署（推荐）

```bash
git clone https://github.com/chongfengdy-dev/dsh-pet-client-kde.git
cd dsh-pet-client-kde
bash 安装.sh                 # 等价于 bash scripts/install.sh
```

脚本自动完成五步：**检查依赖 → 构建并安装托盘客户端 → 装 3081 辅助服务依赖
→ 写 dsh profile 配置（插件 + 状态上报挂载）→ 生成并启用 systemd user 单元**。

可选参数：

| 参数 | 说明 |
|:--|:--|
| `--no-build` | 已有编译好的二进制，跳过构建 |
| `--no-services` | 只装文件，不生成/启动系统服务 |
| `--no-client` | 只部署运行环境（3080/3081 + 插件），不装托盘 |
| `--with-wechat` | 额外部署微信通道（可选组件）|
| `--dry-run` | 只显示会做什么，不写入任何文件 |

### 前置条件

需要**先有 dsh 本体**（本仓库不含它）：

```bash
npm i -g @deepseek-ai/dsh
```

### 手动构建

```bash
bash scripts/build.sh                    # 构建
./build/dsh-pet-client                    # 直接运行（默认不注册自启）
./build/dsh-pet-client --autostart         # 需要开机自启时才加
bash scripts/install.sh                  # 只装客户端
```

依赖：`qt6-base` `cmake` `ninja` `gcc` `node` `npm`
（Arch/CachyOS：`sudo pacman -S --needed qt6-base cmake ninja gcc nodejs npm`）

### 仓库构成

| 目录 | 内容 |
|:--|:--|
| `src/` `assets/` | 托盘客户端（Qt6/C++）与图标、KWin 脚本 |
| `plugins/` | dsh 侧插件：状态上报、Token HUD/大纲、已归档会话、token 同步、微信（可选）|
| `runtime/` | 运行环境：3081 辅助服务、dsh-web 启动包装、纯净模式配置、systemd 单元模板 |
| `scripts/` | 部署脚本（install / sync-plugins / pack-share / build / dsh-mode-linux）|

### 改完插件源码后

```bash
bash scripts/sync-plugins.sh        # 同步进 profile（profile 内是复制品，不是链接）
systemctl --user restart dsh-web    # 重启生效（托盘菜单里也有）
```


## 二、四色状态灯

状态来源：`http://127.0.0.1:3081/api/pet-state`（HTTP 优先，失败回落 `~/pet-state.json`）。

| 颜色 | 含义 | 表现 |
|:--|:--|:--|
| 蓝 | **dsh 服务运行中**（任一 `dsh-*.service` 是 active） | 常亮 |
| 黑（深灰 #535353） | **dsh 服务未启动**（全停 / 没装服务） | 常亮 |
| 橙 | 提问中 / 等待授权 | **400ms 心跳闪烁**（橙 ↔ 基色） |
| 绿 | 回复完成、用户尚未查看 | 常亮|

**基色看服务、不看窗口**（2026-10-13 ）：以前的「蓝=窗口可见 / 黑=窗口收起」
主看不出区别，改成一眼能看出 **dsh 到底在不在跑**。
实现：`main.cpp` 每 3s 异步跑一次 `systemctl --user is-active <dsh-*.service...>`
（用 QProcess 异步、5s 兜底 kill，systemd 卡顿也不会冻住 UI）；托盘菜单里
启停服务后立即置色，1.5s 后再复检一次。

**点击反馈**（2026-10-13 ）：左键点托盘时图标**反色闪 100ms**——
当前是蓝就闪一下灰、当前是灰就闪一下蓝，作为「点到了」的即时反馈
（`Tray::flashClickFeedback()`，单次 QTimer）。橙/绿是「等你决策 / 有回复没看」
的状态提示，点击时不打扰、保持原色。

悬停 tooltip 也跟着基色说明「DeepSeek Harness — dsh 服务运行中 / 未启动」。

「用户已看到回复」的判定：对话窗口存在、未最小化、且处于前台 → 客户端
POST `/api/pet-ack` → 服务端把 green 转回 blue。

---

## 三、⚠️ Wayland 实现要点

纯 Wayland 下客户端无权激活别的应用窗口（`wmctrl`/`xdotool` 失效），
也无法可靠判断某个窗口的最小化/前台状态。这些交给**启动时自动注入的 KWin 脚本**：

| 需求 | 做法 |
|:--|:--|
| 切换对话窗口（收起↔呼出） | KWin 脚本 `workspace.activeWindow = w` / `w.minimized` |
| 判断对话窗口是否存在/收起/在前台 | KWin 脚本回调客户端 D-Bus |
| 识别对话窗口 | 标题含 `harness` 且 class 形如 `chrome-<appid>-Default`（PWA 优先） |
| 拉起对话界面 | 找 PWA 的 `.desktop` 用 `gio launch`；没有则回落到默认浏览器打开 3080 |

注入验证（`journalctl --user -u plasma-kwin_wayland`）：

```
dsh-pet: kwin script loaded, windows=6
dsh-pet: cmd activate      # 左键托盘点一下 → 呼出对话窗口
dsh-pet: cmd minimize
```

非 KDE 环境（GNOME 等）下注入会失败：状态灯仍可用（透明、动画、托盘、状态），
但点击托盘只能拉起浏览器，无法切换已开窗口。

---

## 四、代码结构

```
qt-client/
├── CMakeLists.txt
├── assets/
│   ├── fish_{blue,black,orange,green}.bin   # 四色图标像素（80×80 BGRA 预乘）
│   └── dshpet-kwin.js                       # 注入 KWin 的常驻脚本
├── src/
│   ├── main.cpp            # 装配 + 状态机（基色=dsh 服务轮询 / 橙闪 / green 回执）
│   ├── petcolor.h          # 四色枚举
│   ├── tray.*              # 托盘状态灯（图标 + 橙闪 + 点击反色反馈 + 菜单）
│   ├── petstate.*          # 状态轮询（HTTP + 文件回退）与回执
│   ├── kwinbridge.*        # KWin 脚本注入、D-Bus 服务、命令脚本
│   ├── singleinstance.*    # QLocalServer 单实例
│   ├── autostart.*         # ~/.config/autostart
│   └── dshlauncher.*       # PWA 发现、浏览器回落、模式切换脚本定位、dsh 服务枚举与启停
└── scripts/
    ├── build.sh
    ├── install.sh
    └── dsh-mode-linux.sh   # 纯净/完整模式切换（systemd **user** 单元，无需 sudo）
```

---

## 五、托盘菜单

菜单自上而下：

```
开启 dsh 服务
关闭 dsh 服务
─────────────
切换：完整模式（复制指令）
切换：纯净模式（复制指令）
─────────────
退出客户端（保留服务）
```

| 交互 | 行为 |
|:--|:--|
| 左键单击图标 | 图标反色闪 100ms（点击反馈）+ 切换对话窗口：已开→收起 / 收起→呼出 / 没开→拉起 PWA |
| 右键 → 开启 dsh 服务 | `systemctl --user start` 全部 `dsh-*.service`（服务在跑时该项置灰） |
| 右键 → 关闭 dsh 服务 | `systemctl --user stop` 全部 `dsh-*.service`。**打游戏前腾内存用**；停服期间抑制「窗口消失→自动拉起 PWA」 |
| 右键 → 模式切换/完整（或 /纯净） | 一行显示当前模式，点击直接切到另一个模式；切换成功文案自动刷新 |
| 右键 → 退出客户端 | 关闭对话窗口 → **停止全部 dsh 服务** → 退出托盘客户端 |

服务开关的服务名**不写死**：启动时枚举一次用户级 `dsh-*.service`，
并自动排除托盘客户端自身（否则一停就没人再把它拉起来）。

**启动行为（2026-11-02 ）**：

- 打开客户端**自动确保 dsh 服务在跑**：服务没跑就自动 `systemctl --user start`
  全部 `dsh-*.service`；服务已在跑也会打开页面（旧窗口先关再重开）；
- 服务启动是 **systemd D-Bus 事件驱动**（订阅 `JobRemoved`），不再 3 秒轮询；
- `dsh-web` 启动完成后再等 **token 文件落盘**（`QFileSystemWatcher`/inotify），
  拿到新 token 才拉起 PWA——dsh-web 每次重启 token 都会变，用旧 token 打开是白费；
- 旧 PWA 窗口（包括断连后变成错误页的）先让 KWin 关掉，再开新窗口；
- 启动动作会等 systemd 快照与 KWin 首次窗口上报都到齐（2 秒单次兜底），
  避免误判「窗口不存在」而多开 PWA。

找不到 Linux 原生脚本时会回退成「复制指令到剪贴板 + 弹窗」（兼容 WSL 版脚本，
它用 `sudo systemctl` 操作系统级服务，与桌面侧的 user 单元不同）。
用 `DSH_MODE_SCRIPT=/path/to/script` 可显式指定。

---

## 六、踩坑记录（改这份代码前务必先读）

1. **切换对话窗口的判据只能用「最小化状态」，不能用「是否在前台」。**
   点托盘/图标时焦点会变，若用 `w.active` 判断，DSH 永远被判"不在前台"→
   只会呼出、收不起来。对齐 Windows 版的 `IsIconic()` 判据即可。

2. **托盘要先 `setIcon()` 再 `show()`**，否则启动瞬间报
   `QSystemTrayIcon::setVisible: No Icon set`。

3. **KWin 脚本引擎没有 `Qt` 全局**（那是 QML 才有的）；矩形要写成对象字面量
   `w.frameGeometry = {x:…, y:…, width:…, height:…}`；`Qt.rect(...)` 会报
   `ReferenceError: Qt is not defined`。

4. **启动时不要 toggle 对话窗口**，否则窗口正开着会被最小化；
   也不要启动就无条件拉起页面——2026-11-02 起改为「服务启动事件 + 新 token
   落盘」才拉（见第五节）。

5. 客户端被 SIGKILL 时析构不执行，注入的 KWin 脚本会**留在 KWin 里**继续跑
   （同名 `loadScript` 不会重复加载新版）。调试时先手动
   `qdbus6 org.kde.KWin /Scripting org.kde.kwin.Scripting.unloadScript dshpet`。

6. **别从 dsh 的 subprocess scope 里启动客户端**（见第一节的警告）。
   判断方法：`cat /proc/<pid>/cgroup` 看是不是 `dsh-subprocess-*.scope`。

---

## 七、已知限制

- 多显示器下 KWin 脚本按窗口所在屏判断，没有跨屏统一逻辑。
- 非 KWin 合成器（GNOME/Mutter、wlroots 系）没有等价脚本接口。
- 服务未就绪时点击托盘只会拉起浏览器（2 秒冷却内不重复开窗）；
  服务启动后的自动打开已按「JobRemoved 事件 + token 落盘事件」实现，无轮询。
- 客户端从 SIGKILL 恢复后，KWin 里可能残留旧脚本（见踩坑 5）。

---

## 八、状态上报联动（A 方案，2026-10-06 已落地）

`orange` / `green` 的写入方 = **dsh 侧插件** [`dsh-pet-state-plugin/`](dsh-pet-state-plugin/)，
零依赖（只 `import node:http`）、纯观察者（不参与任何 waterfall、失败一律静默）。

订阅的原生 cordis 钩子（**语义 2026-10-06 主定调，对齐 Windows 版实感**）：
橙色**只**表示「需要主介入」——纯自动处理（agent running）保持基色、不打扰；
主决策完立刻回基色。

| 事件 | 作用 |
|:--|:--|
| `approval/asked` | **唯一**让状态灯变橙的来源（等待授权/提问） |
| `approval/decided` | 立刻回基色 |
| `agent/turn-stopping` | 一轮结束 → `green`（带 `doneAt`，`greenHoldMs` 后回 `blue`） |
| `agent/status` | **不驱动颜色**，只用于维护「是否全部空闲」 |
| `dispose` | 清理定时器 |

**保险丝**：全部 agent 空闲时强制清除「等待授权」标记——即使 `approval/decided`
事件丢失，状态灯也不会永久卡在橙色。
（背景：初版把 `agent/status=running` 也当成橙色，主反馈"一直在闪不消失"，
遂改为事件驱动 + 保险丝。）

**挂载方式**（无需 pnpm、无需重启）：在 `~/.dsh/profiles/web/cordis.patch.yml` 末尾追加

```yaml
- insert:
    - id: pet-state
      name: <绝对路径>/dsh-pet-state-plugin/lib/index.js
      config: { host: 127.0.0.1, port: 3081, path: /api/pet-state, greenHoldMs: 8000, timeoutMs: 800 }
```

实测（2026-10-06）：profile patch 被 HMR 热加载，**没有重启 dsh-web、没有中断会话**；
审批期间服务端状态变为 `orange`、审批结束回 `blue`。

注意事项：
- **改插件源码 `lib/index.js` 必须重启 dsh-web**（HMR 只监视 patch，不监视源码）。
- `clean`（纯净模式）下这一行也会加载；若要在纯净模式禁用它，
  把 `- id: pet-state` + `disabled: true` 加进 `clean.patch.yml`。
- 插件的 `package.json` 刻意**不写 peerDependencies**：`dsh-app-boot` 的兼容性闸门
  在无 peerDependencies 时直接放行，写了反而可能因版本范围被判不兼容而静默禁用。

---

## 九、版本改动

| 版本 | 日期 | 主要变化 |
|:--|:--|:--|
| **v1.2** | 2026-12-14 | **适配 DSH 0.3**：消息大纲移到右侧避开官方导航横线；微信插件兼容 0.3；**移除 HUD 终端**（改用 dsh 自带）；打开客户端自动确保服务、服务状态事件驱动（systemdwatch）；托盘基色跟随服务 + 点击反色；归档会话面板视觉与定位修复；退出客户端同时停服务 |
| **v1.1** | 2026-10-11 | **自带运行环境**：`plugins/`（状态上报 · HUD/终端/大纲 · 已归档会话 · token 同步 · 微信）与 `runtime/`（3081 终端服务、dsh-web 启动包装、systemd 单元模板）一并入库；新增 **`安装.sh` 一键部署**；**任务栏提醒**（等决策时与托盘同步闪烁、回复完成常亮）；**改为全手动启动**（服务与托盘都不再开机自启）；修复启动误拉 PWA；启动器改名「DSH 托盘」|
| v1.0 | 2026-10-07 | 首个版本：纯托盘四色状态灯、左键呼出/收起对话窗口、审批橙闪、完成绿常亮、单实例、token 自动同步 |

> 逐条明细见 [`CHANGELOG.md`](CHANGELOG.md)。

---

*环境交接与 Wayland 探测结论见 `~/deepseek-harness/qt-client-env.md`。*
