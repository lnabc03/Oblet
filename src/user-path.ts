/**
 * 规整用户输入的目标目录。
 *
 * 桌面路径原样交给 Rust，避免把 POSIX 文件名中的合法反斜杠误当分隔符。
 * Android 保留文件管理器伪路径、正斜杠和相对输入的兼容行为。
 */
export function normalizeUserDirectoryInput(raw: string, mobile: boolean): string {
  if (!mobile) return raw;

  let value = raw.trim();
  while (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    value = value.slice(1, -1).trim();
  }

  value = value.replace(/\\/g, "/");
  while (value.length > 1 && value.endsWith("/")) value = value.slice(0, -1);
  if (!value) return "";

  value = value.replace(/^(内部共享存储空间|内部存储|手机存储|本机)\//, "");
  if (value === "sdcard" || value.startsWith("sdcard/")) {
    value = `/storage/emulated/0${value.slice(6)}`;
  }
  if (!value.startsWith("/")) value = `/storage/emulated/0/${value}`;
  return value;
}
