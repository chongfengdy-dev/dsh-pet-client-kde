#include "tray.h"

#include <QAction>
#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QImage>
#include <QMenu>
#include <QPixmap>
#include <QSystemTrayIcon>
#include <QTimer>

namespace {

constexpr int kFishDraw = 80;                              // fish_*.bin 的像素尺寸
constexpr int kBlinkMs = 400;                              // 橙：心跳闪烁相位切换间隔
constexpr int kClickFlashMs = 100;                         // 点击反馈：反色闪一下就走（主定 0.1s）
constexpr int kIconSizes[] = {16, 22, 24, 32, 48, 64};     // 让托盘/菜单各取所需

QString fishPath(PetColor c)
{
    switch (c) {
    case PetColor::Black:
        return QStringLiteral(":/assets/fish_black.bin");
    case PetColor::Orange:
        return QStringLiteral(":/assets/fish_orange.bin");
    case PetColor::Green:
        return QStringLiteral(":/assets/fish_green.bin");
    case PetColor::Blue:
        break;
    }
    return QStringLiteral(":/assets/fish_blue.bin");
}

QImage loadBin(const QString &path)
{
    QFile f(path);
    if (!f.open(QIODevice::ReadOnly))
        return {};
    const QByteArray raw = f.readAll();
    if (raw.size() != kFishDraw * kFishDraw * 4)
        return {};
    // bin 为 BGRA 预乘小端；x86 上即 ARGB32_Premultiplied 的内存布局
    const QImage view(reinterpret_cast<const uchar *>(raw.constData()),
                      kFishDraw, kFishDraw, kFishDraw * 4,
                      QImage::Format_ARGB32_Premultiplied);
    return view.copy();
}

QIcon makeIcon(const QImage &src)
{
    QIcon icon;
    if (src.isNull())
        return icon;
    for (int s : kIconSizes)
        icon.addPixmap(QPixmap::fromImage(
            src.scaled(s, s, Qt::KeepAspectRatio, Qt::SmoothTransformation)));
    return icon;
}

} // namespace

Tray::Tray(QObject *parent)
    : QObject(parent)
{
    m_tray = new QSystemTrayIcon(this);
    m_tray->setToolTip(QStringLiteral("DeepSeek Harness"));

    loadAssets();
    rebuildMenu();

    // 顺序很重要：先给图标再 show()，否则启动瞬间会报
    // "QSystemTrayIcon::setVisible: No Icon set"（2026-10-06 实测发现）
    refreshIcon();
    m_tray->show();

    m_blinkTimer = new QTimer(this);
    m_blinkTimer->setTimerType(Qt::PreciseTimer);
    connect(m_blinkTimer, &QTimer::timeout, this, [this] {
        m_blinkOn = !m_blinkOn;
        refreshIcon();
    });

    // 点击反馈：反色只亮 kClickFlashMs，单次触发；连点则重新计时
    m_clickFlashTimer = new QTimer(this);
    m_clickFlashTimer->setSingleShot(true);
    m_clickFlashTimer->setTimerType(Qt::PreciseTimer);
    connect(m_clickFlashTimer, &QTimer::timeout, this, [this] {
        m_flashOn = false;
        refreshIcon();
    });

    connect(m_tray, &QSystemTrayIcon::activated, this,
            [this](QSystemTrayIcon::ActivationReason reason) {
                if (reason != QSystemTrayIcon::Trigger)
                    return;
                flashClickFeedback();
                emit activateRequested();
            });
}

void Tray::loadAssets()
{
    for (int i = 0; i < 4; ++i) {
        const QImage img = loadBin(fishPath(PetColor(i)));
        m_icons[i] = makeIcon(img);
        if (m_icons[i].isNull())
            qWarning("dsh-pet: 托盘图标素材缺失: %s", qPrintable(fishPath(PetColor(i))));
    }
}

