// DSH Pet —— Linux/Wayland 托盘状态灯
//
// 2026-10-06 主决定：移除桌面悬浮鲸鱼窗口（与托盘功能重复、还占桌面），
// 状态显示并入托盘图标：
//   · 托盘图标 = 四色状态灯（橙=提问·待授权闪烁 / 绿=回复完成 / 基色见下）
//   · 左键 = 切换对话窗口（收起↔呼出）；没有窗口则拉起 PWA / 浏览器
//   · 右键 = 菜单（完整/纯净模式切换、dsh 服务启停、退出）
//
// 2026-10-13 主定（本文件 applyColor + 服务轮询）：
//   · 基色 = **dsh 服务是否在跑**：蓝=运行中 / 黑(深灰)=未启动
//     （不再跟随"对话窗口是否可见"——那套语义主说看不出区别，
//      服务停没停才是他真正想一眼看到的）
//   · 点击托盘 → 托盘自己闪 100ms 反色（蓝↔黑）作为点击反馈，见 Tray
//
// 纯 Wayland 下客户端无权激活别的应用窗口，这部分仍由启动时注入的 KWin 脚本代劳。
//
// 2026-11-02 主定：
//   · 启动客户端**不弹**对话页面；等他手动在托盘开启 dsh 服务后再弹
//   · 服务状态不再 3s 轮询，改订阅 systemd JobRemoved（事件驱动）
//   · dsh-web 启动后 token 会变，等新 token 落盘（QFileSystemWatcher）再拉页面，
//     旧 PWA 窗口先关掉——否则只会激活旧 token 的页面
#include "autostart.h"
#include "dshlauncher.h"
#include "kwinbridge.h"
#include "petstate.h"
#include "singleinstance.h"
#include "systemdwatch.h"
#include "tray.h"

#include <QApplication>
#include <QClipboard>
#include <QCommandLineParser>
#include <QDateTime>
#include <QFile>
#include <QFileInfo>
#include <QFileSystemWatcher>
#include <QMessageBox>
#include <QProcess>
#include <QTimer>

namespace {
constexpr const char *kAppId = "dsh-pet-client";
constexpr const char *kDesktopFileName = "dsh-pet";   // → Wayland app_id（KWin 脚本据此识别）
constexpr int kLaunchCooldownMs = 2000;                // 防 2s 内重复开窗
constexpr int kTokenWaitMs = 15000;                    // 等 dsh-web 写新 token 的上限
constexpr int kCloseWaitMs = 3000;                     // 关旧窗口等待 KWin 回执的上限

/// 读 token 文件原始内容（用于比较"是不是新写的"；空 = 文件不存在/读失败）
QString readTokenContent(const QString &path)
{
    QFile f(path);
    if (!f.open(QIODevice::ReadOnly))
        return {};
    return QString::fromUtf8(f.readAll()).trimmed();
}
} // namespace

class PetApp : public QObject
{
    Q_OBJECT

public:
    explicit PetApp(QObject *parent = nullptr);

    void run(bool enableAutostart);

    /// 第二个实例启动时（重复点击图标）→ 切换对话窗口
    void activateFromSecondInstance() { toggleDsh(); }

private:
    void applyColor();
    void maybeAck();
    void launchDsh();
    void toggleDsh();
    void onStateUpdated(PetColor color, qint64 doneAt);
    void onDshWindowState(bool exists, bool minimized, bool active);
    void onModeSwitch(const QString &mode);
    void setDshServices(bool start);
    void onQuit();
    /// 退出第二步：停服务后退出（关窗口后 600ms 调用）
    void stopServicesThenQuit();

    /// systemd 事件：dsh-web 启动完成 → 准备拉页面（先关旧窗口 / 等新 token）
    void onWebServiceStarted();
    /// 关掉旧的对话窗口（如有）再等 token 打开新页面
    void openFreshPage();
    /// 启动后统一入口：服务没跑就自动拉起，已在跑就打开页面
    void maybeStartupOpen(bool force = false);
    /// 开始监听 token 文件（inotify 事件，不轮询）
    void startTokenWait();
    void onTokenFileChanged();
    void onTokenTimeout();
    void launchAfterTokenReady();
    void setServicesActive(bool active);

