# 改动记录

> 客户端发布版本见 GitHub Releases：
> https://github.com/chongfengdy-dev/dsh-pet-client-kde
>
> dsh **运行环境**组件（终端服务、dsh 插件、启动包装）的改动不在这里，
> 见 `../dsh-runtime/CHANGELOG.md`。

### 2026-12-14 适配 DSH 0.3：消息大纲移到右侧（v1.2 发布）

- DSH 0.3 把默认导航横线移到左侧，与我们原本在左缘的消息大纲条重叠；消息大纲条改到
  对话区右内缘 +4px，hover 展开自动向左，避开官方横线。
- `plugins/dsh-wechat/package.json`：版本 0.1.0 → 0.1.1，peerDependencies 增加
  `^0.3.0-rc.1`，新增 `engines`（Node >=20、dsh `>=0.1.0-rc.7 <0.4.0-0`），兼容 DSH 0.3。
- 运行环境同步（不在客户端仓库内）：DSH 0.3.0-rc.2、Node 24.22.3、systemd 单元 PATH、
  dshmarket 1.88.2、web/wechat profile 的 mnemon 加载配置调整。

### 2026-11-29 归档面板定位修复（随 v1.2 发布）

- 打开会话后归档面板跑到主聊天区、压住输入框（新会话页正常）：旧逻辑按「textContent 包含
  新会话 + 面积最大」找容器，命中主区会话标题容器。改为优先定位侧栏列容器，「新会话」
  按钮只接受文本完全相等且整块落在侧栏内，头像限制在侧栏底部；找不到就隐藏，宁可不显示
  也不跑到主区。
- 侧栏折叠/拖拽宽度只改样式、不触发 childList，改用 `ResizeObserver` 事件驱动重算位置。

### 2026-11-10 移除 HUD 上的终端（改用 dsh 自带终端）

- HUD 底部「>_ 终端」按钮、内嵌 xterm 面板、终端设置浮层、几何记忆、粘贴处理、
  `#dsh-open-term` 跳转全部删除；Token HUD、已归档会话、消息大纲、状态灯、更新提示不动。
- 3081 服务同步删除终端 WS/PTY、xterm 静态托管、`/api/background`、`/api/term-state`；
  余额/用量/状态/归档/版本更新接口保留。
- 更新提示在无法自动重启时不再拉起终端，改为提示手动
  `sudo systemctl restart dsh-web`，生效后仍自动刷新页面。
- 去掉 `@xterm/*`、`node-pty`、`ws` 依赖声明。

版本状态：2026-11-10 主定当时暂不更新版本号（仍 1.1.0）；2026-12-14 起统一升
v1.2 发布，本条及之后的未发版条目一并纳入 v1.2。

### 2026-11-02 打开客户端自动确保服务 + 服务状态改事件驱动（未发版，待主实测）

主原话（先后两次）：
1. 「现在的 pet 客户端打开后是先弹出页面，但是没有开启服务，需要手动在托盘启动服务，
   但是 token 就变了，得关闭 dsh 的 PWA 重新开启一个才行，能否打开 dsh 客户端的时候先不弹出页面呢，
   等到我手动开启服务后再弹出，别用轮询」
2. 「还是改改，开启 dsh 客户端后自动开启服务吧，现在是默认不开启的，不太方便」

- **打开客户端自动确保服务（第二次调整定稿）**：服务没跑 → 自动
  `systemctl --user start` 全部 `dsh-*.service`；服务已在跑 → 直接打开/呼出对话页面。
  中间曾按第一次要求做成「启动只出托盘、等手动启动服务后再弹」，主随后要求改回自动，
  以自动为准。
- **启动动作等状态到齐**：systemd 初始快照与 KWin 首次窗口上报都到齐再决定，
  避免把已开着的窗口误判成没有而多开 PWA；2 秒单次兜底（单次定时器，不是轮询）。
- **服务状态去轮询**：删掉 3 秒 `startServiceWatch` / `pollServiceState`，新增
  `src/systemdwatch.cpp` 订阅 systemd 用户管理器的 `JobRemoved` 信号；初始状态用一次
  `is-active` 快照（一次性查询，不是轮询）。服务在终端/脚本里被启停也能实时反映到托盘蓝/灰。
- **服务启动后才弹，且等新 token**：`dsh-web.service` 的 job 完成 → 记录启动时刻 →
  `QFileSystemWatcher` 监听 `~/.dsh/dsh-web-token.txt`（inotify 事件，非轮询）→ token
  内容或 mtime 变化后才 `gio launch` PWA，避免拿旧 token 打开一个连不上的页面。
