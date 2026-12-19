import { NextRequest, NextResponse } from "next/server";

const REPO = process.env.GITHUB_REPO || "kauancarvalhomk-arch/mousewifi";

const PLATFORM_PATTERNS: Record<string, { regex: RegExp; fallbackFile: string }> = {
  windows: { regex: /windows.*\.exe$/i, fallbackFile: "MouseWifi-Agent-Windows.exe" },
  android: { regex: /android.*\.apk$/i, fallbackFile: "MouseWifi-Android.apk" },
  macos: { regex: /macos/i, fallbackFile: "MouseWifi-Agent-macOS" },
  linux: { regex: /linux/i, fallbackFile: "MouseWifi-Agent-Linux" },
};

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ platform: string }> }
) {
  const { platform } = await context.params;
  const spec = PLATFORM_PATTERNS[platform.toLowerCase()];

  if (!spec) {
    return NextResponse.json({ error: "Plataforma inválida." }, { status: 404 });
  }

  let targetUrl = `https://github.com/${REPO}/releases/latest/download/${spec.fallbackFile}`;

  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "mousewifi-portal",
      },
      next: { revalidate: 120 },
    });

    if (res.ok) {
      const data = await res.json();
      const assets: Array<{ name: string; browser_download_url: string }> = Array.isArray(data.assets)
        ? data.assets
        : [];
      const match = assets.find((a) => spec.regex.test(a.name));
      if (match?.browser_download_url) {
        targetUrl = match.browser_download_url;
      }
    }
  } catch {
    // Usa o redirecionamento padrão latest/download do GitHub
  }

  return NextResponse.redirect(targetUrl, { status: 307 });
}