    Tray m_tray;
    PetState m_state;
    KWinBridge m_kwin;
    SystemdWatch m_watch;

    qint64 m_launchTick = 0;
    bool m_dshExists = false;
    bool m_dshMinimized = true;
    bool m_dshActive = false;
    bool m_remoteGreen = false;
    qint64 m_doneAt = 0;
    bool m_acked = false;
    bool m_ackEdge = false;   // 对话页面刚从后台切回前台（green 回执的边沿判据）
    bool m_stoppingServices = false;   // 主动停 dsh 服务期间：抑制"窗口没了→自动拉起"
    bool m_quitting = false;
    bool m_attentionOn = false;   // 已向任务栏请求注意（避免重复下发）
    QString m_attentionMode = QStringLiteral("off");   // off / blink / steady
    bool m_attentionPhase = false;                        // 闪烁相位
    QTimer m_attentionTimer;                              // 驱动 blink

    bool m_servicesActive = false;   // dsh 后端服务是否在跑（= 托盘基色）
    bool m_servicesKnown = false;    // 是否已经拿到过初始快照

    // 2026-11-02：启动后自动确保服务 + 打开页面
    bool m_windowStateKnown = false; // KWin 是否已上报首次窗口状态
    bool m_startupHandled = false;   // 启动动作只做一次
    bool m_autoStartTried = false;   // 本次运行是否已自动启动过服务

    // 2026-11-02：服务启动后等新 token 落盘、再拉页面
    QFileSystemWatcher m_tokenWatch;
    QTimer m_tokenTimeout;
    QTimer m_closeTimeout;
    QString m_tokenPath;
    QString m_tokenBeforeStart;      // 启动服务前的 token 内容（判断有没有更新）
    qint64 m_webStartMs = 0;         // dsh-web 启动完成时刻（token mtime 判据）
    bool m_waitingToken = false;
    bool m_closeThenOpen = false;    // 已请求关闭旧窗口，等回执再开新页面
};

PetApp::PetApp(QObject *parent)
    : QObject(parent)
{
    connect(&m_tray, &Tray::activateRequested, this, &PetApp::toggleDsh);
    connect(&m_tray, &Tray::modeSwitchRequested, this, &PetApp::onModeSwitch);
    connect(&m_tray, &Tray::dshServicesStartRequested, this,
            [this] { setDshServices(true); });
    connect(&m_tray, &Tray::dshServicesStopRequested, this,
            [this] { setDshServices(false); });
    connect(&m_tray, &Tray::quitRequested, this, &PetApp::onQuit);

    connect(&m_state, &PetState::updated, this, &PetApp::onStateUpdated);

    connect(&m_kwin, &KWinBridge::dshWindowState, this, &PetApp::onDshWindowState);
    connect(&m_kwin, &KWinBridge::dshWindowMissing, this, &PetApp::launchDsh);

    // 服务状态：systemd JobRemoved 事件驱动（取代原来的 3s 轮询）
    connect(&m_watch, &SystemdWatch::servicesChanged, this, &PetApp::setServicesActive);
    connect(&m_watch, &SystemdWatch::webServiceStarted, this, &PetApp::onWebServiceStarted);

    // token 落盘：inotify 文件/目录事件，同样不轮询
    connect(&m_tokenWatch, &QFileSystemWatcher::fileChanged,
            this, &PetApp::onTokenFileChanged);
    connect(&m_tokenWatch, &QFileSystemWatcher::directoryChanged,
            this, &PetApp::onTokenFileChanged);
    m_tokenTimeout.setSingleShot(true);
    connect(&m_tokenTimeout, &QTimer::timeout, this, &PetApp::onTokenTimeout);
    m_closeTimeout.setSingleShot(true);
    connect(&m_closeTimeout, &QTimer::timeout, this, [this] {
        // KWin 没回"窗口已关"的边沿（脚本异常等）：不再等，直接准备开新页面
        if (m_closeThenOpen) {
            m_closeThenOpen = false;
            startTokenWait();
        }
    });

    // 任务栏闪烁（blink）：客户端每 400ms 反转一次 demandsAttention。
    // 主实测这个是真会闪的（KDE 会跟随属性变化重绘）。
    m_attentionTimer.setInterval(400);
    connect(&m_attentionTimer, &QTimer::timeout, this, [this] {
        if (m_attentionMode != QStringLiteral("blink"))
            return;
        m_attentionPhase = !m_attentionPhase;
        m_kwin.setAttention(m_attentionPhase);
    });
}

