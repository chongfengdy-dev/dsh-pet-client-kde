window.__ModuleLoader__.load({
	id: "dsh-term-panels",
	// @@BIKINI_VERSION_MARK@@ v20260911-2030 (移除缩放浮标)
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		// React（设置页 section 正规注册用；dsh ModuleLoader 解析，同 dshmarket 方案；try-catch 保护）
		let React = null;
		try { React = require("react"); } catch (e) {}

		// ============================================================
		// DSH 前端插件：Token 常驻 HUD + 侧栏增强（2026-11-10 移除终端）
		// - Token HUD：常驻右上角半透明小框，可拖动，显示当日
		//   输入/输出/缓存命中率/余额（余额经 3081 /api/balance 代理）
		// - 已归档会话面板 / 侧栏隐藏规则 / 消息大纲 / 版本更新提示
		// 纯 DOM 实现；主题跟随 dsh web（--dsw-alias-* 变量）
		// ============================================================

		const BALANCE_URL = "http://127.0.0.1:3081/api/balance";
		// v2.2 浏览器化：页面聚焦/可见 = 用户已看到回复 → 通知 3081 停绿闪回执
		// （原 Nim WebView 版靠"窗口置前写 pet-ack.json"，浏览器方案由页面自己上报）
		const PET_ACK_URL = "http://127.0.0.1:3081/api/pet-ack";
		function notifyPetAck() {
			fetch(PET_ACK_URL, { method: "POST", mode: "cors", headers: { "Content-Type": "application/json" }, body: "{}" })
				.catch(() => {});
		}
		document.addEventListener("visibilitychange", () => {
			if (document.visibilityState === "visible") notifyPetAck();
		});
		window.addEventListener("focus", notifyPetAck);
		// ── 任务栏联动（2026-10-10 主需求）：让 dsh 页面 favicon 跟着 pet 状态变色 ──
		// KDE 任务栏图标取自窗口 favicon，故改 favicon 即可让任务栏同步变色。
		// 状态源 3081 /api/pet-state：blue / black / orange / green
					const PET_STATE_URL = "http://127.0.0.1:3081/api/pet-state";
			const BADGE_COLORS = { blue: "#3b82f6", black: "#4b5563", orange: "#f59e0b", green: "#22c55e" };
			const BADGE_CANVAS = 32;
			(function initTaskbarBadge() {
				// dsh 页面本身没有 favicon（/favicon.ico 404），所以这里自绘一个状态圆点，
				// 不依赖任何原图标；橙（等待决策）时在实心/半透明之间交替。
				let badgeColor = null, blinkOn = true, blinkTimer = null, curPet = null, lastKey = null;
				function iconLink() {
					let l = document.querySelector('link[rel~="icon"], link[rel="shortcut icon"]');
					if (!l) { l = document.createElement("link"); l.rel = "icon"; document.head.appendChild(l); }
					return l;
				}
				function render(force) {
					if (!badgeColor) return;                       // 无状态 → 不动 favicon
					const key = badgeColor + "|" + (blinkOn ? 1 : 0);
					if (!force && key === lastKey) return;         // 状态未变 → 不重画（否则会持续闪烁）
					lastKey = key;
					try {
						const c = document.createElement("canvas");
						c.width = c.height = BADGE_CANVAS;
						const ctx = c.getContext("2d");
						const cx = BADGE_CANVAS / 2, r = cx - 2;
						ctx.globalAlpha = blinkOn ? 1 : 0.22;         // 灭相位 → 变淡
						ctx.beginPath();
						ctx.arc(cx, cx, r, 0, Math.PI * 2);
						ctx.fillStyle = badgeColor;
						ctx.fill();
						ctx.lineWidth = 2;
						ctx.strokeStyle = "rgba(0,0,0,.5)";
						ctx.stroke();
						iconLink().href = c.toDataURL("image/png");
					} catch (e) { /* 静默降级 */ }
				}
				function setBadge(pet) {
					if (pet === curPet) return;                    // 状态未变 → 什么都不做
					curPet = pet;
					badgeColor = BADGE_COLORS[pet] || null;
					const wantBlink = pet === "orange";
					if (blinkTimer) { clearInterval(blinkTimer); blinkTimer = null; }
					blinkOn = true;
					if (wantBlink) {
						blinkTimer = setInterval(() => { blinkOn = !blinkOn; render(); }, 400);
					}
					render(true);
				}
				async function poll() {
					try {
						const r = await fetch(PET_STATE_URL, { mode: "cors", cache: "no-store" });
						const st = await r.json();
						setBadge(st && st.pet);
					} catch (e) {}
				}
				poll(); setInterval(poll, 1000);
			})();
		// v2.2 PWA 窗口锚点：dsh 页面 title 随会话标题变化，Nim 壳无法靠固定标题
		// 找到 PWA/标签窗口做"呼出/最小化"切换 → 这里把页面标题固定为
		// "DeepSeek Harness"（旧 WebView 版同款做法），浏览器/PWA 窗口标题稳定可寻。
		// 标题固定为 "DeepSeek Harness"（PWA 窗口锚点：dsh 页面标题会随会话变，
			// 客户端与 KWin 脚本靠它定位对话窗口）。2026-10-10 曾加状态圆点，主决定取消。
		setInterval(() => {
			if (document.title !== "DeepSeek Harness") document.title = "DeepSeek Harness";
		}, 1500);
		// v2.2 PWA 安装引导（用户需求）：浏览器强制 PWA 安装须用户一次确认——
		// 捕获 beforeinstallprompt（页面可安装）且在普通标签（非应用窗口）时，
		// 右下角浮层提示"安装 DSH 桌面应用"，点安装走系统安装（之后点鲸鱼直接拉 PWA 窗口）。
		// 每会话最多提示一次（sessionStorage 去重），已装(appinstalled/standalone)不提示。
		let dshDeferredPrompt = null;
		function pwaInstallBar() {
			if (matchMedia("(display-mode: standalone)").matches) return;
			if (sessionStorage.getItem("dsh-pwa-install-hint")) return;
			sessionStorage.setItem("dsh-pwa-install-hint", "1");
			const bar = document.createElement("div");
			Object.assign(bar.style, {
				position: "fixed", right: "16px", bottom: "16px", zIndex: "12000",
				maxWidth: "300px", padding: "12px 14px", borderRadius: "12px",
				background: "var(--dsw-alias-bg-layer-2)",
				border: "1px solid var(--dsw-alias-border-l2)",
				boxShadow: "var(--dsw-shadow-lv3, 0 8px 24px rgba(0,0,0,.3))",
				color: "var(--dsw-alias-label-primary)",
				fontFamily: 'system-ui, "Segoe UI", sans-serif',
				fontSize: "13px", lineHeight: "1.5",
			});
			const txt = document.createElement("div");
			txt.textContent = "把 DSH 装成桌面应用？点桌面鲸鱼即可呼出独立窗口。";
			bar.appendChild(txt);
			const btns = document.createElement("div");
			Object.assign(btns.style, { display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "10px" });
			const mk = (label, primary) => {
				const b = document.createElement("button");
				b.textContent = label;
				Object.assign(b.style, {
					padding: "5px 14px", borderRadius: "8px", cursor: "pointer",
					border: "1px solid var(--dsw-alias-border-l2)",
					background: primary ? "var(--dsw-alias-state-info, #4d6bfe)" : "var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-1))",
					color: primary ? "#fff" : "var(--dsw-alias-label-primary)",
					fontSize: "13px",
				});
				return b;
			};
			const later = mk("稍后", false);
			later.addEventListener("click", () => bar.remove());
			const install = mk("安装", true);
			install.addEventListener("click", async () => {
				if (!dshDeferredPrompt) return;
				bar.remove();
				try {
					dshDeferredPrompt.prompt();
					await dshDeferredPrompt.userChoice;
				} catch (e) {}
				dshDeferredPrompt = null;
			});
			btns.appendChild(later);
			btns.appendChild(install);
			bar.appendChild(btns);
			document.body.appendChild(bar);
		}
		window.addEventListener("beforeinstallprompt", (e) => {
			e.preventDefault();
			dshDeferredPrompt = e;
			pwaInstallBar();
		});
		window.addEventListener("appinstalled", () => {
			dshDeferredPrompt = null;
			document.querySelectorAll("[data-dsh-pwa-bar]").forEach((el) => el.remove());
		});
		const DOCK_ID = "dsh-panels-dock";
		const HUD_ID = "dsh-token-hud";
		// 界面字体设置已移除（2026-10-20）：dsh 0.2.1 自带「界面正文/代码/终端」分项字体设置，
		// 插件不再注入 --dsw-font-family/body 覆盖，避免与官方设置打架。
		function apply(ctx) {
			const connection = ctx.connection;
			if (document.getElementById(DOCK_ID)) return; // 已注入

			// 注入标记（隐藏，防重复注入）
			const dock = document.createElement("div");
			dock.id = DOCK_ID;
			dock.style.display = "none";
			document.body.appendChild(dock);

			// ---------- Token 常驻 HUD（右上角，半透明，可拖动） ----------
			const hud = buildHud();
			document.body.appendChild(hud.root);

			// ---------- 已归档会话面板（设置按钮上方） ----------
			buildArchivedPanel(ctx);
			// ---------- 2026-10-21 / 2026-10-22：隐藏侧栏里的「已归档会话」和微信 bot 会话 ----------
			// 2026-10-21 主定：不按颜色判断，直接用归档数据匹配。
			// 2026-10-22 改为按 data-row-key 里的会话 id 精确匹配：原来靠标题文本，
			//   标题为空的行（微信 bot 生成的「未命名」归档会话）永远匹配不上，
			//   于是在侧栏以「未分组」文件夹 + 灰色未命名行的形式冒出来。
			//   dsh 侧栏行自带 data-row-key="session:<id>" / "workspace:<key>"，直接读 id 最准。
			// 规则：① 归档会话隐藏；② 微信 bot 会话（id 前缀 session-wechat-）一律隐藏；
			//   ③ 「未分组」分组的所有成员都该隐藏时，连分组一起隐藏。
			const HIDDEN_ID_PREFIXES = ["session-wechat-"];
			// 折叠的「未分组」分组看不到成员，允许自动展开探测一次（每页一次，之后靠 localStorage 记录）
			let ungroupedProbeDone = false;

			function hideHiddenRows(ctx) {
				try {
					const sessions = ctx.sessions || (ctx.get ? ctx.get("sessions") : undefined);
					const workspaces = ctx.workspaces || (ctx.get ? ctx.get("workspaces") : undefined);
					if (!sessions || !workspaces) return;
					let wsSnap, sSnap;
					try { wsSnap = workspaces.list.getSnapshot(); } catch (e) { return; }
					try { sSnap = sessions.list.getSnapshot(); } catch (e) { return; }
					const archived = new Set(Array.isArray(wsSnap && wsSnap.archivedSessionIds) ? wsSnap.archivedSessionIds : []);
					const shouldHide = (id) => archived.has(id) || HIDDEN_ID_PREFIXES.some((p) => String(id).startsWith(p));

					// ① 会话行：按 id 精确隐藏
					const rows = Array.from(document.querySelectorAll("[data-row-key]"));
					for (const row of rows) {
						const key = row.getAttribute("data-row-key") || "";
						if (!key.startsWith("session:")) continue;
						const next = shouldHide(key.slice(8)) ? "none" : "";
						if (row.style.display !== next) row.style.display = next;
					}

					//    判据 A（数据）：不属于任何工作区 sessionIds 的会话，全都该隐藏；
					//    判据 B（DOM）：展开时扫不到任何可见的会话行。主看到的就是可见行，这条最准。
					//    2026-10-22 主反馈：数据判据没生效，点开「未分组」后 DOM 判据才把它藏掉。
					//    折叠时看不到成员，所以把「上次展开时确认为空」记进 localStorage，折叠时也直接隐藏，
					//    省得每次刷新都要手点一下展开。
					const items = Array.isArray(wsSnap && wsSnap.items) ? wsSnap.items : [];
					const accounted = new Set();
					for (const w of items) {
						for (const id of (Array.isArray(w.sessionIds) ? w.sessionIds : [])) accounted.add(id);
					}
					const ids = Array.isArray(sSnap && sSnap.ids) ? sSnap.ids : Object.keys((sSnap && sSnap.byId) || {});
					const stray = ids.filter((id) => !accounted.has(id));
					const ungroupedAllHidden = stray.length > 0 && stray.every(shouldHide);
					const EMPTY_GROUPS_KEY = "dsh-term-panels.empty-groups";
					let emptyGroups;
					try { emptyGroups = new Set(JSON.parse(localStorage.getItem(EMPTY_GROUPS_KEY) || "[]")); } catch (e) { emptyGroups = new Set(); }
					let emptyDirty = false;
					for (let i = 0; i < rows.length; i++) {
						const row = rows[i];
						if ((row.getAttribute("data-row-key") || "") !== "workspace:") continue;
						let visible = 0;
						for (let j = i + 1; j < rows.length; j++) {
							const k = rows[j].getAttribute("data-row-key") || "";
							if (k.startsWith("workspace:")) break;
							if (k.startsWith("session:") && rows[j].style.display !== "none") visible++;
						}
						const expanded = row.getAttribute("aria-expanded") === "true";
						let hide;
						if (expanded) {
							hide = ungroupedAllHidden || visible === 0;
							const known = emptyGroups.has("ungrouped");
							if (hide !== known) {
								if (hide) emptyGroups.add("ungrouped"); else emptyGroups.delete("ungrouped");
								emptyDirty = true;
							}
						} else if (!ungroupedAllHidden && !emptyGroups.has("ungrouped") && !ungroupedProbeDone) {
							// 没有记录又折叠着：自动展开一次确认是不是空的（每页只会点一次）
							ungroupedProbeDone = true;
							try { row.click(); } catch (e) {}
							hide = false;
						} else {
							hide = ungroupedAllHidden || emptyGroups.has("ungrouped");
						}
						const next = hide ? "none" : "";
						if (row.style.display !== next) row.style.display = next;
					}
					if (emptyDirty) { try { localStorage.setItem(EMPTY_GROUPS_KEY, JSON.stringify([...emptyGroups])); } catch (e) {} }
				} catch (e) { /* 静默 */ }
			}
			hideHiddenRows(ctx);
			// 2026-10-21 主定：不用轮询，改事件驱动。
			// 1) 数据事件：归档集合 / 会话列表变化时立即重算（与归档面板同一订阅管道）
			try { if (workspaces.list && workspaces.list.subscribe) workspaces.list.subscribe(() => hideHiddenRows(ctx)); } catch (e) {}
			try { if (sessions.list && sessions.list.subscribe) sessions.list.subscribe(() => hideHiddenRows(ctx)); } catch (e) {}
			// 2) DOM 事件：React 重渲染替换节点后重算。只监听 childList（不监听 attributes，
			//    否则我们改 style.display 会反过来触发自己）；requestAnimationFrame 合并同一帧的多次变更。
			let hideScheduled = false;
			const scheduleHide = () => {
				if (hideScheduled) return;
				hideScheduled = true;
				requestAnimationFrame(() => { hideScheduled = false; hideHiddenRows(ctx); });
			};
			try {
				const hideObserver = new MutationObserver(scheduleHide);
				hideObserver.observe(document.body, { childList: true, subtree: true });
			} catch (e) {}

			// ---------- HUD 数据：词元（平台用量接口，回落会话聚合）+ 余额 ----------
			// 2026-08-17 定稿：六项=输入(命中)/输入(未命中)/命中率/输出/今日消耗/余额。
			// 优先 3081 /api/platform-usage（DeepSeek 平台官方每日用量，含金额），
			// 失败（无平台 token/接口异常）回落 /api/today-usage（本地会话日志，无金额）。
			// 余额走官方 API /api/balance。
			const hudState = { input: 0, output: 0, cacheRead: 0, balance: null, cost: null, costCurrency: "CNY" };
			renderHud(hud, hudState);
			fetchUsage(hud, hudState);
			setInterval(() => fetchUsage(hud, hudState), 10000);
			refreshBalance(hud, hudState);
			setInterval(() => refreshBalance(hud, hudState), 30000); // 余额 30s 刷新（2026-08-21 定）

			// ---------- 左缘消息大纲条（当前会话我的消息，hover 展开） ----------
			buildMessageOutline(ctx);
			// sessions 服务可能晚于本插件注册（cordis 启动顺序），延迟重试一次
			setTimeout(() => buildMessageOutline(ctx), 1500);
		}

		// 大纲锁定计数：菜单/设置面板打开时禁止消息大纲 hover 展开，并整体隐藏横杠（2026-08-27 用户需求）
		function outlineLock(on) {
			window.__dshOutlineLock = (window.__dshOutlineLock || 0) + (on ? 1 : -1);
			if (window.__dshOutlineLock < 0) window.__dshOutlineLock = 0;
			document.body.classList.toggle("dsh-outline-locked", window.__dshOutlineLock > 0);
		}

		// ---------- 已归档会话面板（侧边栏设置按钮上方，2026-08-27 用户需求） ----------
		// dsh 归档 = 会话加入 archivedSessionIds（从列表隐藏、无找回 UI 且无法删除）；
		// 本面板订阅 workspaces.list（归档 id 集合）+ sessions.list（会话详情 byId），
		// 在侧边栏 footArea 的 settingsArea 之前插入"已归档会话"区块：
		// 展开/折叠、打开会话、删除会话（走 3081 /api/session-delete，删除后 dsh 的
		// fs.watch 监听会话目录自动刷新列表）。MutationObserver 兜底 React 重渲染移出后重插。
		function buildArchivedPanel(ctx) {
			const sessions = ctx.sessions || (ctx.get ? ctx.get("sessions") : undefined);
			const workspaces = ctx.workspaces || (ctx.get ? ctx.get("workspaces") : undefined);
			if (!sessions || !workspaces) return;

			const root = document.createElement("div");
			root.id = "dsh-archived-panel";
			Object.assign(root.style, {
				borderTop: "1px solid var(--dsw-alias-border-l2)",
				borderBottom: "1px solid var(--dsw-alias-border-l2)",   // 下方也加分隔线，与"设置"区分（2026-08-27 用户需求）
				// 2026-10-17 用户需求：90% 不透明 + 10% 灰色，让归档区块和侧边栏有区分。
				background: "color-mix(in srgb, color-mix(in srgb, var(--dsw-alias-bg-layer-1) 90%, transparent) 90%, #808080 10%)",
				color: "var(--dsw-alias-label-primary)",
				fontFamily: "var(--dsw-font-family)",   // 跟随全局字体设置（2026-08-27 用户需求）
				fontSize: "14px", userSelect: "none",   // 对齐"设置"条目字号（2026-08-27 用户需求）
			});
			// 标题行（点击折叠/展开）
			const head = document.createElement("div");
			// 2026-10-17 用户需求：给标题行加 20% 灰的“背景”（不是文字色），
			// 里面的会话名称/文字颜色都保持不变。
			const titleBg = "color-mix(in srgb, var(--dsw-alias-bg-layer-1) 80%, #808080 20%)";
			Object.assign(head.style, {
				display: "flex", alignItems: "center", gap: "6px",
				padding: "7px 10px", cursor: "pointer", borderRadius: "8px",
				color: "var(--dsw-alias-label-primary)",
				background: titleBg,
				fontSize: "15px", fontWeight: "700",
			});
			// 标题行 hover：高亮背景 + 阴影（2026-09-01 用户需求：已归档会话这一行滑过也要有阴影）
			head.addEventListener("mouseenter", () => {
				head.style.background = "var(--dsw-alias-interactive-bg-hover)";
				head.style.boxShadow = "0 1px 3px rgba(0,0,0,.12)";
			});
			head.addEventListener("mouseleave", () => {
				head.style.background = titleBg;   // 恢复标题底色，而不是透明
				head.style.boxShadow = "none";
			});
			const chevron = document.createElement("span");
			chevron.textContent = "▸";
			chevron.style.display = "inline-block";
			const labelEl = document.createElement("span");
			labelEl.textContent = "已归档会话";
			const countEl = document.createElement("span");
			Object.assign(countEl.style, {
				marginLeft: "auto", fontSize: "12px",
				background: "var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-2))",
				borderRadius: "8px", padding: "1px 7px",
				color: "var(--dsw-alias-label-tertiary)",
			});
			head.appendChild(chevron);
			head.appendChild(labelEl);
			head.appendChild(countEl);
			const listEl = document.createElement("div");
			Object.assign(listEl.style, {
				// 2026-10-21 主需求：不限高，条数多了整体面板撑开；放不下再由外层滚动
				borderTop: "1px solid var(--dsw-alias-border-l2)",
				display: "none",
			});
			let expanded = false;
			// 本地已删除集合：删除成功后即时隐藏（不等 dsh host 文件监听推送，2026-08-27 用户需求）
			let removedIds = new Set();
			head.addEventListener("click", () => {
				expanded = !expanded;
				chevron.textContent = expanded ? "▾" : "▸";
				listEl.style.display = expanded ? "block" : "none";
			});
			// 2026-10-21 主需求：列表在上、标题行在下（像向上弹出的菜单）
			root.appendChild(listEl);
			root.appendChild(head);

			function relTime(ts) {
				if (!ts) return "";
				const d = Date.now() - ts;
				if (d < 60000) return "刚刚";
				if (d < 3600000) return Math.floor(d / 60000) + " 分钟前";
				if (d < 86400000) return Math.floor(d / 3600000) + " 小时前";
				if (d < 7 * 86400000) return Math.floor(d / 86400000) + " 天前";
				const dt = new Date(ts);
				return (dt.getMonth() + 1) + "-" + dt.getDate();
			}

			function archivedList() {
				let wsSnap = null, sSnap = null;
				try { wsSnap = workspaces.list.getSnapshot(); } catch (e) {}
				try { sSnap = sessions.list.getSnapshot(); } catch (e) {}
				const archived = wsSnap && Array.isArray(wsSnap.archivedSessionIds) ? [...wsSnap.archivedSessionIds] : [];
				const byId = sSnap && sSnap.byId ? sSnap.byId : {};
				// 过滤已删除会话（byId 中已不存在 = 文件已删，host 已剔除；或本地即时移除标记）
				const rows = archived.filter((id) => byId[id] !== undefined && !removedIds.has(id)).map((id) => {
					const s = byId[id];
					return { id, title: s.title || id.slice(0, 8), updatedAt: s.updatedAt || 0 };
				});
				rows.sort((a, b) => b.updatedAt - a.updatedAt);
				return rows;
			}

			function render() {
				const rows = archivedList();
				countEl.textContent = String(rows.length);
				listEl.textContent = "";
				if (rows.length === 0) {
					const empty = document.createElement("div");
					empty.textContent = "无归档会话";
					Object.assign(empty.style, { padding: "8px 12px", color: "var(--dsw-alias-label-tertiary)" });
					listEl.appendChild(empty);
					return;
				}
				for (const row of rows) {
					const item = document.createElement("div");
					Object.assign(item.style, {
						display: "flex", alignItems: "center", gap: "6px",
						height: "32px", padding: "0 8px", borderRadius: "8px",
						cursor: "pointer", color: "var(--dsw-alias-label-primary)",
					});
					// hover：高亮背景 + 轻阴影（对齐原版会话行交互，2026-08-27）
					item.addEventListener("mouseenter", () => {
						item.style.background = "var(--dsw-alias-interactive-bg-hover)";
						item.style.boxShadow = "0 1px 3px rgba(0,0,0,.12)";
					});
					item.addEventListener("mouseleave", () => {
						item.style.background = "transparent";
						item.style.boxShadow = "none";
						// 不移开即关菜单：鼠标移到菜单上时会误触行 mouseleave（2026-08-27 bug 修复）
					});
					const title = document.createElement("span");
					title.textContent = row.title;
					Object.assign(title.style, {
						flex: "1", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
					});
					// 不设 title 属性：避免 hover 原生悬浮提示（2026-08-27 用户需求）
					const time = document.createElement("span");
					time.textContent = relTime(row.updatedAt);
					Object.assign(time.style, { fontSize: "12px", color: "var(--dsw-alias-label-tertiary)" });
					// 三点按钮：hover 显示，点击弹出菜单（删除会话）；不设 title 避免悬浮提示（2026-08-27 用户需求）
					const moreBtn = document.createElement("button");
					moreBtn.textContent = "⋯";
					Object.assign(moreBtn.style, {
						border: "none", background: "transparent", cursor: "pointer",
						color: "var(--dsw-alias-label-tertiary)", fontSize: "15px",
						lineHeight: "1", padding: "2px 4px", borderRadius: "5px",
						visibility: "hidden",
					});
					item.addEventListener("mouseenter", () => { moreBtn.style.visibility = "visible"; });
					item.addEventListener("mouseleave", () => { moreBtn.style.visibility = "hidden"; });
					moreBtn.addEventListener("mouseenter", () => { moreBtn.style.color = "var(--dsw-alias-label-primary)"; });
					moreBtn.addEventListener("mouseleave", () => { moreBtn.style.color = "var(--dsw-alias-label-tertiary)"; });
					moreBtn.addEventListener("click", (e) => {
						e.stopPropagation();
						showRowMenu(row, moreBtn);
					});
					// 点击行 = 恢复归档会话并访问（dsh 限制：归档会话不可直接打开，
					// 恢复 = 3081 从 workspace.json 移除归档标记 + 重启 web，刷新后回到列表）
					item.addEventListener("click", () => {
						showRestoreDialog(row);
					});
					// 2026-10-17 用户需求：会话标题前加一个小圆点
					const dot = document.createElement("span");
					Object.assign(dot.style, {
						flex: "none", width: "6px", height: "6px", borderRadius: "50%",
						background: "var(--dsw-alias-border-l3, var(--dsw-alias-label-tertiary))",
					});
					item.appendChild(dot);
					item.appendChild(title);
					item.appendChild(time);
					item.appendChild(moreBtn);
					listEl.appendChild(item);
				}
			}

			// ---- 三点菜单（仿 dsh Menu 卡片风格）----
			let rowMenuEl = null, rowMenuRow = null;
			function hideRowMenu() {
				if (rowMenuEl) {
					outlineLock(false);   // 菜单关闭 → 解锁大纲
					rowMenuEl.remove();
					rowMenuEl = null;
					rowMenuRow = null;
				}
			}
			function showRowMenu(row, btn) {
				if (rowMenuEl && rowMenuRow && rowMenuRow.id === row.id) { hideRowMenu(); return; }
				hideRowMenu();
				outlineLock(true);   // 菜单打开 → 锁大纲（划过大纲横杠不弹出）
				rowMenuRow = row;
				rowMenuEl = document.createElement("div");
				Object.assign(rowMenuEl.style, {
					position: "fixed", zIndex: "1100", minWidth: "164px", padding: "2px",
					border: "1px solid var(--dsw-alias-border-inverted)",
					borderRadius: "7px",
					// 2026-10-21 主需求：容器底色与「已归档会话」面板统一（90% 面板色 + 10% 灰），
					// 并加 backdrop 模糊——半透明浮层盖住下层内容时不发虚。
					background: "color-mix(in srgb, color-mix(in srgb, var(--dsw-alias-bg-layer-1) 90%, transparent) 90%, #808080 10%)",
					backdropFilter: "blur(6px)",
					boxShadow: "var(--dsw-shadow-lv3, 0 8px 24px rgba(0,0,0,.35))",
					fontFamily: 'system-ui, "Segoe UI", sans-serif',
					fontSize: "14px", lineHeight: "22px",   // 对齐面板/设置字号（2026-08-27 用户需求）
				});
				// 菜单项：恢复会话（普通色）+ 删除会话（danger 红）
				const mkItem = (text, danger) => {
					const it = document.createElement("div");
					it.textContent = text;
					Object.assign(it.style, {
						display: "flex", alignItems: "center", gap: "6px",
						// 2026-10-21 主需求：行高/内边距/圆角与「已归档会话」列表项一致（32px / 0 8px / 8px）
						height: "32px", padding: "0 8px", borderRadius: "8px",
						cursor: "pointer",
						background: "transparent",
						color: danger ? "var(--dsw-alias-state-danger, #e5484d)" : "var(--dsw-alias-label-primary)",
					});
					it.addEventListener("mouseenter", () => {
						it.style.background = danger
							? "var(--dsw-alias-interactive-bg-hover-danger, var(--dsw-alias-interactive-bg-hover))"
							: "var(--dsw-alias-interactive-bg-hover)";
					});
					it.addEventListener("mouseleave", () => { it.style.background = "transparent"; });
					return it;
				};
				const restore = mkItem("恢复会话", false);
				restore.addEventListener("click", (e) => {
					e.stopPropagation();
					hideRowMenu();
					showRestoreDialog(row);
				});
				const del = mkItem("删除会话", true);
				del.addEventListener("click", (e) => {
					e.stopPropagation();
					hideRowMenu();
					showDeleteDialog(row);
				});
				rowMenuEl.appendChild(restore);
				rowMenuEl.appendChild(del);
				document.body.appendChild(rowMenuEl);
				// 2026-10-21 主需求：放到按钮右侧，菜单顶边与**会话行**顶边对齐。
				// 注意：垂直要对齐的是整行而不是按钮——按钮在行内居中，比行矮，用按钮的 top 会偏低。
				const btnRect = btn.getBoundingClientRect();
				const rowEl = btn.closest('[class*="sessionRow"]') || btn;
				const rowRect = rowEl.getBoundingClientRect();
				const rect = rowMenuEl.getBoundingClientRect();
				const mw = rect.width, mh = rect.height;
				let left = btnRect.right + 4;
				// 2026-10-21 主调：再上移 2px（容器 padding2+border1 之外，视觉仍偏低）
				let top = rowRect.top - 5;
				if (top < 8) top = 8;
				if (top + mh > window.innerHeight - 8) top = window.innerHeight - mh - 8;
				if (left + mw > window.innerWidth - 8) left = window.innerWidth - mw - 8;
				if (left < 8) left = 8;
				rowMenuEl.style.left = left + "px";
				rowMenuEl.style.top = top + "px";
				setTimeout(() => { document.addEventListener("click", hideRowMenu, { once: true }); }, 0);
			}

			// ---- 删除确认对话框（仿 dsh Modal 风格）----
			function showDeleteDialog(row) {
				const overlay = document.createElement("div");
				Object.assign(overlay.style, {
					position: "fixed", inset: "0", zIndex: "1200",
					background: "rgba(0,0,0,.45)",
					display: "flex", alignItems: "center", justifyContent: "center",
				});
				const card = document.createElement("div");
				Object.assign(card.style, {
					width: "360px", maxWidth: "90vw",
					background: "var(--dsw-alias-bg-layer-2)",
					border: "1px solid var(--dsw-alias-border-l2)",
					borderRadius: "12px",
					boxShadow: "var(--dsw-shadow-lv3, 0 16px 48px rgba(0,0,0,.4))",
					padding: "18px",
					color: "var(--dsw-alias-label-primary)",
					fontFamily: 'system-ui, "Segoe UI", sans-serif',
				});
				const title = document.createElement("div");
				title.textContent = "删除会话";
				Object.assign(title.style, { fontSize: "15px", fontWeight: "600", marginBottom: "8px" });
				const desc = document.createElement("div");
				desc.textContent = "将永久删除会话「" + row.title + "」，包括全部对话记录，此操作不可恢复。";
				Object.assign(desc.style, {
					fontSize: "13px", lineHeight: "1.6",
					color: "var(--dsw-alias-label-secondary)", marginBottom: "16px",
				});
				const btns = document.createElement("div");
				Object.assign(btns.style, { display: "flex", justifyContent: "flex-end", gap: "8px" });
				const mkBtn = (text, danger) => {
					const b = document.createElement("button");
					b.textContent = text;
					Object.assign(b.style, {
						padding: "6px 14px", borderRadius: "8px", cursor: "pointer",
						border: "1px solid var(--dsw-alias-border-l2)",
						background: danger ? "var(--dsw-alias-state-danger, #e5484d)" : "var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-1))",
						color: danger ? "#fff" : "var(--dsw-alias-label-primary)",
						fontSize: "13px",
					});
					return b;
				};
				const close = () => overlay.remove();
				const cancel = mkBtn("取消", false);
				const confirmBtn = mkBtn("删除", true);
				cancel.addEventListener("click", close);
				confirmBtn.addEventListener("click", () => {
					close();
					fetch("http://127.0.0.1:3081/api/session-delete", {
						method: "POST", mode: "cors",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ sessionId: row.id }),
					}).then((r) => r.json()).then((j) => {
						if (j.ok) {
							// 本地即时移除（不等 host 推送），2026-08-27 用户需求
							removedIds.add(row.id);
							render();
						} else {
							alert("删除失败：" + (j.error || "未知错误"));
						}
					}).catch(() => alert("删除失败：无法连接终端服务"));
				});
				overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
				btns.appendChild(cancel);
				btns.appendChild(confirmBtn);
				card.appendChild(title);
				card.appendChild(desc);
				card.appendChild(btns);
				overlay.appendChild(card);
				document.body.appendChild(overlay);
			}

			// ---- 恢复归档会话确认（dsh 无取消归档 API，走 3081 改 workspace.json + 重启 web）----
			function showRestoreDialog(row) {
				const overlay = document.createElement("div");
				Object.assign(overlay.style, {
					position: "fixed", inset: "0", zIndex: "1200",
					background: "rgba(0,0,0,.45)",
					display: "flex", alignItems: "center", justifyContent: "center",
				});
				const card = document.createElement("div");
				Object.assign(card.style, {
					width: "360px", maxWidth: "90vw",
					background: "var(--dsw-alias-bg-layer-2)",
					border: "1px solid var(--dsw-alias-border-l2)",
					borderRadius: "12px",
					boxShadow: "var(--dsw-shadow-lv3, 0 16px 48px rgba(0,0,0,.4))",
					padding: "18px",
					color: "var(--dsw-alias-label-primary)",
					fontFamily: 'system-ui, "Segoe UI", sans-serif',
				});
				const title = document.createElement("div");
				title.textContent = "恢复会话";
				Object.assign(title.style, { fontSize: "15px", fontWeight: "600", marginBottom: "8px" });
				const desc = document.createElement("div");
				desc.textContent = "会话「" + row.title + "」已归档，恢复后才能访问。\n恢复后即刻生效：会话回到列表（dsh-archive-sync 插件在进程内同步，无需重启 dsh-web）。";
				Object.assign(desc.style, {
					fontSize: "13px", lineHeight: "1.6",
					color: "var(--dsw-alias-label-secondary)", marginBottom: "16px",
				});
				const btns = document.createElement("div");
				Object.assign(btns.style, { display: "flex", justifyContent: "flex-end", gap: "8px" });
				const mkBtn = (text, primary) => {
					const b = document.createElement("button");
					b.textContent = text;
					Object.assign(b.style, {
						padding: "6px 14px", borderRadius: "8px", cursor: "pointer",
						border: "1px solid var(--dsw-alias-border-l2)",
						background: primary ? "var(--dsw-alias-state-business-primary, #4d6bfe)" : "var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-1))",
						color: primary ? "#fff" : "var(--dsw-alias-label-primary)",
						fontSize: "13px",
					});
					return b;
				};
				const close = () => overlay.remove();
				const cancel = mkBtn("取消", false);
				const confirmBtn = mkBtn("恢复", true);
				cancel.addEventListener("click", close);
				confirmBtn.addEventListener("click", () => {
					confirmBtn.disabled = true;
					confirmBtn.textContent = "恢复中…";
					fetch("http://127.0.0.1:3081/api/session-unarchive", {
						method: "POST", mode: "cors",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ sessionId: row.id }),
					}).then((r) => r.json()).then((j) => {
						if (j.ok) {
							close();
							const tip = document.createElement("div");
							Object.assign(tip.style, {
								position: "fixed", top: "20px", left: "50%", transform: "translateX(-50%)",
								zIndex: "1300", padding: "8px 16px", borderRadius: "8px",
								background: "var(--dsw-alias-bg-layer-2)",
								border: "1px solid var(--dsw-alias-border-l2)",
								boxShadow: "0 4px 16px rgba(0,0,0,.3)",
								color: "var(--dsw-alias-label-primary)", fontSize: "13px",
								fontFamily: 'system-ui, "Segoe UI", sans-serif',
							});
							// 2026-09-10：不再靠重启 dsh-web —— dsh-archive-sync 插件同步内存后，
							// workspaces.list 推送会自动刷新列表（本面板已 subscribe）。
							tip.textContent = "已恢复，会话已回到列表";
							document.body.appendChild(tip);
							setTimeout(() => { try { tip.remove(); } catch (e) {} }, 2600);
						} else {
							alert("恢复失败：" + (j.error || "未知错误"));
							close();
						}
					}).catch(() => {
						alert("恢复失败：无法连接终端服务");
						close();
					});
				});
				overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
				btns.appendChild(cancel);
				btns.appendChild(confirmBtn);
				card.appendChild(title);
				card.appendChild(desc);
				card.appendChild(btns);
				overlay.appendChild(card);
				document.body.appendChild(overlay);
			}
			render();
			// 订阅归档集合与会话数据变化
			try { if (sessions.list && sessions.list.subscribe) sessions.list.subscribe(render); } catch (e) {}
			try { if (workspaces.list && workspaces.list.subscribe) workspaces.list.subscribe(render); } catch (e) {}
			// 已删除会话：目录已删但 dsh 内存还留着（重启才结算），刷新页面后会"复活"。
			// 向终端服务拉一次挂起删除清单，永久过滤掉（2026-09-11 用户需求）。
			fetch("http://127.0.0.1:3081/api/session-pending-deletes")
				.then((r) => r.json())
				.then((j) => {
					if (j && Array.isArray(j.ids) && j.ids.length) {
						j.ids.forEach((id) => removedIds.add(id));
						render();
					}
				})
				.catch(() => {});

			// 挂载锚点：侧边栏底部的「设置」条目
			// 2026-09-28：dsh 0.1.7 起该条目**不是 <button>**（实测为 div/span + 点击事件），
			// 只查 button / role=button 永远找不到它 → 归档面板静默不挂载（连续踩三次）。
			// 现改为：遍历任意标签，用「文本/aria-label ≈ 设置」+「位于左半屏且可见」过滤，
			// 取最靠下的那个（即侧边栏底部的设置条目）。
			function findSettingsBtn() {
				const norm = (s) => (s || "").trim();
				// 2026-10-20：0.2.1 侧栏文案可能变长（如"设置与偏好"/"Settings and preferences"），
				// 原先 10 字符上限会把它们全部过滤掉 → 归档面板静默不挂载。放宽到 24 并补充匹配。
				const isSettings = (s) => {
					const t = norm(s);
					if (!t || t.length > 24) return false;
					return /设置|settings?|偏好|preferences?/i.test(t);
				};
				const cands = document.querySelectorAll('button, [role="button"], a, li, div, span');
				let best = null, bestY = -1;
				const halfW = (window.innerWidth || 1200) * 0.45;
				for (const el of cands) {
					const aria = norm(el.getAttribute("aria-label"));
					const text = norm(el.textContent);
					if (!isSettings(aria) && !isSettings(text)) continue;
					const r = el.getBoundingClientRect();
					if (r.width < 4 || r.height < 4) continue;      // 不可见
					if (r.left > halfW) continue;                   // 必须在左侧（侧边栏内）
					if (r.top > bestY) { bestY = r.top; best = el; } // 取最靠下的
				}
				return best;
			}
			// 2026-10-20：0.2.1 侧栏改版后「设置」锚点飘到了中间（主截图确认）
			// 改为固定挂到**侧栏底部**（主指定位置），用「新会话」按钮反推侧栏左边界与宽度。
			//
			// 2026-11-29 修复（主反馈：打开会话后归档面板跑到主聊天区、压住输入框；新会话页正常）：
			// 旧逻辑按「textContent 包含『新会话』+ 面积最大」找容器。会话页顶部标题栏
			// （如「讨论 rime-llm 新会话 · 标准模式」）同样含「新会话」，且容器宽度 = 整个主区，
			// 面积稳压侧栏按钮 → 面板被按主区标题宽度摆放（实测 left=296 / width=1002）。
			// 现在改为：① 优先直接定位侧栏列容器；② 「新会话」按钮只接受**文本完全相等**
			// 且整块落在侧栏列内；③ 二者都找不到才放弃（宁可不显示，也不跑到主区去）。
			function findSidebarCol() {
				let best = null;
				for (const el of document.querySelectorAll('[class*="sidebarCol"], aside, [class*="sidebar"]')) {
					const r = el.getBoundingClientRect();
					if (r.width < 120 || r.height < 200) continue;
					if (r.left > window.innerWidth * 0.35) continue;    // 必须在左半屏
					if (r.width > window.innerWidth * 0.5) continue;    // 排除包住整页的外层
					if (!best || r.width * r.height > best.width * best.height) best = r;
				}
				return best;
			}
			function findNewSessionBtn(colRect) {
				const rightLimit = colRect ? colRect.right + 2 : window.innerWidth * 0.35;
				let best = null;
				for (const el of document.querySelectorAll('button, [role="button"], a')) {
					const aria = (el.getAttribute("aria-label") || "").trim();
					const t = (el.textContent || "").trim();
					// 严格等值：会话标题「…新会话…」不会命中
					const exact =
						/^(新会话|新建会话|New session)$/i.test(t) ||
						/^(新会话|新建会话|New session)$/i.test(aria);
					if (!exact) continue;
					const r = el.getBoundingClientRect();
					if (r.width < 80 || r.height < 20) continue;
					if (r.right > rightLimit) continue;                 // 必须整块落在侧栏内
					if (!best || r.width * r.height > best.width * best.height) best = r;
				}
				return best;
			}
			function findSidebarBox() {
				const col = findSidebarCol();
				const btn = findNewSessionBtn(col);
				if (btn) return { left: btn.left, width: btn.width };
				if (col) return { left: col.left + 12, width: Math.max(120, col.width - 24) };
				return null;
			}
			// 2026-10-20：主指定用左下角账号头像定位——头像就是原「设置」条目所在位置，
			// 归档面板贴在它上方即可恢复旧观感。
			// 2026-11-29：头像必须落在侧栏内，避免误取主区头像导致面板位置跳变。
			function findAvatarBox(ref) {
				let best = null;
				for (const el of document.querySelectorAll('img, [class*="avatar"], [class*="userBtn"], [class*="profile"], [class*="account"]')) {
					const r = el.getBoundingClientRect();
					if (r.width < 16 || r.height < 16 || r.width > 96) continue;
					if (r.left > window.innerWidth * 0.35) continue;   // 必须在左半屏
					if (ref && (r.left < ref.left - 8 || r.left > ref.left + ref.width)) continue; // 必须在侧栏内
					if (r.top < window.innerHeight * 0.55) continue;   // 必须在底部区域
					if (!best || r.top > (best.top || 0)) best = r;
				}
				return best;
			}
			function mount() {
				if (root.isConnected) return true;
				// ⚠️ 铁律：本函数**绝不 remove 已插入节点**（会与 MutationObserver 形成死循环）
				if (root.parentElement !== document.body) document.body.appendChild(root);
				root.style.position = "fixed";
				root.style.zIndex = "900";
				// 2026-11-29：侧栏折叠/拖拽宽度只改样式、不触发 childList，用 ResizeObserver
				// 事件驱动地重算位置（不轮询），并覆盖 CSS 过渡的情况。
				let placeScheduled = false;
				const schedulePlace = () => {
					if (placeScheduled) return;
					placeScheduled = true;
					requestAnimationFrame(() => { placeScheduled = false; place(); });
				};
				let placeRo = null, placeRoEl = null;
				const watchSidebarResize = (el) => {
					if (!el || (placeRoEl === el && placeRo)) return;
					try { if (placeRo) placeRo.disconnect(); } catch (e) {}
					placeRo = null;
					placeRoEl = el;
					try {
						placeRo = new ResizeObserver(() => schedulePlace());
						placeRo.observe(el);
					} catch (e) { placeRo = null; }
				};
				const place = () => {
					const ref = findSidebarBox();
					if (!ref) {
						if (!mount.warned) {
							mount.warned = true;
							console.warn("[dsh-term-panels] 归档面板未挂载：没找到侧栏容器");
						}
						root.style.display = "none";
						return;
					}
					root.style.display = "";
					try { watchSidebarResize(document.querySelector('[class*="sidebarCol"]')); } catch (e) {}
					root.style.left = Math.round(ref.left) + "px";
					root.style.width = Math.round(ref.width) + "px";
					// 2026-10-20：跟随左下角账号头像——贴在头像上方 8px（恢复旧「设置」锚点观感）
					const avatar = findAvatarBox(ref);
					const bottomPx = avatar
						? Math.max(8, Math.round(window.innerHeight - avatar.top + 8))
						: 72;
					root.style.bottom = bottomPx + "px";
					// 2026-10-21 主需求：面板高度随内容撑开，只有顶到屏幕顶部附近才滚动。
					// 可用高度 = 视口高度 - 底部偏移(贴着头像) - 顶部留白 20px
					root.style.maxHeight = Math.max(160, window.innerHeight - bottomPx - 20) + "px";
					root.style.overflow = "auto";
				};
				place();
				if (!mount.listening) {
					mount.listening = true;
					try { window.addEventListener("resize", place); } catch (e) {}
					// 2026-10-21 主定：不用轮询。侧栏 DOM 变化时重算位置（rAF 合并同一帧）
					// schedulePlace 已在上方 place 旁边定义（ResizeObserver 共用）
					try {
						const placeMo = new MutationObserver(() => schedulePlace());
						placeMo.observe(document.body, { childList: true, subtree: true });
					} catch (e) {}
				}
				return true;
			}
			// 兜底：React 重渲染可能移除区块，观察并重插
			try {
				const mo = new MutationObserver(() => { if (!root.isConnected) mount(); });
				mo.observe(document.body, { childList: true, subtree: true });
			} catch (e) {}
			// 等待侧边栏渲染完成后挂载（重试 9 秒）
			let tries = 0;
			const timer = setInterval(() => {
				tries += 1;
				if (mount() || tries > 30) clearInterval(timer);
			}, 300);

			// 设置面板打开时锁大纲（dsh 设置菜单在左侧弹出，鼠标划过大纲横杠会误展开遮挡；2026-08-27 用户需求）
			let settingsWasOpen = false;
			setInterval(() => {
				const isOpen = !!document.querySelector('[role="dialog"][aria-modal="true"], [role="dialog"][aria-hidden="false"], [role="dialog"]');
				if (isOpen && !settingsWasOpen) { settingsWasOpen = true; outlineLock(true); }
				else if (!isOpen && settingsWasOpen) { settingsWasOpen = false; outlineLock(false); }
			}, 500);
		}

		// ---------- Token HUD（常驻右上角） ----------
		function buildHud() {
			const root = document.createElement("div");
			root.id = HUD_ID;
			Object.assign(root.style, {
				position: "fixed", top: "80px", right: "5px", zIndex: "99992",
				width: "180px", minWidth: "180px", boxSizing: "border-box",   // 2026-09-05 调整：160→170
				padding: "10px 12px",
				background: "color-mix(in srgb, var(--dsw-alias-bg-layer-2) 30%, transparent)",
				border: "1px solid var(--dsw-alias-border-l2)",
				borderRadius: "10px",
				boxShadow: "0 4px 16px rgba(0,0,0,.22)",
				backdropFilter: "blur(4px)",
				color: "var(--dsw-alias-label-primary)",
				// 2026-10-20：界面字体设置移除后，HUD 固定用霞鹜文楷等宽 + 加粗（主指定试效果）
				fontFamily: '"LXGW WenKai", "霞鹜文楷", sans-serif',
				fontWeight: "600",
				fontSize: "13px", lineHeight: "1.6",
				cursor: "move", userSelect: "none",
			});
			const title = document.createElement("div");
			Object.assign(title.style, {
				fontFamily: '"LXGW WenKai", "霞鹜文楷", sans-serif',
				// 2026-10-20 主定：标题 600 字重 + primary 色 + 14px
				fontWeight: "600", fontSize: "14px",
				color: "var(--dsw-alias-label-primary)",
				textAlign: "center",   // 2026-10-20 主需求：标题居中
				marginBottom: "4px",
			});
			title.textContent = "Token · 今日";
			const grid = document.createElement("div");
			grid.id = HUD_ID + "-grid";
			root.appendChild(title);
			root.appendChild(grid);
			// 整框拖动
			let dragging = false, offX = 0, offY = 0;
			root.addEventListener("mousedown", (e) => {
				dragging = true;
				offX = e.clientX - root.offsetLeft;
				offY = e.clientY - root.offsetTop;
				root.style.right = "auto";
				e.preventDefault();
			});
			document.addEventListener("mousemove", (e) => {
				if (!dragging) return;
				root.style.left = (e.clientX - offX) + "px";
				root.style.top = (e.clientY - offY) + "px";
			});
			document.addEventListener("mouseup", () => { dragging = false; });
			return { root, grid };
		}
		function renderHud(hud, state) {
			hud.grid.textContent = "";
			// 三列：名称 | 数据 | 金额（定稿 2026-08-17）
			// 列布局用 CSS grid（grid 容器已设 grid-template-columns: 1fr auto auto）
			const row = (label, value, cost, valueColor, costColor) => {
				const d = document.createElement("div");
				// 2026-09-05 试调定稿：grid 列宽对齐——label 列宽取最长行、value 列随之对齐（上下对齐），金额列右贴
				Object.assign(d.style, {
					display: "grid",
					gridTemplateColumns: "50px auto 1fr",   // 2026-09-05 label 列固定 42px：各行数字起点统一
					columnGap: "6px",
					alignItems: "baseline",
				});
				const l = document.createElement("span");
				// 2026-10-20 主定：标签 primary 色 + 600 字重
				l.style.color = "var(--dsw-alias-label-primary)";
				l.style.fontWeight = "600";
				l.style.whiteSpace = "nowrap";
				l.textContent = label;
				const v = document.createElement("span");
				v.style.fontFamily = '"LXGW WenKai", "霞鹜文楷", sans-serif';   // 2026-10-20 主需求：HUD 文字统一霞鹜文楷
				v.style.color = valueColor || "var(--dsw-alias-label-primary)";   // 2026-10-20 主定：数字用最显眼的一级色
				v.style.textAlign = "left";   // 2026-09-05 数字列左对齐：起点统一成一线
				v.style.transform = "translateX(5px)";   // 2026-10-20 主需求：中间列右移 5px
				v.style.fontWeight = "500";              // 2026-10-20 主定：数字字重降一格
				v.style.whiteSpace = "nowrap";
				v.textContent = value;
				const c = document.createElement("span");
				c.style.fontFamily = '"LXGW WenKai", "霞鹜文楷", sans-serif';   // 2026-10-20 主需求：HUD 文字统一霞鹜文楷
				c.style.color = costColor || "var(--dsw-alias-label-primary)";   // 2026-10-20 主定：数字用最显眼的一级色
				c.style.fontWeight = "500";              // 2026-10-20 主定：金额字重降一格
				c.style.textAlign = "right";
				c.style.whiteSpace = "nowrap";
				c.textContent = cost;
				d.appendChild(l);
				d.appendChild(v);
				d.appendChild(c);
				return d;
			};
			// 六项：输入(命中) / 输入(未命中) / 输出 / 命中率 / 今日消耗 / 余额（2026-10-20 命中率与输出互换）
			// 平台接口：inputHit/inputMiss 官方拆分，金额按类型官方精确值；
			// 回落本地日志时命中=cacheRead，未命中=input-cacheRead，无金额
			const hitTotal = state.inputHit !== undefined ? state.inputHit + state.inputMiss : state.input + state.cacheRead;
			const hit = state.inputHit !== undefined ? state.inputHit : state.cacheRead;
			// 2026-10-17 主定：命中率保留一位小数（99.5% 而不是 99%）
			const hitRate = hitTotal > 0 ? (hit / hitTotal * 100).toFixed(1) : "0.0";
			const money = (n) => (n !== undefined && n !== null ? "¥" + Number(n).toFixed(1) : "—");
			hud.grid.appendChild(row("命中", fmt(hit), money(state.inputHitCost)));
			hud.grid.appendChild(row("未命中", fmt(hitTotal - hit), money(state.inputMissCost)));
			hud.grid.appendChild(row("输出", fmt(state.output), money(state.outputCost)));   // 2026-10-20 主需求：输出上移
			hud.grid.appendChild(row("命中率", hitRate + "%", "—"));                         // 2026-10-20 主需求：命中率下移
			// 高峰/空闲状态：DeepSeek 峰谷定价（官网：工作日高峰=北京时间 9:00-12:00、14:00-18:00，
			// 其余为空闲；2026-09-01 调价后周末全天为优惠/空闲时段），高峰红色显示（2026-08-19/09-01 要求）
			const peak = isDeepSeekPeak();
			// 2026-10-20 主需求：空闲用浅蓝色，高峰保持红色
			hud.grid.appendChild(row("花费", peak ? "高峰" : "空闲", state.cost !== null ? "¥" + state.cost.toFixed(1) : "—", peak ? "#f85149" : "#2f7ae5"));
			// 余额 < 5 元红色警示（2026-08-19 要求）
			const bal = state.balance !== null ? parseFloat(state.balance) : null;
			hud.grid.appendChild(row("余额", "—", bal !== null ? "¥" + Number(bal).toFixed(1) : "…", undefined, bal !== null && bal < 5 ? "#f85149" : undefined));
		}
		function fmt(n) {
			if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
			if (n >= 1e3) return (n / 1e3).toFixed(1) + "k";
			return String(n);
		}

		// DeepSeek 峰谷定价判定（官网 api-docs.deepseek.com/zh-cn/quick_start/pricing 原文）：
		// "高峰时段为北京时间 9:00 - 12:00、14:00 - 18:00（其余为空闲时段）"
		// 2026-09-01 调价：周末全天为优惠/空闲时段（确认）。
		// 按北京时间（UTC+8，不依赖本机时区），高峰红色显示。
		function isDeepSeekPeak() {
			const bj = new Date(Date.now() + 8 * 3600 * 1000);
			const day = bj.getUTCDay();   // 北京时间星期：0=周日 6=周六
			if (day === 0 || day === 6) return false;   // 周末全天空闲（优惠价）
			const minutes = bj.getUTCHours() * 60 + bj.getUTCMinutes();
			return (minutes >= 9 * 60 && minutes < 12 * 60) || (minutes >= 14 * 60 && minutes < 18 * 60);
		}

		// ---------- 今日词元：平台用量接口优先，失败回落本地会话聚合 ----------
		function fetchUsage(hud, state) {
			fetch("http://127.0.0.1:3081/api/platform-usage", { mode: "cors" })
				.then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
				.then((data) => {
					if (data && typeof data.inputHit === "number") {
						state.inputHit = data.inputHit;
						state.inputHitCost = data.inputHitCost;
						state.inputMiss = data.inputMiss;
						state.inputMissCost = data.inputMissCost;
						state.output = data.output;
						state.outputCost = data.outputCost;
						state.cost = data.cost;
						state.costCurrency = data.costCurrency || "CNY";
					}
				})
				.catch(() => fetchTodayUsage(hud, state))  // 平台不可用 → 回落会话日志
				.finally(() => renderHud(hud, state));
		}
		function fetchTodayUsage(hud, state) {
			fetch("http://127.0.0.1:3081/api/today-usage", { mode: "cors" })
				.then((r) => r.json())
				.then((data) => {
					if (data && typeof data.input === "number") {
						// 回落模式：未命中 = 总输入 - 命中（近似）；无今日消耗与分项金额
						state.inputHit = undefined;   // 标记回落，命中率用 cacheRead 口径
						state.inputHitCost = undefined;
						state.inputMissCost = undefined;
						state.outputCost = undefined;
						state.input = data.input;
						state.output = data.output;
						state.cacheRead = data.cacheRead;
						state.cost = null;
					}
				})
				.catch(() => {})
				.finally(() => renderHud(hud, state));
		}

		// ---------- 余额（经 3081 代理；fetch 失败静默） ----------
		function refreshBalance(hud, state) {
			fetch(BALANCE_URL, { mode: "cors" })
				.then((r) => r.json())
				.then((data) => {
					const info = data && data.balance_infos && data.balance_infos[0];
					if (info && info.total_balance !== undefined) {
						state.balance = String(info.total_balance);
					}
				})
				.catch(() => {})
				.finally(() => renderHud(hud, state));
		}

				// ========== 右缘消息大纲条（当前会话我的消息，hover 展开） ==========
		// 2026-08-17 定稿（单元素设计，v1 基底）：横杠即面板——平时一列细横杠
		// （每条=我的一条消息），hover 同一元素展开为完整大纲（横杠+行号+文本同一行，
		// 天然垂直对齐）；位置：对话区滚动容器左内缘+4；最多显示 10 条（最近 10 条，
		// 最新在下），多于 10 条展开时 box 内滚动条上下查找；
		// 颜色：默认灰、鼠标划过整行变黑（横杠+文字）、点击行→横杠+文字变蓝并瞬间定位；
		// 字体 14px；数据源 sessions.binding(id).session 快照（订阅驱动，不轮询不重建）；
		// DOM 定位：data-chat-flow-kind="user" 第 n 行 = 第 n 条我的消息（dsh 渲染契约）。
		const OUTLINE_RAIL_ID = "dsh-msg-outline-rail";
		const OUTLINE_FLASH = "dsh-msg-outline-flash";

		function buildMessageOutline(ctx) {
			const sessions = ctx.sessions || (ctx.get ? ctx.get("sessions") : undefined);
			if (!sessions) return;
			if (document.getElementById(OUTLINE_RAIL_ID)) return; // 已注入

			// ---- 单元素：横杠列 = 大纲面板（hover 同一元素展开） ----
			const box = document.createElement("div");
			box.id = OUTLINE_RAIL_ID;
			Object.assign(box.style, {
				position: "fixed", right: "0", top: "50%",
				transform: "translateY(-50%)", zIndex: "1000",   // 2026-08-27：降到菜单(1100)/对话框(1200)之下，菜单可覆盖大纲
				display: "flex", flexDirection: "column", gap: "0",
				padding: "6px", borderRadius: "10px",
				background: "transparent", border: "1px solid transparent",
				cursor: "pointer",
				transition: "background .15s ease, border-color .15s ease",
				maxHeight: "260px", overflowY: "auto",
				fontSize: "14px",
				visibility: "hidden", // 定位到对话区左内缘前不显示
			});

			// ---- 状态（2026-09-05 数据层：host turnOutline 投影全量优先 + DOM 扫描兜底。
			//      新版 dsh 0.1.2-rc.1 移除 session.getSnapshot() 快照 API、对话区改
			//      懒加载窗口（DOM 只含尾部页）——全量大纲只能读 host 投影
			//      projections.get("turnOutline")（每轮一条，全量不受窗口限制）。----
			let sessionId = null;
			let binding = null;          // 新版 sessions.binding(id).session：projections/loadOlder()/hasMore
			let projectionUnsub = null;  // 投影订阅退订（会话切换释放）
			let projTimer = null;        // 投影变更防抖
			let outlineMode = "dom";     // "outline"=turnOutline 投影（每轮一条）| "dom"=DOM 扫描兜底
			let userMsgs = [];           // [{text, turn?, key?}]（大纲条目：投影=轮，兜底=我的消息行）
			let activeIdx = -1;          // 当前点击/选中的消息下标（-1=无，横杠+文字变蓝）
			let rows = [];               // {row, bar, num, txt, idx} 行引用（颜色状态更新用）
			let expanded = false;        // 是否展开（平时只显示横杠，hover 展开显示行号+文本）
			let keyMap = {};             // 官方锚点 key → DOM 行元素（数据/DOM 变化时重建）
			let rowObserver = null;      // 对话区 DOM 观察（新消息/分页/compaction 驱动重扫）
			let observedRoot = null;     // 当前观察的对话区根（根被重建时重挂观察）
			let pendingTarget = null;    // 懒加载定位目标（{turn}|{key}）：等"加载更早"把目标加载进 DOM
			let lastLoadClick = 0;       // 触发"加载更早"节流
			let pendingTimer = null;     // 定位超时保护
			let rebuildTimer = null;     // DOM 变化防抖计时

			function currentSessionId() {
				const snap = sessions.list && sessions.list.getSnapshot ? sessions.list.getSnapshot() : null;
				return snap && snap.current !== undefined ? snap.current : null;
			}

			function boundSession() {
				try { return binding && binding.session ? binding.session : null; }
				catch (e) { return null; }
			}

			function rebind() {
				const sid = currentSessionId();
				if (sid === sessionId) return;   // 会话未切换：变更由投影订阅/DOM 观察驱动
				// 会话切换：退订旧投影订阅，重新绑定新会话
				if (projectionUnsub) { try { projectionUnsub(); } catch (e) {} projectionUnsub = null; }
				sessionId = sid;
				binding = null;
				if (sid !== null) {
					try { binding = sessions.binding(sid); } catch (e) { binding = null; }
				}
				userMsgs = [];
				rows = [];
				renderRows();
				// 订阅 host 投影：turnOutline 等推送即刷新大纲（新轮次/历史补齐都会推）
				const bs = boundSession();
				const proj = bs && bs.projections ? bs.projections : null;
				if (proj && typeof proj.subscribeAny === "function") {
					try {
						projectionUnsub = proj.subscribeAny(() => {
							clearTimeout(projTimer);
							projTimer = setTimeout(syncOutline, 80);
						});
					} catch (e) {}
				}
				// 新会话数据异步就绪 → 延迟多次同步兜底
				setTimeout(syncOutline, 120);
				setTimeout(syncOutline, 500);
				setTimeout(syncOutline, 1500);
			}

			// 读 host turnOutline 投影（每轮一条：{turn, seq, prompt, response}，全量升序）
			function readProjectionOutline() {
				const bs = boundSession();
				const proj = bs && bs.projections ? bs.projections : null;
				if (!proj) return null;
				try {
					const v = proj.get("turnOutline");
					if (Array.isArray(v) && v.length) return v;
				} catch (e) {}
				return null;
			}
			// ---- 大纲同步入口：host 全量投影优先（不受懒加载窗口限制）；
			//      投影缺失（旧版/未推送）→ DOM 扫描兜底。 ----
			function syncOutline() {
				const outline = readProjectionOutline();
				if (outline) {
					const next = [];
					for (const t of outline) {
						if (typeof t.prompt !== "string" || !t.prompt) continue;
						next.push({ text: t.prompt, turn: t.turn, seq: t.seq });
					}
					applyMsgList(next, "outline");
				} else {
					domScan();
				}
			}
			// 整体替换大纲列表（按 turn/key 序比对，变了才重建行）
			function applyMsgList(next, mode) {
				const keyOf = (m) => (mode === "outline" ? m.turn : m.key);
				let changed = next.length !== userMsgs.length;
				if (!changed) {
					for (let i = 0; i < next.length; i++) {
						if (keyOf(next[i]) !== keyOf(userMsgs[i])) { changed = true; break; }
					}
				}
				if (changed) {
					userMsgs = next;
					outlineMode = mode;
					renderRows();
				}
				afterSync();
			}
			function afterSync() {
				const root = findChatRoot();
				if (root) rebuildKeyMap(root);
				const bs = boundSession();
				numHiddenByLoad = !!(bs && bs.hasMore);   // 加载历史期间隐藏行号（序号前移会跳）
				updateExpanded(expanded);
				checkPending();
			}
			// 点击跳转目标检查：加载出来→立即定位；没加载→继续触发"加载更早"
			function checkPending() {
				if (!pendingTarget) return;
				const el = findTargetEl(pendingTarget);
				if (el) {
					pendingTarget = null;
					clearTimeout(pendingTimer);
					if (el) jumpTo(el);
				} else {
					maybeLoadOlder();
				}
			}
			// 定位目标 DOM 行：outline 模式按轮号 data-chat-turn；DOM 兜底按官方 key 锚点
			function findTargetEl(m) {
				const root = findChatRoot();
				if (!root) return null;
				if (m.turn != null) {
					return root.querySelector('[data-chat-turn="' + m.turn + '"]');
				}
				return m.key ? (keyMap[m.key] || null) : null;
			}
			// ---- DOM 扫描（兜底模式：投影不可用时收集已加载窗口内我的消息行；
			//      key=官方 data-chat-anchor-key，文档序=时间序，文本行内提取）----
			function domScan() {
				const root = findChatRoot();
				if (!root) return;
				const next = [];
				const seen = new Set();
				const els = root.querySelectorAll('[data-chat-anchor-key]');
				for (const el of els) {
					const k = el.getAttribute("data-chat-anchor-key");
					if (!k || seen.has(k)) continue;
					const kind = el.getAttribute("data-chat-flow-kind");
					if (kind !== "user" && kind !== "steering") continue;
					seen.add(k);
					next.push({ text: rowTextOf(el), key: k });
				}
				applyMsgList(next, "dom");
			}

			// 从 DOM 消息行提取文本（排除按钮/图标/aria-hidden 操作区/时间等 UI 噪音）
			function rowTextOf(el) {
				if (!el) return "";
				try {
					const parts = [];
					const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
					let n;
					while ((n = walker.nextNode())) {
						const p = n.parentElement;
						if (!p || !p.closest) continue;
						if (p.closest('button,svg,[aria-hidden="true"],time,style,script')) continue;
						const v = (n.textContent || "").trim();
						if (v) parts.push(v);
					}
					return parts.join(" ").replace(/\s+/g, " ").trim().slice(0, 160);
				} catch (e) {
					return (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 160);
				}
			}

			// key → DOM 行索引：key 是官方锚点（data-chat-anchor-key），直接按属性查 DOM 行，
			// 零文本匹配、零数量对齐、零顺序假设——最可靠。
			function rebuildKeyMap(root) {
				keyMap = {};
				const r = root || findChatRoot();
				if (!r) return;
				for (const e of r.querySelectorAll('[data-chat-anchor-key]')) {
					const k = e.getAttribute("data-chat-anchor-key");
					if (k) keyMap[k] = e;
				}
			}
			// 触发对话区"加载更早"（懒加载历史）：优先走新版 binding.session.loadOlder()
			//（编程式分页，同官方 ChatView 按钮机制），节流防止连点。
			function maybeLoadOlder() {
				const bs = boundSession();
				const root = findChatRoot();
				const now = Date.now();
				if (now - lastLoadClick < 700) return;
				if (bs && typeof bs.loadOlder === "function" && bs.hasMore && !bs.loadingOlder) {
					lastLoadClick = now;
					try { bs.loadOlder().catch(() => {}); } catch (e) {}
					return;
				}
				// 兜底：模拟点击官方"加载更早"按钮
				if (!root) return;
				const btn = root.querySelector('button[type="button"]');
				if (!btn || btn.disabled) return;
				const label = (btn.textContent || "").trim();
				if (label !== "加载更早" && label !== "Load earlier") return;
				lastLoadClick = now;
				btn.click();
			}
			// 监听对话区 DOM 变化（新消息渲染 / 分页加载历史 / compaction 重建）：
			// 变化即防抖重扫，保证横杠/索引始终最新。对话区根被重建（会话切换/布局）
			// 时自动断开重挂。
			function ensureRowObserver() {
				const root = findChatRoot();
				if (!root) return;
				if (rowObserver && observedRoot === root) return;
				if (rowObserver) { try { rowObserver.disconnect(); } catch (e) {} rowObserver = null; }
				observedRoot = root;
				rowObserver = new MutationObserver(() => {
					clearTimeout(rebuildTimer);
					rebuildTimer = setTimeout(syncOutline, 120);
				});
				rowObserver.observe(root, { childList: true, subtree: true });
			}
			// 占位条不算记录、点击不定位。
			function renderRows() {
				while (box.children.length) box.removeChild(box.lastChild);
				rows = [];
				if (!userMsgs.length) {
					const ph = document.createElement("div");
					ph.style.cssText = "flex:none;width:14px;height:2px;border-radius:1px;background:var(--dsw-alias-border-l3);opacity:.5;margin:0 4px";
					ph.title = "我的消息（等待新消息…）";
					box.appendChild(ph);
					updateExpanded(expanded);
					return;
				}
				userMsgs.forEach((m, i) => {
					const r = buildRow(m, i);
					box.appendChild(r.row);
					rows.push(r);
				});
				updateExpanded(expanded);
				applyActive();
			}

			// 构建一行：横杠 + 行号 + 文本（同一行垂直对齐；hover 整行变黑，点击变蓝）
			// m = { text, key }；key 是官方锚点（data-chat-anchor-key），点击用 key 定位。
			function buildRow(m, idx) {
				const text = m && m.text ? m.text : String(m || "");
				const key = m && m.key;
				const row = document.createElement("div");
				row.style.cssText = "display:flex;align-items:center;gap:8px;min-height:20px;padding:3px 4px;border-radius:6px;cursor:pointer;transition:background .12s ease";
				if (key) row.dataset.msgKey = key;
				const bar = document.createElement("div");
				bar.style.cssText = "flex:none;width:14px;height:2px;border-radius:1px;background:var(--dsw-alias-border-l3);transition:background .12s ease";
				const num = document.createElement("span");
				num.style.cssText = "flex:none;font-family:Consolas,monospace;font-size:12px;min-width:22px;text-align:right;color:var(--dsw-alias-label-tertiary);display:none";
				num.textContent = String(idx + 1);
				const txt = document.createElement("span");
				txt.style.cssText = "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:none;color:var(--dsw-alias-label-secondary);font-size:14px";
				const short = text.length > 60 ? text.slice(0, 60) + "…" : text;
				txt.textContent = short;
				row.appendChild(bar);
				row.appendChild(num);
				row.appendChild(txt);
				// hover：整行变黑（横杠+文字）+ 更暗的行背景（15%，2026-08-17 定稿）
				row.addEventListener("mouseenter", () => {
					row.style.background = "color-mix(in srgb, var(--dsw-alias-label-primary) 15%, transparent)";
					bar.style.background = "var(--dsw-alias-label-primary)";
					num.style.color = "var(--dsw-alias-label-primary)";
					txt.style.color = "var(--dsw-alias-label-primary)";
				});
				row.addEventListener("mouseleave", () => {
					row.style.background = "transparent";
					applyActive();
				});
				row.addEventListener("click", () => scrollToMessage(idx));
				return { row, bar, num, txt, idx };
			}

			// 颜色状态：点击选中 = 蓝（横杠+文字），其余 = 灰
			function applyActive() {
				for (const r of rows) {
					const on = r.idx === activeIdx;
					r.bar.style.background = on
						? "var(--dsw-alias-state-business-primary)"   // 点击选中 = 蓝
						: "var(--dsw-alias-border-l3)";               // 默认 = 灰
					r.num.style.color = on
						? "var(--dsw-alias-state-business-primary)"
						: "var(--dsw-alias-label-tertiary)";
					r.txt.style.color = on
						? "var(--dsw-alias-state-business-primary)"
						: "var(--dsw-alias-label-secondary)";
				}
			}

			// ---- hover 展开 / 收起（同一元素：横杠列 ↔ 完整大纲；只切样式不重建） ----
			// 收起：只显示横杠（行号/文字隐藏）；展开：bar+num+txt 全显示。
			// 用 mouseover/mouseout 冒泡（子元素都触发，热区可靠），收起态 min-width 保证可 hover。
			// num 显隐 = 展开 && 非"加载历史中"（加载时隐藏行号，完成再显示）
			let numHiddenByLoad = false;
			let savedScrollTop = null;   // 收起（鼠标离开）时的面板滚动位置，重新展开时原样还原
			let collapsedWin = null;     // 收起时的可见行窗口（展开面板当前视口），收起态按它显示 10 条
			// 捕获当前可见行窗口：以吸附到行边界的起点开始，恰好 10 条（与展开视口严格对应）
			function captureVisibleWindow() {
				if (!rows.length) return null;
				const rowH = rows[0].row.offsetHeight || 26;
				const start = Math.max(0, Math.min(rows.length - 1, Math.round(box.scrollTop / rowH)));
				const end = Math.min(rows.length - 1, start + 9);
				return { start, end, rowH };
			}
			function updateExpanded(on) {
				const wasExpanded = expanded;
				if (expanded && !on) {
					// 离开前记住：面板滚动位置 + 当前可见行窗口（收起态显示这 10 条，蓝条停在激活消息槽位）
					savedScrollTop = box.scrollTop;
					collapsedWin = captureVisibleWindow();
				}
				expanded = on;
				box.style.background = on
					? "color-mix(in srgb, var(--dsw-alias-bg-layer-2) 96%, transparent)"
					: "transparent";
				box.style.borderColor = on ? "var(--dsw-alias-border-l2)" : "transparent";
				box.style.boxShadow = on ? "0 8px 24px rgba(0,0,0,.25)" : "none";
				box.style.backdropFilter = on ? "blur(8px)" : "none";
				box.style.width = on ? "320px" : "auto";
				box.style.minWidth = on ? "" : "30px";   // 收起态保证可 hover 热区
				box.style.overflowY = on ? "auto" : "hidden";   // 收起态无滚动条
				box.style.maxHeight = on ? "260px" : "";   // 收起态按内容自适应（10 条完整显示）
				// 收起态 = 展开面板当前视口的 10 条窗口（从未展开过则默认最近 10 条）；
				// 蓝条停在激活消息在窗口内的槽位（applyActive 上色）；展开态 = 全部行
				const winStart = collapsedWin ? collapsedWin.start : Math.max(0, userMsgs.length - 10);
				const winEnd = collapsedWin ? collapsedWin.end : userMsgs.length - 1;
				for (const r of rows) {
					const inWin = r.idx >= winStart && r.idx <= winEnd;
					r.row.style.display = (on || inWin) ? "flex" : "none";
					r.num.style.display = (on && !numHiddenByLoad) ? "" : "none";
					r.txt.style.display = on ? "" : "none";
				}
				// 只在"收起→展开"的瞬间还原上次离开时的滚动位置（不居中、不跳底部），
				// 并吸附到行边界（与 captureVisibleWindow 同一取整规则）——收起/展开的横杠严格对齐，不差半格
				if (on && !wasExpanded) {
					requestAnimationFrame(() => {
						requestAnimationFrame(() => {
							const rowH = collapsedWin ? collapsedWin.rowH : (rows.length ? rows[0].row.offsetHeight : 26);
							const target = savedScrollTop != null ? savedScrollTop : box.scrollHeight;
							box.scrollTop = Math.round(target / rowH) * rowH;
						});
					});
				}
			}
			box.addEventListener("mouseover", () => {
				// 菜单/设置面板打开时锁大纲，避免划过大纲横杠弹出遮挡操作（2026-08-27 用户需求）
				if (window.__dshOutlineLock) return;
				updateExpanded(true);
			});
			box.addEventListener("mouseout", (e) => {
				if (!box.contains(e.relatedTarget)) updateExpanded(false);
			});

			// ---- 位置：对话区滚动容器右内缘+4（resize 时更新，不轮询） ----
			function placeOutline() {
				const root = findChatRoot();
				if (!root) return;
				const container = findScrollContainer(root) || root;
				try {
					const r = container.getBoundingClientRect();
					if (r.width > 0) {
						box.style.right = Math.max(0, window.innerWidth - r.right + 4) + "px";
						box.style.left = "auto";
						box.style.visibility = "visible";
					}
				} catch (e) {}
			}

			// ---- DOM 定位（data-chat-flow-kind="user" 第 n 行 = 第 n 条我的消息） ----
			// 2026-09-05 兼容 dsh 0.1.2-rc.1：新版 UI 把对话区滚动容器改为
			// [data-conversation-scroll]（旧 [data-slot="conversation"] 已移除），
			// 双选择器兼容新旧版；消息行锚点 data-chat-anchor-key 两版均保留。
			function findChatRoot() {
				return document.querySelector('[data-slot="conversation"]')
					|| document.querySelector('[data-conversation-scroll]');
			}
			function findScrollContainer(root) {
				const first = root.querySelector("[data-chat-flow-kind]");
				let cur = first ? first.parentElement : null;
				while (cur && cur !== document.body) {
					const s = getComputedStyle(cur);
					if (cur.scrollHeight > cur.clientHeight && /(auto|scroll|overlay)/.test(s.overflowY)) return cur;
					cur = cur.parentElement;
				}
				return null;
			}
			function scrollToMessage(userIndex) {
				activeIdx = userIndex;
				applyActive();
				const m = userMsgs[userIndex];
				if (!m) return;
				// 目标定位：outline 模式按轮号 data-chat-turn，DOM 兜底按官方 key 锚点
				const el = findTargetEl(m);
				if (el) { jumpTo(el); return; }
				// 目标不在 DOM（历史懒加载未载入）：设 pendingTarget，触发"加载更早"循环
				// 直到目标出现（syncOutline/afterSync 检查续推），20s 超时放弃
				pendingTarget = m;
				clearTimeout(pendingTimer);
				pendingTimer = setTimeout(() => { pendingTarget = null; }, 20000);
				maybeLoadOlder();
			}

			// 滚动到目标消息行（瞬间定位 + 黄色闪烁）
			function jumpTo(el) {
				if (!el) return;
				const root = findChatRoot();
				const container = root ? findScrollContainer(root) : null;
				if (container) {
					const cr = container.getBoundingClientRect();
					const tr = el.getBoundingClientRect();
					container.scrollTo({ top: container.scrollTop + tr.top - cr.top - 12 });
				} else {
					el.scrollIntoView({ block: "start" });
				}
				el.classList.add(OUTLINE_FLASH);
				setTimeout(() => el.classList.remove(OUTLINE_FLASH), 1600);
			}

			// ---- 数据刷新：会话切换订阅（会话切换即重扫；会话内新消息由 DOM 观察驱动） ----
			if (sessions.list && sessions.list.subscribe) {
				try { sessions.list.subscribe(() => rebind()); } catch (e) {}
			}
			rebind();
			// 等对话区渲染后定位 + 建立尺寸跟踪（2026-08-27 用户需求：新客户端即时显示、侧边栏宽度变化跟随）
			ensureOutlineTracking();
			ensureRowObserver();
			syncOutline();
			// ---- 视口跟随：对话区滚动时同步 activeIdx（事件驱动+节流，非轮询；
			//      点跳转已在 scrollToMessage 里直接设 activeIdx） ----
			function syncActiveFromView() {
				const root = findChatRoot();
				const container = root ? findScrollContainer(root) : null;
				if (!container) return;
				const cr = container.getBoundingClientRect();
				if (cr.height <= 0) return;
				// 取对话区左侧偏中的一点做命中检测（避开左缘横杠/留白）
				const x = cr.left + Math.max(80, cr.width * 0.15);
				const y = cr.top + 48;
				const els = document.elementsFromPoint(x, y);
				for (const el of els) {
					const anc = el.closest ? el.closest('[data-chat-anchor-key]') : null;
					if (!anc) continue;
					let idx = -1;
					if (outlineMode === "outline") {
						// 轮模式：DOM 行带 data-chat-turn（轮号），命中即该轮大纲条目
						const turn = anc.getAttribute("data-chat-turn");
						if (turn != null) idx = userMsgs.findIndex(m => String(m.turn) === turn);
					} else {
						const key = anc.getAttribute("data-chat-anchor-key");
						if (key) idx = userMsgs.findIndex(m => m.key === key);
					}
					if (idx >= 0 && idx !== activeIdx) {
						activeIdx = idx;
						applyActive();
					}
					return;
				}
			}
			{
				const root = findChatRoot();
				const container = root ? findScrollContainer(root) : null;
				if (container) {
					let scrollTmr = null;
					container.addEventListener("scroll", () => {
						if (scrollTmr) return;
						scrollTmr = setTimeout(() => { scrollTmr = null; syncActiveFromView(); }, 300);
					}, { passive: true });
				}
			}
			window.addEventListener("resize", placeOutline);
			// 侧边栏宽度/布局变化 → 对话区尺寸变化 → 重定位横杠；对话区出现前用 MO 等待（2026-08-27 用户需求）
			let outlineTracking = false;
			function ensureOutlineTracking() {
				const root = findChatRoot();
				if (!root) return false;
				if (!outlineTracking) {
					outlineTracking = true;
					try {
						const ro = new ResizeObserver(() => placeOutline());
						ro.observe(root);
						// 事件驱动：观察侧边栏根（宽度变化必然触发 RO → 重定位横杠）
						const sb = findSidebarRoot();
						if (sb) ro.observe(sb);
					} catch (e) {}
				}
				placeOutline();
				return true;
			}
			// 侧边栏根元素（含设置按钮，向上取 footArea.parentElement）
			function findSidebarRoot() {
				const btns = document.querySelectorAll("button");
				for (const b of btns) {
					const aria = (b.getAttribute("aria-label") || "").trim();
					const txt = (b.textContent || "").trim();
					if (aria === "设置" || aria === "Settings" || txt === "设置" || txt === "Settings") {
						const settingsArea = b.closest("div");
						const footArea = settingsArea ? settingsArea.parentElement : null;
						const root = footArea ? footArea.parentElement : null;
						if (root) return root;
					}
				}
				return null;
			}
			// MutationObserver 等待对话区出现后开始跟踪（也兜底对话区被重挂载：
			// 重挂后重挂行观察 + 重扫，保证大纲随对话区重建恢复）
			try {
				const trackMo = new MutationObserver(() => {
					ensureOutlineTracking();
					ensureRowObserver();
				});
				trackMo.observe(document.body, { childList: true, subtree: true });
			} catch (e) {}

			// ---- 定位高亮动画样式 ----
			if (!document.getElementById("dsh-msg-outline-style")) {
				const st = document.createElement("style");
				st.id = "dsh-msg-outline-style";
				st.textContent = "." + OUTLINE_FLASH + "{animation:dshOutlineFlash 1.6s ease 1}"
					+ "@keyframes dshOutlineFlash{0%,100%{background:transparent}15%,35%{background:rgba(255,200,0,.35)}}"
					// 菜单/设置面板打开（锁定态）时整体隐藏大纲横杠（2026-08-27 用户需求）
					+ "body.dsh-outline-locked #" + OUTLINE_RAIL_ID + "{display:none !important}";
				document.head.appendChild(st);
			}

			document.body.appendChild(box);
		}

			// ---- dsh 版本更新提示（2026-08-19 需求：有新版时右下角提示） ----
			function checkDshUpdate() {
				fetch("http://127.0.0.1:3081/api/dsh-version", { mode: "cors" })
					.then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
					.then((d) => {
						if (!d || !d.hasUpdate || !d.latest) return;
						try {
							if (localStorage.getItem("dsh-ignored-version") === d.latest) return;
						} catch (e) {}
						showUpdateToast(d.local, d.latest);
					})
					.catch(() => {});
			}
			function showUpdateToast(local, latest) {
				if (document.getElementById("dsh-update-toast")) return;
				const t = document.createElement("div");
				t.id = "dsh-update-toast";
				// 宽度与 Token HUD 一致（2026-08-19 要求）
				const hudEl = document.getElementById(HUD_ID);
				const hudW = hudEl ? hudEl.offsetWidth : 210;
				t.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:99999;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);border-radius:10px;padding:12px 14px;font:12px/1.7 -apple-system,'Segoe UI',sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.25);width:" + hudW + "px;box-sizing:border-box";
				const status = document.createElement("div");
				status.style.cssText = "margin-top:6px;opacity:.85;white-space:pre-line";
				t.innerHTML = '<div style="color:var(--dsw-alias-state-business-primary);font-weight:700;margin-bottom:4px">⬆ dsh 有新版本</div>'
					+ '<div>当前 <b>' + (local || "?") + '</b> → 最新 <b>' + latest + '</b></div>';
				t.appendChild(status);
				const btns = document.createElement("div");
				btns.style.cssText = "margin-top:10px;display:flex;gap:8px;justify-content:flex-end";
				btns.innerHTML = '<button id="dsh-upd-later" style="background:transparent;color:var(--dsw-alias-label-secondary);border:1px solid var(--dsw-alias-border-l2);border-radius:6px;padding:4px 12px;cursor:pointer">稍后</button>'
					+ '<button id="dsh-upd-update" style="background:var(--dsw-alias-state-business-primary);color:#fff;border:none;border-radius:6px;padding:4px 12px;cursor:pointer;font-weight:600">更新</button>';
				t.appendChild(btns);
				document.body.appendChild(t);
				t.querySelector("#dsh-upd-later").onclick = () => t.remove();
				t.querySelector("#dsh-upd-update").onclick = () => {
					const btn = t.querySelector("#dsh-upd-update");
					btn.disabled = true;
					btn.textContent = "更新中…";
					status.textContent = "正在安装 @deepseek-ai/dsh，请稍候…";
					fetch("http://127.0.0.1:3081/api/dsh-update", { method: "POST", mode: "cors" })
						.then((r) => r.json())
						.then((d) => {
							if (d && d.ok) {
								if (d.restarted) {
									status.textContent = "✅ 已更新到 " + (d.local || "最新版") + "，服务已重启，页面即将刷新…";
									btn.style.display = "none";
									setTimeout(() => location.reload(), 1800);
								} else {
									status.textContent = "✅ 已更新到 " + (d.local || "最新版")
										+ "\n请手动重启服务：sudo systemctl restart dsh-web";
									btn.style.display = "none";
									watchUpdateApplied(status);
								}
							} else {
								status.textContent = "❌ 更新失败：" + ((d && d.error) || "未知错误") + "\n可手动执行：npm install -g @deepseek-ai/dsh";
								btn.textContent = "重试";
								btn.disabled = false;
							}
						})
						.catch((e) => {
							status.textContent = "❌ 更新失败：" + (e && e.message ? e.message : "网络/服务异常") + "\n可手动执行：npm install -g @deepseek-ai/dsh";
							btn.textContent = "重试";
							btn.disabled = false;
						});
				};
			}
			// 更新安装完成后等待服务重启生效，页面自动刷新。
			// 轮询版本接口：hasUpdate 变 false（本地=最新）且 dsh-web 页面可访问时自动刷新；
			// 轮询 3081（独立进程，dsh-web 重启不影响），超时 6 分钟停止等待。
			function watchUpdateApplied(statusEl) {
				let pollTries = 0;
				const pollTimer = setInterval(() => {
					pollTries++;
					fetch("http://127.0.0.1:3081/api/dsh-version", { mode: "cors" })
						.then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
						.then((d) => {
							if (d && d.local && d.latest && !d.hasUpdate) {
								fetch(location.origin + "/", { cache: "no-store" })
									.then((r) => {
										if (r.ok) {
											clearInterval(pollTimer);
											if (statusEl) statusEl.textContent += "\n✅ 更新已生效，页面即将刷新…";
											setTimeout(() => location.reload(), 1200);
										}
									})
									.catch(() => {});
							} else if (pollTries > 120) {
								clearInterval(pollTimer);
								if (statusEl) statusEl.textContent += "\n⏳ 等待超时，请手动刷新页面";
							}
						})
						.catch(() => {});
				}, 3000);
			}
			setTimeout(checkDshUpdate, 2500);

exports.apply = apply;
		exports.inject = ["connection", "sessions", "workspaces", "slots"];
		return module.exports;
	}
});