- **旧窗口先关再开**：若 KWin 上报已有 DSH 窗口，先发关闭命令，等窗口消失回执
  （3 秒兜底）后再等 token 开新窗口——把主手动「关掉 PWA 重开」的动作自动化。
  - 2026-11-02 晚修（主实测旧窗口没关）：原因有二——①断连后的 PWA 窗口标题变成
    错误页、不再含 "Harness"，KWin 脚本认不出来 → `m_dshExists` 为假；
    ②服务本来就在跑时启动客户端走的是「呼出旧窗口」而不是重开。
    修法：从 PWA `.desktop` 解析 DSH 的窗口 class（`chrome-<appid>-Default`）注入
    KWin 脚本做精确识别（不依赖标题，也不会误伤其他 PWA）；
    `closeDshWindow(force=true)` 让脚本重新扫描后再关；服务已在跑时也走关旧重开。
- **菜单合并（不用二级菜单）**：「切换：完整模式 / 切换：纯净模式」两行改为一行
  **「模式切换/完整」**（纯净模式时显示 **「模式切换/纯净」**），点击直接切到另一个模式，
  切换成功后文案自动刷新（读 `~/.dsh/.dsh-web-mode` 标记文件）。
- **退出客户端连服务一起关**：「退出客户端（保留服务）」改名为 **「退出客户端」**，
  点击后关窗口 → `systemctl --user stop` 全部 `dsh-*.service` → 退出（5 秒兜底）。
  - 2026-11-02 晚修（主实测退出时 PWA 窗口不关）：退出路径原来用 `closeDshWindow()`
    受 `m_dshExists` 缓存影响，状态一假就直接 return。改为 `closeDshWindow(true)`
    强制让脚本重扫，并留 600ms 给 KWin 执行关闭命令后再停服务退出。
  - 2026-11-02 晚二次修（主实测切换模式后堆到 3 个 PWA）：**真因是 KWin 6.8 的窗口
    对象没有 `close()`，只有 `closeWindow()`**。journal 里每次关闭都报
    `Property 'close' of object ... is not a function`，所以关闭命令从未生效过。
    改用 `closeWindow()`，并关闭**所有**匹配窗口（原先只关第一个）；PWA class 精确
    匹配，不会误关抖音等其他 PWA。已用 KWin 脚本实测确认 `closeWindow` 存在。
- **菜单启停项**：删除 `aboutToShow` 里同步 `systemctl is-active` 查询（会阻塞菜单弹出），
  改由服务状态事件更新 `setEnabled`。
- **菜单文案定稿（主 2026-11-02）**：服务项改「开启 dsh 服务 / 关闭 dsh 服务」；
  应用菜单项从「DSH 托盘」改为 **「DSH 客户端」**（`install.sh` 生成的 `.desktop`
  与本机已安装的 `~/.local/share/applications/dsh-pet.desktop` 同步；自启项名同步
  改为 `DSH Client`）。
- 文件：`src/systemdwatch.{h,cpp}`（新增）、`src/main.cpp`、`src/dshlauncher.{h,cpp}`
  （新增 `tokenFilePath()`）、`src/tray.cpp`、`CMakeLists.txt`。

版本状态：仍 **1.1.0**，未发版、`dist/` 不打新包；等主实测确认。

### 2026-10-17 已归档会话面板视觉定稿（主逐项验收，未发版）

主原话（按顺序）：「已归档会话整个就是半透明的，改成不透明」→「80% 不透明看看」→
「90%」→「加一点点灰色」→「10% 灰色」→「已归档会话这几个字弄成加粗的标题」→
「给里面的会话前面加上一个点」→「三个点弹出的删除会话这个弹出框是透明的」→
「给标题的灰色加到 20，应该加背景（不是字体）」。

- **面板底色**：`55% color-mix` → `90% 不透明 + 10% 中灰（#808080）`。整块不再透出
  侧边栏，同时保留一点灰让归档区与普通列表有区分。
- **标题「已归档会话」**：15px / 字重 700 的加粗标题，主文字色；标题行单独加
  **20% 灰背景**（`bg-layer-1` 80% + `#808080` 20%），形成一条灰色标题条。
  hover 时高亮、移开恢复灰底（原先移开回 `transparent`，会把标题条底色抹掉，已修）。
- **会话行**：会话名称前加 6px 圆点（`border-l3` → 回退 `label-tertiary`）；
  会话名颜色保持 `label-primary`，不受标题灰底影响。