void PetApp::run(bool enableAutostart)
{
    if (enableAutostart) {
        if (Autostart::install(kAppId, QStringLiteral("DSH Client")))
            qInfo("dsh-pet: 已注册开机自启");
    } else if (Autostart::isInstalled(kAppId)) {
        // 2026-10-11 主定：默认不再开机自启；历史上注册过的顺手清掉。
        if (Autostart::remove(kAppId))
            qInfo("dsh-pet: 已移除开机自启项（已改为手动启动）");
    }

    m_kwin.install();

    applyColor();
    m_state.start();
    m_watch.start();   // 初始快照 + 订阅 JobRemoved

    // 2026-11-02 主定（第二次调整）：打开客户端就自动确保 dsh 服务在跑，
    // 服务起来后自动打开对话页面。服务本来就在跑 → 直接打开页面。
    // 等系统状态与 KWin 首次窗口上报都到齐再动作（避免误判"窗口不存在"多开 PWA）；
    // 2 秒单次兜底（不是轮询），防 KWin 回调缺失时永远不动。
    QTimer::singleShot(2000, this, [this] { maybeStartupOpen(true); });
}

void PetApp::maybeStartupOpen(bool force)
{
    if (m_startupHandled || !m_servicesKnown)
        return;
    // KWin 可用时要等它首次上报窗口状态，否则可能把"已开着的窗口"误判成没有
    if (!force && m_kwin.available() && !m_windowStateKnown)
        return;
    m_startupHandled = true;

    if (m_servicesActive) {
        qInfo("dsh-pet: 服务已在跑，打开对话界面");
        openFreshPage();   // 旧窗口也关掉重开（主 2026-11-02：旧的不关不行）
        return;
    }

    if (!m_autoStartTried) {
        m_autoStartTried = true;
        qInfo("dsh-pet: 服务没跑，自动启动");
        setDshServices(true);   // 启动完成 → JobRemoved → 等新 token → 打开页面
    }
}

void PetApp::openFreshPage()
{
    // 旧 PWA 窗口先关再开：dsh-web 重启后 token 变了，旧窗口里还是旧 token，
    // 直接拉起只会激活旧窗口（2026-11-02 主实测：旧的没关）。
    // 判断用 KWin 常驻脚本的上报；断连的 PWA 标题会变成错误页，脚本的 isDsh
    // 已用「PWA class + 本机地址」兜底识别。
    if (m_kwin.available() && m_dshExists) {
        qInfo("dsh-pet: 先关旧对话窗口，稍后重开");
        m_closeThenOpen = true;
        m_kwin.closeDshWindow(true);   // force：状态可能滞后，让脚本重新扫描
        m_closeTimeout.start(kCloseWaitMs);
        return;
    }
    if (m_kwin.available())
        m_kwin.closeDshWindow(true);   // 没检测到也扫一遍，防止状态滞后残留
    startTokenWait();
}

