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

export function platformWindow() {
  try {
    return bridge?.webviewWindow?.getCurrentWebviewWindow?.() || null;
  } catch {
    return null;
  }
}
