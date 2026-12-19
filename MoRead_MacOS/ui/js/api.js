const bridge = window.__TAURI__;

export const isTauri = Boolean(bridge && bridge.core && bridge.core.invoke);

export async function invoke(cmd, args = {}) {
  if (!isTauri) throw new Error("请在墨悦客户端中使用此功能");
  return bridge.core.invoke(cmd, args);
}

export async function listen(event, cb) {
  if (!bridge || !bridge.event) return () => {};
  return bridge.event.listen(event, cb);
}

/** 向所有窗口广播事件（跨窗口同步设置、状态用）。 */
export async function emit(event, payload) {
  if (!bridge || !bridge.event?.emit) return;
  try {
    await bridge.event.emit(event, payload);
  } catch {
    /* 忽略广播失败 */
  }
}

export function platformWindow() {
  try {
    return bridge?.webviewWindow?.getCurrentWebviewWindow?.() || null;
  } catch {
    return null;
  }
}

/** 当前窗口角色：main（主窗口）/ settings（独立设置窗口）。 */
export const ROLE = (() => {
  try {
    if (platformWindow()?.label === "settings") return "settings";
  } catch {}
  try {
    if (new URLSearchParams(location.search).get("win") === "settings") return "settings";
  } catch {}
  return "main";
})();

try {
  window.__MOREAD_ROLE__ = ROLE;
} catch {}