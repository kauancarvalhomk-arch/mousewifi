import React from "react";
import Link from "next/link";
import { HugeIcon } from "@/components/HugeIcon";

const REPO = process.env.GITHUB_REPO || "kauancarvalhomk-arch/mousewifi";

interface AssetMeta {
  sizeLabel: string;
  available: boolean;
}

async function getReleaseAssets(): Promise<{
  tag: string;
  windows: AssetMeta;
  android: AssetMeta;
  macos: AssetMeta;
  linux: AssetMeta;
}> {
  const fallback = {
    tag: "v0.1.0",
    windows: { sizeLabel: "Windows .exe", available: true },
    android: { sizeLabel: "Android .apk", available: true },
    macos: { sizeLabel: "macOS", available: true },
    linux: { sizeLabel: "Linux", available: true },
  };

  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "mousewifi-portal",
      },
      next: { revalidate: 120 },
    });
    if (!res.ok) return fallback;
    const data = await res.json();
    const assets: Array<{ name: string; size: number }> = Array.isArray(data.assets)
      ? data.assets
      : [];

    const fmt = (pattern: RegExp, label: string): AssetMeta => {
      const found = assets.find((a) => pattern.test(a.name));
      if (!found) return { sizeLabel: label, available: false };
      const mb = (found.size / (1024 * 1024)).toFixed(1).replace(".", ",");
      return { sizeLabel: `${mb} MB`, available: true };
    };

    return {
      tag: data.tag_name || "v0.1.0",
      windows: fmt(/windows.*\.exe$/i, "Windows .exe"),
      android: fmt(/android.*\.apk$/i, "Android .apk"),
      macos: fmt(/macos/i, "macOS"),
      linux: fmt(/linux/i, "Linux"),
    };
  } catch {
    return fallback;
  }
}

export default async function DownloadOnlyPage() {
  const info = await getReleaseAssets();

  return (
    <>
      <header className="site-nav">
        <div className="shell site-nav__inner">
          <Link href="/" className="wordmark">
            <span className="wordmark__mark" aria-hidden="true" />
            <span>MouseWifi</span>
          </Link>

          <Link href="/" className="btn btn--s btn--outline">
            <span>Abrir listagem de PCs</span>
          </Link>
        </div>
      </header>

      <main className="band" id="conteudo">
        <div className="shell" style={{ maxWidth: "840px" }}>
          <div className="section-head" style={{ marginBottom: "var(--space-32)" }}>
            <h1 className="section-title">Baixe o MouseWifi.</h1>
            <p className="section-sub">
              Escolha o computador ou o celular abaixo. O arquivo começa a baixar na hora, direto
              da versão {info.tag}.
            </p>
          </div>

          <div className="download-list">
            <div className="download-row download-row--featured">
              <div className="download-row__info">
                <span className="download-row__icon">
                  <HugeIcon name="monitor" size="lg" />
                </span>
                <div className="download-row__text">
                  <h2 className="download-row__title">Windows (PC)</h2>
                  <p className="download-row__desc">
                    Executável único ({info.windows.sizeLabel}). Abra no PC e ele já mostra o QR
                    Code e entra na listagem.
                  </p>
                </div>
              </div>
              <div className="download-row__actions">
                <a href="/api/download/windows" className="btn btn--m btn--primary">
                  <HugeIcon name="download" size="lg" />
                  <span>Baixar .exe</span>
                </a>
              </div>
            </div>

            <div className="download-row download-row--featured">
              <div className="download-row__info">
                <span className="download-row__icon">
                  <HugeIcon name="smart-phone" size="lg" />
                </span>
                <div className="download-row__text">
                  <h2 className="download-row__title">Android (APK)</h2>
                  <p className="download-row__desc">
                    App nativo ({info.android.sizeLabel}). Instale o APK no celular para controlar
                    mouse, teclado e ver a tela ao vivo.
                  </p>
                </div>
              </div>
              <div className="download-row__actions">
                <a href="/api/download/android" className="btn btn--m btn--tonal">
                  <HugeIcon name="download" size="lg" />
                  <span>Baixar APK</span>
                </a>
              </div>
            </div>

            <div className="download-row">
              <div className="download-row__info">
                <span className="download-row__icon">
                  <HugeIcon name="laptop" size="lg" />
                </span>
                <div className="download-row__text">
                  <h2 className="download-row__title">macOS e Linux</h2>
                  <p className="download-row__desc">
                    Binários prontos para rodar no terminal sem precisar instalar Python.
                  </p>
                </div>
              </div>
              <div className="download-row__actions">
                <a href="/api/download/macos" className="btn btn--s btn--tonal">
                  <HugeIcon name="download" size="sm" />
                  <span>macOS ({info.macos.sizeLabel})</span>
                </a>
                <a href="/api/download/linux" className="btn btn--s btn--outline">
                  <HugeIcon name="download" size="sm" />
                  <span>Linux ({info.linux.sizeLabel})</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </main>
    </>
  );
}
