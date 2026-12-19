import { NextResponse } from "next/server";

const REPO = process.env.GITHUB_REPO || "kauancarvalhomk-arch/mousewifi";

interface ReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

export async function GET() {
  const fallbackZip = `https://github.com/${REPO}/archive/refs/heads/main.zip`;
  const releasesPage = `https://github.com/${REPO}/releases`;

  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "mousewifi-portal",
      },
      next: { revalidate: 300 },
    });

    if (!res.ok) {
      return NextResponse.json({
        repo: REPO,
        tag: "v0.1.0",
        hasBinaryRelease: false,
        releasesPage,
        sourceZip: fallbackZip,
        windowsUrl: fallbackZip,
        macosUrl: fallbackZip,
        linuxUrl: fallbackZip,
        assets: [],
      });
    }

    const data = await res.json();
    const assets: ReleaseAsset[] = Array.isArray(data.assets) ? data.assets : [];

    const findAsset = (pattern: RegExp) =>
      assets.find((a) => pattern.test(a.name))?.browser_download_url;

    const windowsUrl = findAsset(/windows.*\.exe$/i) || fallbackZip;
    const macosUrl = findAsset(/macos/i) || fallbackZip;
    const linuxUrl = findAsset(/linux/i) || fallbackZip;
    const androidApkUrl = findAsset(/android.*\.apk$/i) || null;

    return NextResponse.json({
      repo: REPO,
      tag: data.tag_name || "v0.1.0",
      publishedAt: data.published_at || null,
      hasBinaryRelease: assets.length > 0,
      hasAndroidApk: Boolean(androidApkUrl),
      releasesPage: data.html_url || releasesPage,
      sourceZip: fallbackZip,
      windowsUrl,
      macosUrl,
      linuxUrl,
      androidApkUrl,
      assets: assets.map((a) => ({
        name: a.name,
        url: a.browser_download_url,
        size: a.size,
      })),
    });
  } catch {
    return NextResponse.json({
      repo: REPO,
      tag: "v0.1.0",
      hasBinaryRelease: false,
      releasesPage,
      sourceZip: fallbackZip,
      windowsUrl: fallbackZip,
      macosUrl: fallbackZip,
      linuxUrl: fallbackZip,
      assets: [],
    });
  }
}
