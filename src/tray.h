// 系统托盘状态灯（KDE StatusNotifierItem）
//
// 2026-10-06 主决定：移除桌面悬浮鲸鱼窗口——它的功能（点一下呼出对话、显示状态）
// 与托盘完全重复，还占桌面。状态显示改由托盘图标独立承担。
//
// 2026-10-13 主重新定调：
//   · 基色不再看对话窗口是否可见，改看 **dsh 服务是否在跑**：
//     蓝=服务运行中 / 黑（深灰）=服务未启动（状态由 systemd JobRemoved 事件驱动（2026-11-02 起，不再轮询））
//   · 点击托盘给一次反馈：100ms 反色闪烁（蓝↔黑）；橙/绿是待处理状态，不打扰
#pragma once

#include "petcolor.h"

#include <QIcon>
#include <QObject>

class QAction;
class QMenu;
class QSystemTrayIcon;
class QTimer;

class Tray : public QObject
{
    Q_OBJECT

public:
    explicit Tray(QObject *parent = nullptr);

    /// 基色：dsh 服务运行中=蓝 / 未启动=黑（灰）
    void setBaseColor(PetColor c);
    /// 服务端状态：橙=提问·待授权、绿=回复完成、蓝/黑=跟随基色
    void setRemoteColor(PetColor c);

    /// 当前实际显示色（含闪烁相位与点击反馈）
    PetColor displayColor() const;

    /// 弹一条气泡通知（切换模式等操作的反馈）
    void showMessage(const QString &title, const QString &body);

    /// 重新读模式标记文件，刷新「模式切换（当前：…）」文案
    void refreshModeText();

signals:
    void activateRequested();                        ///< 左键单击托盘图标
    void modeSwitchRequested(const QString &mode);   ///< "full" / "clean"
    void dshServicesStartRequested();                ///< 启动 dsh 后端全套服务
    void dshServicesStopRequested();                 ///< 退出 dsh 后端全套服务
    void quitRequested();

private:
    void rebuildMenu();
    void loadAssets();
    void refreshIcon();
    void updateBlinkTimer();
    /// 不含点击反馈的当前色（橙闪相位 / 绿 / 基色）
    PetColor steadyColor() const;
    /// 点击反馈：100ms 反色闪烁（蓝↔黑）
    void flashClickFeedback();

    QSystemTrayIcon *m_tray = nullptr;
    QMenu *m_menu = nullptr;
    QAction *m_modeAction = nullptr;      ///< 「模式切换/完整」一行，点击切到另一个模式
    QAction *m_svcStartAction = nullptr;
    QAction *m_svcStopAction = nullptr;

    QIcon m_icons[4];
    PetColor m_base = PetColor::Blue;
    PetColor m_remote = PetColor::Blue;
    bool m_baseSet = false;      ///< 首次 setBaseColor 必须落地（含 tooltip）
    bool m_blinkOn = true;
    QTimer *m_blinkTimer = nullptr;
    bool m_flashOn = false;      ///< 点击反馈闪烁中
    PetColor m_flashColor = PetColor::Black;
    QTimer *m_clickFlashTimer = nullptr;
};