void PetApp::applyColor()
{
    // 2026-10-13 主定：基色只看 dsh 服务在不在跑（蓝=在跑 / 黑(灰)=没跑）。
    // 窗口是否可见不再影响托盘颜色——它只影响下面任务栏提醒与 green 回执的判定。
    m_tray.setBaseColor(m_servicesActive ? PetColor::Blue : PetColor::Black);

    const PetColor remote = m_state.color();
    m_tray.setRemoteColor(remote);

    // 2026-10-10 主需求：任务栏也给一路提醒（任务栏条目比托盘大，更醒目）。
    //   orange + 窗口不在前台 → blink（400ms 闪烁：等你决策）
    //   green  + 窗口不在前台 → steady（常亮一次：回复完成，等你来看）
    //   其它                  → off
    // ⚠️ 闪烁必须由客户端定时驱动：KWin 脚本引擎没有 setInterval/timer，
    //    在脚本里做定时器是无效的（2026-10-10 实测：任务栏因此完全不亮）。
    //    这里仍只在「模式变化」时动作，避免 demandsAttention 引发的 active 抖动。
    // 2026-10-10 主实测定稿：审批（橙）与托盘同步**闪烁**，回复完成（绿）**常亮**。
    //   orange + 窗口不在前台 → blink（客户端 QTimer 每 400ms 反转 demandsAttention）
    //   green  + 窗口不在前台 → steady（置位一次，保持常亮）
    //   其它                  → off
    QString mode = QStringLiteral("off");
    if (!m_dshActive) {
        if (remote == PetColor::Orange)      mode = QStringLiteral("blink");
        else if (remote == PetColor::Green)  mode = QStringLiteral("steady");
    }

    if (mode != m_attentionMode) {
        m_attentionMode = mode;
        m_attentionPhase = false;
        m_attentionTimer.stop();
        if (mode == QStringLiteral("blink")) {
            m_kwin.setAttention(true);        // 立即亮起，随后由定时器交替
            m_attentionTimer.start();
        } else if (mode == QStringLiteral("steady")) {
            m_kwin.setAttention(true);        // 常亮
        } else {
            m_kwin.setAttention(false);       // 清除
        }
    }
}

void PetApp::onWebServiceStarted()
{
    // dsh-web 的 job 完成只代表进程已 exec；token 由 dsh-web-token-sync 插件在
    // 进程内写出，通常比 active 晚一点。先记时刻，再等 token 文件落盘。
    m_webStartMs = QDateTime::currentMSecsSinceEpoch();
    m_tokenBeforeStart = readTokenContent(DshLauncher::tokenFilePath());
    openFreshPage();
}

void PetApp::startTokenWait()
{
    m_tokenPath = DshLauncher::tokenFilePath();
    const QFileInfo fi(m_tokenPath);

    // 同时盯目录：文件尚不存在或被替换时，inotify 会先报目录事件
    const QString dir = fi.absolutePath();
    if (QFileInfo::exists(dir) && !m_tokenWatch.directories().contains(dir))
        m_tokenWatch.addPath(dir);
    if (fi.exists() && !m_tokenWatch.files().contains(m_tokenPath))
        m_tokenWatch.addPath(m_tokenPath);

    // 事件可能已经发生（job 通知与插件写文件几乎同时）：文件 mtime 不早于
    // 服务启动时刻，说明新 token 已经落盘，不必再等
    if (fi.exists() && fi.lastModified().toMSecsSinceEpoch() >= m_webStartMs - 2000) {
        qInfo("dsh-pet: 新 token 已就绪（mtime 判据）");
        launchAfterTokenReady();
        return;
    }

    m_waitingToken = true;
    qInfo("dsh-pet: 等 dsh-web 写新 token → %s", qPrintable(m_tokenPath));
    m_tokenTimeout.start(kTokenWaitMs);
}

