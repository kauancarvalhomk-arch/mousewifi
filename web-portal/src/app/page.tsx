import React from "react";
import { HugeIcon } from "@/components/HugeIcon";
import { ReleaseInfo, WorkbenchClient } from "@/components/WorkbenchClient";

const REPO = process.env.GITHUB_REPO || "kauancarvalhomk-arch/mousewifi";

async function getReleaseInfo(): Promise<ReleaseInfo> {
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
      return {
        repo: REPO,
        tag: "v0.1.0",
        hasBinaryRelease: false,
        hasAndroidApk: false,
        releasesPage,
        sourceZip: fallbackZip,
        windowsUrl: fallbackZip,
        macosUrl: fallbackZip,
        linuxUrl: fallbackZip,
        androidApkUrl: null,
      };
    }

    const data = await res.json();
    const assets: Array<{ name: string; browser_download_url: string }> = Array.isArray(data.assets)
      ? data.assets
      : [];
    const findAsset = (pattern: RegExp) =>
      assets.find((a) => pattern.test(a.name))?.browser_download_url;
    const androidApkUrl = findAsset(/android.*\.apk$/i) || null;

    return {
      repo: REPO,
      tag: data.tag_name || "v0.1.0",
      hasBinaryRelease: assets.length > 0,
      hasAndroidApk: Boolean(androidApkUrl),
      releasesPage: data.html_url || releasesPage,
      sourceZip: fallbackZip,
      windowsUrl: findAsset(/windows.*\.exe$/i) || fallbackZip,
      macosUrl: findAsset(/macos/i) || fallbackZip,
      linuxUrl: findAsset(/linux/i) || fallbackZip,
      androidApkUrl,
    };
  } catch {
    return {
      repo: REPO,
      tag: "v0.1.0",
      hasBinaryRelease: false,
      hasAndroidApk: false,
      releasesPage,
      sourceZip: fallbackZip,
      windowsUrl: fallbackZip,
      macosUrl: fallbackZip,
      linuxUrl: fallbackZip,
      androidApkUrl: null,
    };
  }
}

export default async function HomePage() {
  const release = await getReleaseInfo();

  return (
    <>
      <a href="#conteudo" className="skip-link">
        Pular para o conteúdo
      </a>

      <header className="site-nav">
        <div className="shell site-nav__inner">
          <a href="#inicio" className="wordmark">
            <span className="wordmark__mark" aria-hidden="true" />
            <span>MouseWifi</span>
          </a>

          <nav className="nav-links" aria-label="Navegação principal">
            <a href="#listagem" className="nav-link">
              Listagem de PCs
            </a>
            <a href="#arquitetura" className="nav-link">
              Arquitetura
            </a>
            <a href="#downloads" className="nav-link">
              Downloads
            </a>
          </nav>

          <a
            href={release.windowsUrl}
            className="btn btn--s btn--outline"
            target="_blank"
            rel="noreferrer"
          >
            <HugeIcon name="download" size="sm" />
            <span>Baixar agente</span>
          </a>
        </div>
      </header>

      <main id="conteudo">
        <WorkbenchClient release={release} />
      </main>

      <footer className="site-footer">
        <div className="shell site-footer__inner">
          <span className="wordmark">
            <span className="wordmark__mark" aria-hidden="true" />
            <span>MouseWifi</span>
          </span>

          <div className="footer-links">
            <a
              href={`https://github.com/${release.repo}`}
              className="footer-link"
              target="_blank"
              rel="noreferrer"
            >
              Repositório GitHub
            </a>
            <a
              href={release.releasesPage}
              className="footer-link"
              target="_blank"
              rel="noreferrer"
            >
              GitHub Releases
            </a>
            <a href="#listagem" className="footer-link">
              Voltar à listagem
            </a>
          </div>
        </div>
      </footer>
    </>
  );
}
