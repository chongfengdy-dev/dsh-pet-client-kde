// DSH Pet Client —— KWin 常驻脚本
// 由 dsh-pet-client 在启动时通过 D-Bus（org.kde.KWin /Scripting loadScript）注入。
//
// 为什么需要它：纯 Wayland 下客户端无权激活别的应用窗口（wmctrl/xdotool 失效），
// 也无法可靠判断某个窗口的最小化/前台状态。这些只能由合成器脚本代劳。
//
// 职责：监视 DSH 对话窗口状态，变化时回调客户端 D-Bus
//       org.dshpet.Pet /Pet DshWindowState(bool exists, bool minimized, bool active)
//       —— 客户端据此决定托盘状态灯的基色（可见=蓝 / 收起=黑）与"回复完成"的停靠回执
//
// 注：2026-10-06 主决定移除桌面悬浮鲸鱼窗口，本脚本原先承担的
//     「宠物窗口置顶 + 贴屏幕右下角」（keepAbove / frameGeometry）职责已随之删除。

var DSH_CAPTION = /harness/i;                           // 页面标题固定含 Harness
var DSH_CLASS = /^(chrome|chromium|microsoft-edge|brave|vivaldi|opera|firefox)/i;
var PWA_CLASS = /^__DSH_PWA_CLASS__$/i;   // 客户端注入 DSH PWA 的 class（chrome-<appid>-Default）

function isDsh(w) {
    var cap = String(w.caption || "");
    var rc = String(w.resourceClass || "");
    if (!DSH_CLASS.test(rc)) return false;
    if (DSH_CAPTION.test(cap)) return true;
    // dsh-web 没起时 PWA 窗口会变成错误页（标题不再含 Harness），
    // 用客户端注入的 PWA class（chrome-<appid>-Default）精确识别，
    // 否则自动启动服务后旧窗口不会被关掉重开（2026-11-02 主实测发现）。
    return PWA_CLASS.test(rc);
}

function windowList() {
    return workspace.windowList ? workspace.windowList() : workspace.clientList();
}

function findDsh() {
    var list = windowList();
    var fallback = null;
    for (var i = 0; i < list.length; i++) {
        var w = list[i];
        if (!isDsh(w)) continue;
        if (PWA_CLASS.test(String(w.resourceClass))) return w;   // PWA 独立窗口优先
        if (!fallback) fallback = w;
    }
    return fallback;
}

function report() {
    var w = findDsh();
    callDBus("org.dshpet.Pet", "/Pet", "org.dshpet.Pet", "DshWindowState",
             w ? true : false,
             w ? w.minimized : true,
             w ? w.active : false);
}

function hook(name, fn) {
    try { if (workspace[name]) workspace[name].connect(fn); } catch (e) {}
}

print("dsh-pet: kwin script loaded, windows=" + windowList().length);

hook("windowAdded", function () { report(); });
hook("windowRemoved", function () { report(); });
hook("windowActivated", function () { report(); });
hook("windowMinimizedChanged", function () { report(); });

report();
// 注：任务栏提醒（blink/steady）由客户端定时下发命令实现。
//     KWin 脚本引擎没有 setInterval/定时器 API，在这里做轮询是无效的（2026-10-10 实测）。