void PetApp::onTokenFileChanged()
{
    if (!m_waitingToken)
        return;

    const QFileInfo fi(m_tokenPath);
    if (!fi.exists())
        return;

    // 文件被替换（inode 变化）后 QFileSystemWatcher 会丢路径，补回来
    if (!m_tokenWatch.files().contains(m_tokenPath))
        m_tokenWatch.addPath(m_tokenPath);

    const bool fresh = fi.lastModified().toMSecsSinceEpoch() >= m_webStartMs - 2000;
    const QString now = readTokenContent(m_tokenPath);
    if (fresh || (!now.isEmpty() && now != m_tokenBeforeStart)) {
        qInfo("dsh-pet: 新 token 已落盘");
        launchAfterTokenReady();
    }
}

void PetApp::onTokenTimeout()
{
    if (!m_waitingToken)
        return;
    qWarning("dsh-pet: 等 token 超时（%d ms），用现有 token 打开", kTokenWaitMs);
    launchAfterTokenReady();
}

void PetApp::launchAfterTokenReady()
{
    m_waitingToken = false;
    m_tokenTimeout.stop();
    m_launchTick = 0;   // 这次是服务启动后的首次自动打开，别被 2s 冷却挡掉
    launchDsh();
}

void PetApp::setServicesActive(bool active)
{
    // 首次快照即便结果和初值相同也要落一次日志：否则"没跑"这条路径完全没有痕迹，
    // 排查时无法区分「探测过且为假」和「探测根本没跑」。
    const bool first = !m_servicesKnown;
    if (!first && m_servicesActive == active)
        return;
    m_servicesKnown = true;
    m_servicesActive = active;
    qInfo("dsh-pet: dsh 服务%s，托盘转%s%s", active ? "在跑" : "没跑",
          active ? "蓝" : "灰", first ? "（首次快照）" : "");
    applyColor();
    if (first)
        maybeStartupOpen();   // 启动动作要等服务状态已知
}

void PetApp::maybeAck()
{
    // green 回执（服务端据此转 blue）。2026-10-06 主定调：**绿要常亮**，
    // 直到用户把对话页面调出来。所以判据是「页面此刻就在前台」或「页面刚从
    // 后台切回前台（边沿）」——只用电平判断会把"一直开着页面"误当作已看到，
    // 绿还没看清就被掐掉。
    if (!m_remoteGreen || m_acked)
        return;
    if (!m_dshExists || m_dshMinimized)
        return;
    if (!m_dshActive && !m_ackEdge)
        return;
    m_ackEdge = false;
    m_acked = true;
    m_state.ack();
    qInfo("dsh-pet: green 已回执（对话页面回到前台）");
}

void PetApp::onStateUpdated(PetColor color, qint64 doneAt)
{
    const bool green = (color == PetColor::Green);
    if (green && doneAt != m_doneAt) {
        m_acked = false;      // 新一轮回复完成 → 重新提示
        m_ackEdge = false;    // 清掉上一轮遗留的"切回前台"边沿
    }
    if (!green)
        m_acked = false;
    m_remoteGreen = green;
    m_doneAt = doneAt;
    applyColor();
    maybeAck();
}

void PetApp::onDshWindowState(bool exists, bool minimized, bool active)
{
    const bool wasActive = m_dshActive;
    m_dshExists = exists;
    m_dshMinimized = minimized;
    m_dshActive = active;
    m_windowStateKnown = true;
    if (active && !wasActive)
        m_ackEdge = true;   // 用户把对话页面调出来了

    // 服务启动时请求关闭的旧窗口已经关掉 → 现在可以等新 token 开新页面了
    if (!exists && m_closeThenOpen) {
        m_closeThenOpen = false;
        m_closeTimeout.stop();
        startTokenWait();
    }

    applyColor();
    maybeAck();
    maybeStartupOpen();   // 启动时要等首次窗口状态到齐再决定开/呼出
}

void PetApp::toggleDsh()
{
    // 有对话窗口 → KWin 脚本切换（收起↔呼出）；没有 → 拉起 PWA/浏览器
    m_kwin.toggleDshWindow();
}