void Tray::rebuildMenu()
{
    if (m_menu)
        m_menu->deleteLater();
    m_menu = new QMenu();

    // 服务开关放最上面：打游戏前一键腾内存，是这里最常用的操作
    m_svcStartAction = m_menu->addAction(QStringLiteral("开启 dsh 服务"));
    connect(m_svcStartAction, &QAction::triggered, this,
            [this] { emit dshServicesStartRequested(); });

    m_svcStopAction = m_menu->addAction(QStringLiteral("关闭 dsh 服务"));
    connect(m_svcStopAction, &QAction::triggered, this,
            [this] { emit dshServicesStopRequested(); });

    // 2026-11-02：启停项可用状态由 setBaseColor（服务状态事件）维护，
    // 不再在 aboutToShow 里同步跑 systemctl——那会阻塞菜单弹出最多数秒。
    m_svcStartAction->setEnabled(true);
    m_svcStopAction->setEnabled(false);

    m_menu->addSeparator();

    // 2026-11-02 主定：不用二级菜单。一行「模式切换/完整」或「模式切换/纯净」，
    // 点一下直接切到另一个模式（完整 ↔ 纯净）。
    m_modeAction = m_menu->addAction(QStringLiteral("模式切换/完整"));
    connect(m_modeAction, &QAction::triggered, this, [this] {
        const bool clean = QFileInfo(QDir::homePath()
                                     + QStringLiteral("/.dsh/.dsh-web-mode")).exists();
        emit modeSwitchRequested(clean ? QStringLiteral("full") : QStringLiteral("clean"));
    });
    refreshModeText();

    m_menu->addSeparator();

    // 2026-11-02 主定：退出客户端时连 dsh 服务一起关（原「退出客户端（保留服务）」）
    QAction *quit = m_menu->addAction(QStringLiteral("退出客户端"));
    connect(quit, &QAction::triggered, this, [this] { emit quitRequested(); });

    m_tray->setContextMenu(m_menu);
}

void Tray::refreshModeText()
{
    if (!m_modeAction)
        return;
    // web-launch.sh 的判据：标记文件存在 = 纯净模式，不存在 = 完整模式
    const bool clean = QFileInfo(QDir::homePath()
                                 + QStringLiteral("/.dsh/.dsh-web-mode")).exists();
    m_modeAction->setText(clean ? QStringLiteral("模式切换/纯净")
                                : QStringLiteral("模式切换/完整"));
}

PetColor Tray::steadyColor() const
{
    // 橙=心跳闪烁（相位 OFF 时回到基色）；绿=常亮；蓝/黑=基色（= dsh 服务是否在跑）
    if (m_remote == PetColor::Orange)
        return m_blinkOn ? PetColor::Orange : m_base;
    if (m_remote == PetColor::Green)
        return PetColor::Green;
    return m_base;
}

PetColor Tray::displayColor() const
{
    if (m_flashOn)
        return m_flashColor;
    return steadyColor();
}

void Tray::flashClickFeedback()
{
    // 主定：蓝↔灰 互闪一下，作为"点到了"的即时反馈。
    // 橙/绿是"需要主介入/有回复没看"的状态提示，点击时不打扰，保持原色。
    const PetColor cur = steadyColor();
    PetColor flash;
    if (cur == PetColor::Blue)
        flash = PetColor::Black;
    else if (cur == PetColor::Black)
        flash = PetColor::Blue;
    else
        return;

    m_flashColor = flash;
    m_flashOn = true;
    refreshIcon();
    m_clickFlashTimer->start(kClickFlashMs);
    qInfo("dsh-pet: 托盘点击反馈 %s→%s（%dms）",
          cur == PetColor::Blue ? "蓝" : "灰",
          flash == PetColor::Blue ? "蓝" : "灰",
          kClickFlashMs);
}

void Tray::refreshIcon()
{
    const QIcon &icon = m_icons[petColorIndex(displayColor())];
    if (!icon.isNull())
        m_tray->setIcon(icon);
}

void Tray::updateBlinkTimer()
{
    const bool shouldBlink = (m_remote == PetColor::Orange);
    if (shouldBlink && !m_blinkTimer->isActive()) {
        m_blinkOn = true;
        m_blinkTimer->start(kBlinkMs);
    } else if (!shouldBlink && m_blinkTimer->isActive()) {
        m_blinkTimer->stop();
        m_blinkOn = true;   // 复位，免得下次进橙色时从基色相位开始
    }
}

void Tray::setBaseColor(PetColor c)
{
    if (m_baseSet && m_base == c)
        return;
    m_baseSet = true;
    m_base = c;
    // 基色语义 2026-10-13 起 = dsh 服务状态，tooltip 跟着说清楚
    m_tray->setToolTip(c == PetColor::Black
                           ? QStringLiteral("DeepSeek Harness — dsh 服务未启动")
                           : QStringLiteral("DeepSeek Harness — dsh 服务运行中"));
    // 2026-11-02：菜单启停项跟着服务状态事件更新（不再 aboutToShow 同步查询）
    const bool active = (c == PetColor::Blue);
    if (m_svcStartAction)
        m_svcStartAction->setEnabled(!active);
    if (m_svcStopAction)
        m_svcStopAction->setEnabled(active);
    refreshIcon();
}

void Tray::setRemoteColor(PetColor c)
{
    if (m_remote == c)
        return;
    m_remote = c;
    updateBlinkTimer();
    refreshIcon();
}

void Tray::showMessage(const QString &title, const QString &body)
{
    if (m_tray)
        m_tray->showMessage(title, body, QSystemTrayIcon::Information, 4000);
}
