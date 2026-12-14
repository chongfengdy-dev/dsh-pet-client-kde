// dsh 用户服务状态监视（事件驱动，无轮询）
//
// 2026-11-02 主需求：打开宠物客户端时不要先弹对话页面，等他手动在托盘启动
// dsh 服务后再弹；且不要用轮询。
//
// 实现：订阅 systemd 用户管理器的 JobRemoved 信号（org.freedesktop.systemd1.Manager）。
// systemctl --user start/stop 每次都会创建 job，job 结束即发该信号——状态变化是
// 事件，不需要定时扫。初始状态用一次 is-active 快照（一次性查询，不是轮询）。
// 服务若在别处被启停（终端、脚本），同样走这条路，托盘颜色照样实时。
#pragma once

#include <QDBusObjectPath>
#include <QObject>
#include <QStringList>

class SystemdWatch : public QObject
{
    Q_OBJECT

public:
    explicit SystemdWatch(QObject *parent = nullptr);

    /// 取初始快照并订阅 job 事件
    void start();

    bool active() const { return m_active; }
    /// JobRemoved 订阅是否建立成功（失败时上层退化为操作路径驱动）
    bool subscribed() const { return m_subscribed; }

signals:
    /// 任一 dsh-* 服务在跑 = true（含首次快照）
    void servicesChanged(bool active);
    /// dsh-web.service 的启动 job 完成（页面服务就绪，可以准备拉页面了）
    void webServiceStarted();

private slots:
    void onJobRemoved(uint id, const QDBusObjectPath &job,
                      const QString &unit, const QString &result);

private:
    /// 事件触发的一次性状态查询（合并并发，不是定时轮询）
    void refreshState();
    void setActive(bool active);

    bool m_active = false;
    bool m_known = false;
    bool m_subscribed = false;
    bool m_refreshing = false;
    bool m_refreshAgain = false;
    QStringList m_units;
};