- **三点菜单**：背景从 `--dsw-specific-menu`（浅色主题 `#f8f9fa94`，约 58% 不透明，
  且我们没加 `backdrop-filter` 模糊）改为不透明的 `--dsw-alias-bg-layer-3`。
  菜单里的「删除会话」确认对话框本身用 `bg-layer-2` 纯色，未受影响。
- 另：聊天统计的命中率改为保留一位小数（99.5%，不再四舍五入成 99%）。

文件：`plugins/dsh-term-panels/lib/client.js`。web profile 里该插件是指向工作区的
**符号链接**，改源码即生效；刷新页面，必要时重启 dsh-web 让客户端插件重新构建。

版本状态：仍 **1.1.0**，沿用 2026-10-13 的决定——继续积累改动，暂不升版本号、不发版，
`dist/` 不打新包。

### 2026-10-13 托盘基色改为跟随 dsh 服务 + 点击反色反馈（主实测通过，未发版）

> ⚠️ 主 2026-10-13 明确：**先实测，别急着发版**——本次改动只进源码与工作副本，
> 版本号仍是 1.1，`dist/` 不打新包，README 的版本表暂不加行。实测确认后再统一提版本号。

主原话：「现在的托盘是最小化灰色、弹出是蓝色，这个能否改一下。
（1）dsh 服务启动时是蓝色、未启动时是黑色。（2）点击托盘时变一下色，0.1s，
当时是蓝色就闪一下灰色、是灰色就闪一下蓝色，作为点击的反馈。」

- **基色改为跟随 dsh 服务**：蓝 = 任一 `dsh-*.service` 处于 active；黑（图标实为深灰
  `#535353`，主口中就叫「灰色」）= 全停 / 没有服务单元。
  - 不再跟随「对话窗口是否可见」——那套语义主看不出区别，服务在不在跑才是想一眼看到的。
  - 实现：`main.cpp` 新增 `startServiceWatch()` / `pollServiceState()` /
    `setServicesActive()`，**异步** `systemctl --user is-active`（QProcess，不用
    `waitForFinished`，避免 systemd 卡顿时冻住托盘 UI；5s 兜底 kill；上一轮没回来就跳过本轮）。
  - 轮询间隔 3s（`kServicePollMs`）；单元名 `serviceUnits()` 只枚举一次并缓存，
    托盘菜单启停服务后清缓存 + 立即置色 + 1.5s 后复检。
  - 首次探测结果无论真假都落一行日志（否则「没跑」这条路径没有任何痕迹，排查时分不清
    「探测过且为假」和「探测根本没跑」）。
  - 窗口状态回调（`onDshWindowState`）继续保留：它负责 green 回执与任务栏提醒，只是不再决定托盘颜色。
- **点击反馈**：左键点托盘时图标**反色闪 100ms**——当前蓝→闪灰，当前灰→闪蓝。
  - 实现：`Tray::flashClickFeedback()`（新增 `steadyColor()` 取出不含反馈的当前色）
    + 单次 `QTimer`(100ms)；`displayColor()` 在闪烁期间优先返回闪烁色。
  - 橙/绿是「等你决策 / 有回复没看」的状态提示，点击时不打扰，保持原色。
  - 连点会重新计时（每次都能看到反馈）；命中时打一行 `qInfo` 便于排查。
- tooltip 跟着基色说明「DeepSeek Harness — dsh 服务运行中 / 未启动」。

验证记录（2026-10-13 晚，未发版）：
- ✅ `ninja` 编译通过；`--version` = 1.1（版本号按主指示未动）。
- ✅ **服务在跑 → 蓝**：真客户端运行时截屏，托盘鲸鱼为蓝色（`dsh-web`/`dsh-terminal` 均 active）。
- ✅ **服务没跑 → 灰**：临时把测试实例的 `PATH` 指向一个「`is-active` 一律报 inactive」的假
  `systemctl`，用 `systemd-run --unit=dsh-pet-gray` 起实例后截屏，鲸鱼为深灰
  （对照图 `build/verify/compare-blue-gray.png`；假脚本 `build/verify/fakebin/systemctl`）。
- ✅ **点击反色闪 + 100ms 自动恢复 + 连点重新计时**：临时桩
  `build/verify/tray-flash-test.cpp`（挂在 `build/`，不入库；不连 `activateRequested`，
  所以不会动对话窗口）跑出 9 项断言全过：蓝→灰→蓝、灰→蓝→灰、橙态不打扰、连点 80ms 仍在闪色。
