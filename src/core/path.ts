/** 统一将路径分隔符规范化为 POSIX `/`（跨平台键一致）。 */
export const posix = (p: string): string => p.replace(/\\/g, "/");
