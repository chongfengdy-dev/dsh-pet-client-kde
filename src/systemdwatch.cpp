// dsh 用户服务状态监视（事件驱动，无轮询）——实现见头文件注释
#include "systemdwatch.h"

#include "dshlauncher.h"

#include <QDateTime>
#include <QDBusConnection>
#include <QProcess>
#include <QTimer>

namespace {

// dsh web GUI 的固定用户单元名（web-launch.sh 部署时创建）。
// 弹页面只等它，别的服务先起来不代表 3080 可用。
constexpr const char *kWebUnit = "dsh-web.service";

bool isDshUnit(const QString &unit)
{
    return unit.startsWith(QLatin1String("dsh-"))
        && unit.endsWith(QLatin1String(".service"))
        && !unit.contains(QLatin1String("pet"), Qt::CaseInsensitive);
}

} // namespace

SystemdWatch::SystemdWatch(QObject *parent)
    : QObject(parent)
{
}

void SystemdWatch::start()
{
    m_units = DshLauncher::serviceUnits();

    const bool ok = QDBusConnection::sessionBus().connect(
        QStringLiteral("org.freedesktop.systemd1"),
        QStringLiteral("/org/freedesktop/systemd1"),
        QStringLiteral("org.freedesktop.systemd1.Manager"),
        QStringLiteral("JobRemoved"),
        this,
        SLOT(onJobRemoved(uint, QDBusObjectPath, QString, QString)));
    m_subscribed = ok;
    if (!ok)
        qWarning("dsh-pet: 订阅 systemd JobRemoved 失败，服务状态将只在启停操作后刷新");

    // 初始快照：一次查询，不是轮询。不触发 webServiceStarted（启动时不弹页面）。
    refreshState();
}

void SystemdWatch::onJobRemoved(uint, const QDBusObjectPath &,
                                const QString &unit, const QString &result)
{
    if (!isDshUnit(unit))
        return;

    if (result != QLatin1String("done")) {
        qWarning("dsh-pet: %s job 失败（%s）", qPrintable(unit), qPrintable(result));
        refreshState();
        return;
    }

    if (unit == QLatin1String(kWebUnit)) {
        qInfo("dsh-pet: %s 启动完成（token 即将落盘）", kWebUnit);
        emit webServiceStarted();
    }
    refreshState();
}

void SystemdWatch::refreshState()
{
    if (m_units.isEmpty()) {
        m_units = DshLauncher::serviceUnits();
        if (m_units.isEmpty()) {
            setActive(false);
            return;
        }
    }

    if (m_refreshing) {   // 上一轮还没回来：合并成一次补查
        m_refreshAgain = true;
        return;
    }
    m_refreshing = true;

    auto *proc = new QProcess(this);
    QStringList args{QStringLiteral("--user"), QStringLiteral("is-active")};
    args << m_units;
    proc->setProgram(QStringLiteral("systemctl"));
    proc->setArguments(args);

    connect(proc, &QProcess::finished, this, [this, proc](int, QProcess::ExitStatus) {
        m_refreshing = false;
        const QStringList states = QString::fromUtf8(proc->readAllStandardOutput())
                                       .split(QLatin1Char('\n'), Qt::SkipEmptyParts);
        bool active = false;
        for (const QString &s : states) {
            if (s.trimmed() == QLatin1String("active")) {
                active = true;
                break;
            }
        }
        proc->deleteLater();
        setActive(active);

        if (m_refreshAgain) {
            m_refreshAgain = false;
            refreshState();
        }
    });

    // 兜底：systemctl 卡住时不至于把状态刷新永久锁死
    QTimer::singleShot(5000, proc, [proc] {
        if (proc->state() != QProcess::NotRunning)
            proc->kill();
    });

    proc->start();
}

void SystemdWatch::setActive(bool active)
{
    const bool first = !m_known;
    m_known = true;
    if (!first && m_active == active)
        return;
    m_active = active;
    qInfo("dsh-pet: dsh 服务%s%s", active ? "在跑" : "没跑",
          first ? "（首次快照）" : "");
    emit servicesChanged(active);
}