- ✅ **真实点击链路**：主 2026-10-13 20:03 自己点了 4 次托盘，journal 记到 4 条
  `dsh-pet: 托盘点击反馈 蓝→灰（100ms）`。
- ✅ **主实测确认（2026-10-13 晚）**：灰/蓝两个状态都正常（主原话「我测试了一下，灰色蓝色都正常」）。
  0.1s 闪烁时长主未提出要调整；要改就动 `kClickFlashMs` 一个常量。

> 状态：功能已实测通过，**暂不发版**。主 2026-10-13 定：改动积累得还不够多，先试用一段时间，
> 攒够了再统一升版本号 + 打发布包（本次仍 1.1、`dist/` 不打新包、README 版本表不加行）。

⚠️ 测试踩的坑（记下来别再犯）：验证桩直接跑在沙箱里时，Qt 因为写不了
`~/.config/<应用名>rc` 会弹「Configuration file ... not writable」对话框——跑这类临时
Qt 程序要把 `HOME`/`XDG_CONFIG_HOME` 指到工作区内的可写目录，别去碰 `~/.config`。

### 2026-10-11 改为全手动启动

- **不再开机自启**（服务与托盘都改为手动）：
  - `systemctl --user disable dsh-web dsh-terminal dsh-wechat`（unit 保留，随时可手动起）
  - 删除 `~/.config/autostart/dsh-pet-client.desktop`
  - 客户端默认**不注册自启**；需要时显式加 `--autostart`（原 `--no-autostart` 选项取消）
  - 启动时若发现历史自启项，会**自动清掉**
  - `scripts/install.sh` 不再执行 `systemctl --user enable`

## v1.1（2026-10-10）

本版新增/修复（详见下方各条）：

| 类别 | 内容 |
|:--|:--|
| **仓库形态** | 对齐 Windows 版「一整套」：仓库自带 `plugins/`（5 个 dsh 插件）与 `runtime/`（3081 服务、启动包装、systemd 模板）；新增 `安装.sh` 一键部署 |
| **任务栏提醒** | 审批时与托盘同步闪烁、回复完成时常亮（KWin `demandsAttention`）|
| **修复** | 启动误拉 PWA（多开窗口）；`dsh-web-token-sync` 跨平台化；konsole 拉起失败（图形环境轮询）|
| **改名** | 启动器/自启项「DSH 桌面鲸鱼」→「DSH 托盘」|

---

## v1.0 发布之后的逐条记录（2026-10-07 起）

### 2026-10-10 定稿：任务栏提醒（主实测确认）

**最终行为**（与托盘联动）：

| 状态 | 托盘 | 任务栏条目 |
|:--|:--|:--|
| 审批（橙）+ 窗口不在前台 | 400ms 闪烁 | **同步闪烁**（客户端每 400ms 反转 `demandsAttention`）|
| 回复完成（绿）+ 窗口不在前台 | 常亮 | **常亮**（置位一次）|
| 空闲 / 窗口在前台 | 蓝或黑 | 不提醒 |

实现：`main.cpp` 维护 `m_attentionMode`（off/blink/steady）+ `m_attentionTimer`(400ms)；
`KWinBridge::setAttention()` 走命令脚本改窗口属性。

**⚠️ 一个被推翻的结论（重要，别再"推理"掉）**：
中途我曾看日志里 on/off 交替、便断定「KDE 会忽略 off，反复切换只会常亮」，
于是把 400ms 定时器停掉改成"只置位一次"——**结果反而完全不闪了**。
主实测：**400ms 反转 `demandsAttention` 是真会闪的**（KDE 跟随属性变化重绘）。
**教训：这种视觉效果以实测为准，不要凭日志推断就改行为。**

**另外试过并否决的方案**：
- 页面标题加状态圆点（🟠/🟢）—— 主认为不够醒目，已移除
- KDE 的 `demandsAttention` 高亮色由主题决定，**改不了配色**（无法实现"绿色边框"）
- 查过系统：Plasma 6 没有「请求注意时闪烁」的开关，KWin/kdeglobals 里都无相关键
### 2026-10-10 追加：任务栏提醒（主需求：任务栏条目比托盘大，更醒目）

