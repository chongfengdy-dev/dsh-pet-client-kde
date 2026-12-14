// 宠物状态色
//   蓝 = dsh 服务运行中（2026-10-13 主定：基色看服务，不再看窗口是否可见）
//   黑 = dsh 服务未启动（图标实为深灰 #535353，主口中就叫"灰色"）
//   橙 = 提问中 / 等待授权（400ms 心跳闪烁）
//   绿 = 回复完成、用户尚未查看（常亮，2026-08-27 主定：绿不闪）
//   附加：点击托盘 → 100ms 反色闪烁（蓝↔黑），只作点击反馈，不改状态
#pragma once

enum class PetColor {
    Blue = 0,
    Black = 1,
    Orange = 2,
    Green = 3,
};

inline int petColorIndex(PetColor c)
{
    const int i = int(c);
    return (i >= 0 && i <= 3) ? i : 0;
}