void PetApp::launchDsh()
{
    if (m_stoppingServices)
        return;   // 是我们主动停的服务，别再自动把浏览器拉起来
    const qint64 now = QDateTime::currentMSecsSinceEpoch();
    if (now - m_launchTick < kLaunchCooldownMs)
        return;
    m_launchTick = now;
    QString how;
    DshLauncher::openDsh(&how);
    qInfo("dsh-pet: 拉起对话界面 -> %s", qPrintable(how));
}

void PetApp::onModeSwitch(const QString &mode)
{
    const DshLauncher::ModeScriptInfo info = DshLauncher::findModeScript();

    // Linux 原生脚本走 systemd user 单元，无需 sudo → 客户端直接执行，不用麻烦用户
    if (!info.path.isEmpty() && info.native) {
        auto *proc = new QProcess(this);
        proc->setProgram(QStringLiteral("bash"));
        proc->setArguments({info.path, mode});
        connect(proc, &QProcess::finished, this,
                [this, proc, mode](int code, QProcess::ExitStatus) {
                    const QString out =
                        QString::fromUtf8(proc->readAllStandardOutput()
                                          + proc->readAllStandardError()).trimmed();
                    m_tray.showMessage(
                        QStringLiteral("DSH 模式切换"),
                        code == 0
                            ? QStringLiteral("已切到 %1 模式\n%2").arg(mode, out)
                            : QStringLiteral("切换失败（退出码 %1）\n%2").arg(code).arg(out));
                    if (code == 0)
                        m_tray.refreshModeText();   // 菜单里的「当前：…」跟着刷新
                    proc->deleteLater();
                });
        proc->start();
        m_tray.showMessage(QStringLiteral("DSH 模式切换"),
                           QStringLiteral("正在切换到 %1 模式…").arg(mode));
        return;
    }

    // 回退：需要 sudo 的环境（WSL 版脚本）→ 复制指令让用户到终端跑
    const QString cmd = DshLauncher::modeSwitchCommand(mode);
    if (cmd.isEmpty()) {
        QMessageBox::warning(nullptr, QStringLiteral("DSH 模式切换"),
                             QStringLiteral("未找到 dsh-mode 脚本。\n\n"
                                            "可用环境变量 DSH_MODE_SCRIPT 指定其绝对路径。"));
        return;
    }
    QApplication::clipboard()->setText(cmd);
    QMessageBox::information(
        nullptr, QStringLiteral("DSH 模式切换"),
        QStringLiteral("已复制以下指令到剪贴板，请在终端运行（遇到提权提示输入密码）：\n\n%1")
            .arg(cmd));
}

void PetApp::setDshServices(bool start)
{
    const QStringList units = DshLauncher::serviceUnits();
    if (units.isEmpty()) {
        m_tray.showMessage(
            QStringLiteral("DSH 服务"),
            QStringLiteral("未找到 dsh-* 用户服务单元（systemctl --user 不可用？）"));
        return;
    }

    if (!start)
        m_stoppingServices = true;   // 停服务会让对话窗口消失，别触发自动拉起

    auto *proc = new QProcess(this);
    QStringList args{QStringLiteral("--user"),
                     start ? QStringLiteral("start") : QStringLiteral("stop")};
    args << units;
    proc->setProgram(QStringLiteral("systemctl"));
    proc->setArguments(args);

    connect(proc, &QProcess::finished, this,
            [this, proc, start, units](int code, QProcess::ExitStatus) {
                const QString out =
                    QString::fromUtf8(proc->readAllStandardOutput()
                                      + proc->readAllStandardError()).trimmed();
                m_tray.showMessage(
                    QStringLiteral("DSH 服务"),
                    code == 0
                        ? QStringLiteral("%1：%2")
                              .arg(start ? QStringLiteral("已启动") : QStringLiteral("已退出"),
                                   units.join(QStringLiteral(" ")))
                        : QStringLiteral("操作失败（退出码 %1）\n%2").arg(code).arg(out));
                if (code == 0) {
                    // 即时反馈，随后由 systemd JobRemoved 事件校正真实状态。
                    // 启动成功不在这里拉页面——等 dsh-web 的 job 完成 + 新 token 落盘
                    // （见 onWebServiceStarted），否则会拿到旧 token。
                    setServicesActive(start);
                    if (start && !m_watch.subscribed()) {
                        // JobRemoved 订阅不可用（非 systemd 用户会话等）：退化为
                        // 操作路径驱动。token 监听本身仍是 inotify 事件，不是轮询。
                        onWebServiceStarted();
                    }
                }
                if (!start)
                    QTimer::singleShot(2000, this, [this] { m_stoppingServices = false; });
                proc->deleteLater();
            });
    proc->start();

    m_tray.showMessage(QStringLiteral("DSH 服务"),
                       start ? QStringLiteral("正在启动 dsh 全套服务…")
                             : QStringLiteral("正在退出 dsh 全套服务…"));
}