- **任务栏条目高亮**：等决策（橙）且窗口不在前台时，置 KWin 的 `demandsAttention`，
  任务栏条目高亮 —— 由客户端 `QTimer`(400ms) 驱动
  - 实现：`main.cpp` 维护 `m_attentionMode`（off/blink/steady）→ `KWinBridge::setAttention()`
  - ⚠️ 踩过的坑一：把轮询写进 **KWin 脚本**里 —— 脚本引擎**没有 setInterval/timer**，
    代码静默失效（任务栏完全不亮）。闪烁必须由**客户端定时**驱动。
  - ⚠️ 踩过的坑二：跟着窗口 `active` 电平反复下发 → `demandsAttention` 会把窗口提示出来，
    又触发 active 变化 → **死循环抖动**。改为只在「模式变化」时下发。
- **任务栏标题圆点**（真正能"变色"的手段）：页面标题按状态加前缀
  - 🟠 = 等你决策 / 🟢 = 回复完成 / 无 = 空闲
  - 文件：`plugins/dsh-term-panels/lib/client.js`（原先把标题锁死为 "DeepSeek Harness"）
  - 安全：识别 DSH 窗口的规则是「标题含 harness」，加前缀不影响
- **绿色不再点亮任务栏**（方案 C）：KDE 的 `demandsAttention` 高亮色由主题决定（橙），
  改不了配色，且**置位后不理会反复切换 → 闪不起来**；故绿色只靠标题 🟢 提示，不打扰。
- **顺带修掉一个启动缺陷**：客户端启动时无条件调 `activateDshWindow()`，而 KWin 脚本
  首次状态上报慢于 1.2s，会被误判成「没有对话窗口」→ **多开一个 PWA**。
  改为延迟 3s + 先看客户端侧真实状态 + 确实没有才拉起。

### 2026-10-10 补充：微信通道故障复盘

- **现象**：给 bot 发指令（如「大a」）没有任何回复，但 `dsh-wechat.service` 显示 active
- **诊断**：日志只有启动行、无消息处理痕迹；`~/.dsh/sessions/` 无新会话活动；
  进程 `wchan=do_epoll_wait` 且 CPU 低位（空闲）→ **iLink 长轮询连接卡住且不自动重连**
- **诱因**：当天服务被反复重启（搬迁重启 → 关机 → 开机 → 手动重启），连接被折腾断
- **处置**：`systemctl --user restart dsh-wechat` → 重建长轮询，消息立即恢复
  （恢复后 CPU 升至 10%+，`sessions/` 下出现 `session-wechat-*` 写入）
- **以后遇到「微信突然没反应」先试这一下**

### 2026-10-10（对齐 Win 版的「一整套」形态）

- **仓库自带运行环境**：把原先散落在本机 `dsh-runtime/` 的组件收进仓库
  - `plugins/`：dsh-pet-state-plugin、dsh-term-panels、dsh-archive-sync、dsh-web-token-sync、dsh-wechat
  - `runtime/`：terminal-server（3081）、web-launch.sh、clean.patch.yml、sync-plugin.sh、systemd 单元模板
  - 移动后同步更新 3 个 systemd 单元与 2 个 profile 的引用路径
- **一键部署**：新增 `安装.sh`，重写 `scripts/install.sh`
  - 五步：查依赖 → 构建装客户端 → 装 3081 依赖 → 写 profile 配置 → 生成并启用服务
  - 参数：`--no-build` `--no-services` `--no-client` `--with-wechat` `--dry-run`
- **新增 `scripts/sync-plugins.sh`**：把 plugins/ 同步进 dsh profile（复制品机制）
- **新增 `scripts/pack-share.sh`**：发布打包 + 敏感串扫描
- **systemd 模板重写**：WSL 系统级（`<USER>` 占位 / `multi-user.target`）
  改为 Linux 用户级（`%h` / `default.target` / `@REPO@` 安装时替换）
- **文档**：README / 使用说明 的安装章节按新流程重写
- **.gitignore**：补上 node_modules、backgrounds、运行时状态文件

### 2026-10-07

- **启动器与自启项改名**：「DSH 桌面鲸鱼」→ **「DSH 托盘」**
  - `scripts/install.sh`（`Name` / `Name[zh_CN]`）
  - `src/autostart.cpp`（自启项 Comment）
  - `src/main.cpp`（自启项 Name → `DSH Tray`）
  - 已同步到本机已安装的 `~/.local/share/applications/dsh-pet.desktop`
    与 `~/.config/autostart/dsh-pet-client.desktop`
  - 顺带把描述里的「悬浮鲸鱼状态指示器」改为「托盘状态指示器」
    （悬浮宠物在 v1.0 已砍掉，描述过时）
