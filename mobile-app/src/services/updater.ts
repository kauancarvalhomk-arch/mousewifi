export const APP_VERSION = "0.2.1";

const LATEST_RELEASE_API =
  "https://api.github.com/repos/kauancarvalhomk-arch/mousewifi/releases/latest";

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  apkUrl: string;
}

function parseVersion(tag: string): number[] {
  return tag
    .trim()
    .replace(/^[vV]/, "")
    .split("-")[0]
    .split(".")
    .map((n) => parseInt(n, 10) || 0);
}

function isNewer(latest: string, current: string): boolean {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    if (va > vb) return true;
    if (va < vb) return false;
  }
  return false;
}

export async function checkAppUpdate(): Promise<AppUpdateInfo | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(LATEST_RELEASE_API, {
      headers: { Accept: "application/vnd.github+json" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const tag = String(data.tag_name || "").trim();
    if (!tag) return null;

    const assets: Array<{ name: string; browser_download_url: string }> = Array.isArray(data.assets)
      ? data.assets
      : [];
    const apkAsset = assets.find((a) => /android.*\.apk$/i.test(a.name));
    const apkUrl =
      apkAsset?.browser_download_url || "https://mousewifi.vercel.app/api/download/android";

    return {
      currentVersion: APP_VERSION,
      latestVersion: tag.replace(/^[vV]/, ""),
      hasUpdate: isNewer(tag, APP_VERSION) && Boolean(apkAsset),
      apkUrl,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