void PetApp::onQuit()
{
    if (m_quitting)
        return;
    m_quitting = true;
    m_stoppingServices = true;   // 正在退出：别让窗口消失触发任何自动拉起

    // 退出时一并关闭 dsh 对话窗口（PWA 独立窗口）。
    // force=true：不看本地缓存的窗口状态，让 KWin 脚本重新扫描后关——
    // 2026-11-02 主实测右键退出时窗口没关，就是被 m_dshExists=false 挡掉的。
    m_kwin.closeDshWindow(true);

    // 给 KWin 执行关闭命令留一点时间，再停服务退出
    QTimer::singleShot(600, this, [this] { stopServicesThenQuit(); });
}

void PetApp::stopServicesThenQuit()
{
    // 2026-11-02 主定：退出客户端时连 dsh 服务一起关
    const QStringList units = DshLauncher::serviceUnits();
    if (units.isEmpty()) {
        QCoreApplication::quit();
        return;
    }

    auto *proc = new QProcess(this);
    QStringList args{QStringLiteral("--user"), QStringLiteral("stop")};
    args << units;
    proc->setProgram(QStringLiteral("systemctl"));
    proc->setArguments(args);
    connect(proc, &QProcess::finished, this, [proc](int, QProcess::ExitStatus) {
        proc->deleteLater();
        QCoreApplication::quit();
    });
    proc->start();
    // 兜底：systemctl 卡住时别让客户端退不掉
    QTimer::singleShot(5000, qApp, &QCoreApplication::quit);
}

int main(int argc, char *argv[])
{
    QApplication app(argc, argv);
    QApplication::setApplicationName(QString::fromLatin1(kAppId));
    QApplication::setApplicationDisplayName(QStringLiteral("DSH Pet"));
    QApplication::setApplicationVersion(QStringLiteral("1.2"));
    QApplication::setOrganizationName(QStringLiteral("dsh"));
    QApplication::setDesktopFileName(QString::fromLatin1(kDesktopFileName));
    app.setQuitOnLastWindowClosed(false);

    QCommandLineParser parser;
    parser.setApplicationDescription(
        QStringLiteral("DeepSeek Harness 托盘状态灯（Linux/Wayland）"));
    parser.addHelpOption();
    parser.addVersionOption();
    // 2026-10-11 主定：托盘不再开机自启，改为手动启动。
    // 需要自启时显式加 --autostart（后续安装脚本也不再写 autostart 项）。
    QCommandLineOption autostartOpt(QStringLiteral("autostart"),
                                    QStringLiteral("注册开机自启（默认不注册，改手动启动）"));
    parser.addOption(autostartOpt);
    parser.process(app);

    // 单实例：重复启动 → 通知老实例切换对话窗口后退出
    SingleInstance guard(QString::fromLatin1(kAppId));
    if (!guard.tryLock()) {
        guard.notifyExisting();
        return 0;
    }

    PetApp petApp;
    QObject::connect(&guard, &SingleInstance::activated, &petApp,
                     &PetApp::activateFromSecondInstance);

    petApp.run(parser.isSet(autostartOpt));
    return app.exec();
}

#include "main.moc"
