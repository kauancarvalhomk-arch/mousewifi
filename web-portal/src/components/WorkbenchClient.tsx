"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { HugeIcon } from "./HugeIcon";
import { PointCanvas } from "./PointCanvas";

export interface DeviceItem {
  id: string;
  name: string;
  os: string;
  ip: string;
  port: number;
  width: number;
  height: number;
  monitors: number;
  room: string;
  pinRequired: boolean;
  version: string;
  lastSeen: number;
}

export interface ReleaseInfo {
  repo: string;
  tag: string;
  hasBinaryRelease: boolean;
  hasAndroidApk: boolean;
  releasesPage: string;
  sourceZip: string;
  windowsUrl: string;
  macosUrl: string;
  linuxUrl: string;
  androidApkUrl: string | null;
}

type WorkbenchTab = "list" | "remote";
type ArchTab = "pc" | "mobile";

export function WorkbenchClient({ release }: { release: ReleaseInfo }) {
  const [tab, setTab] = useState<WorkbenchTab>("list");
  const [archTab, setArchTab] = useState<ArchTab>("pc");
  const [room, setRoom] = useState("minha-rede");
  const [devices, setDevices] = useState<DeviceItem[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  // Conexão direta ao agente Python na LAN
  const [hostIp, setHostIp] = useState("");
  const [hostPort, setHostPort] = useState("8765");
  const [pin, setPin] = useState("");
  const [wsState, setWsState] = useState<"idle" | "connecting" | "connected" | "error">("idle");
  const [wsMessage, setWsMessage] = useState<string | null>(null);
  const [screenOn, setScreenOn] = useState(false);
  const [frameUrl, setFrameUrl] = useState<string | null>(null);
  const [cursor, setCursor] = useState({ x: 0.5, y: 0.5 });
  const [copiedCmd, setCopiedCmd] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const prevUrlRef = useRef<string | null>(null);
  const draggingRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });

  const fetchDevices = useCallback(async (targetRoom: string) => {
    setLoadingList(true);
    setListError(null);
    try {
      const res = await fetch(`/api/devices?room=${encodeURIComponent(targetRoom.trim() || "minha-rede")}`);
      if (!res.ok) throw new Error("Falha ao consultar a sala.");
      const data = await res.json();
      setDevices(Array.isArray(data.devices) ? data.devices : []);
    } catch {
      setListError("Não foi possível atualizar a listagem da sala agora.");
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    fetchDevices(room);
    const id = setInterval(() => fetchDevices(room), 15000);
    return () => clearInterval(id);
  }, [fetchDevices, room]);

  useEffect(() => {
    return () => {
      if (wsRef.current) wsRef.current.close();
      if (prevUrlRef.current) URL.revokeObjectURL(prevUrlRef.current);
    };
  }, []);

  const disconnectWs = () => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setWsState("idle");
    setScreenOn(false);
    setWsMessage(null);
  };

  const connectToPc = (ip: string, port: number, pinCode: string) => {
    disconnectWs();
    if (!ip.trim()) {
      setWsState("error");
      setWsMessage("Informe o IP local exibido pelo agente no PC.");
      return;
    }

    setHostIp(ip);
    setHostPort(String(port));
    setTab("remote");
    setWsState("connecting");
    setWsMessage(null);

    try {
      const ws = new WebSocket(`ws://${ip.trim()}:${port}/ws`);
      ws.binaryType = "arraybuffer";
      wsRef.current = ws;

      ws.onopen = () => {
        if (pinCode.trim()) {
          ws.send(JSON.stringify({ type: "auth", pin: pinCode.trim() }));
        }
      };

      ws.onmessage = (evt) => {
        if (typeof evt.data === "string") {
          const msg = JSON.parse(evt.data);
          if (msg.type === "hello") {
            if (msg.authenticated) {
              setWsState("connected");
            } else if (pinCode.trim()) {
              ws.send(JSON.stringify({ type: "auth", pin: pinCode.trim() }));
            } else {
              setWsState("error");
              setWsMessage("Digite o PIN de 4 dígitos exibido no PC e conecte novamente.");
            }
          } else if (msg.type === "auth_ok") {
            setWsState("connected");
            setWsMessage(null);
          } else if (msg.type === "auth_error") {
            setWsState("error");
            setWsMessage(msg.message || "PIN incorreto.");
          } else if (msg.type === "cursor") {
            setCursor({ x: msg.x, y: msg.y });
          }
          return;
        }

        if (evt.data instanceof ArrayBuffer) {
          const view = new Uint8Array(evt.data);
          if (view.length > 2 && view[0] === 0x01) {
            const blob = new Blob([view.subarray(1)], { type: "image/jpeg" });
            const nextUrl = URL.createObjectURL(blob);
            if (prevUrlRef.current) URL.revokeObjectURL(prevUrlRef.current);
            prevUrlRef.current = nextUrl;
            setFrameUrl(nextUrl);
          }
        }
      };

      ws.onerror = () => {
        setWsState("error");
        setWsMessage(
          "Sem resposta do agente local. Em sites HTTPS, navegadores bloqueiam ws:// local; use o app nativo no celular ou abra o agente direto na LAN."
        );
      };

      ws.onclose = () => {
        setScreenOn(false);
        setWsState((prev) => (prev === "error" ? "error" : "idle"));
      };
    } catch {
      setWsState("error");
      setWsMessage("Endereço de conexão inválido ou bloqueado pelo navegador.");
    }
  };

  const sendWs = (payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  };

  const toggleScreen = () => {
    const next = !screenOn;
    setScreenOn(next);
    sendWs({ type: "screen", enabled: next, fps: 16, quality: 58, width: 960 });
  };

  const agentCommand = `python launcher.py --room ${room || "minha-rede"} --portal https://mousewifi.vercel.app`;

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(agentCommand);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      setCopiedCmd(false);
    }
  };

  return (
    <>
      <section className="hero" id="inicio">
        <PointCanvas />
        <div className="shell">
          <div className="hero__grid">
            <div className="hero__copy">
              <h1 className="hero__title">Seu celular como mouse e tela do PC.</h1>
              <p className="hero__lead">
                Instale o agente Python em quantos computadores quiser, veja todos na listagem da
                sua rede e controle cursor, teclado e tela ao vivo pelo app nativo.
              </p>

              <div className="hero__actions">
                <a
                  href={release.windowsUrl}
                  className="btn btn--m btn--primary"
                  target="_blank"
                  rel="noreferrer"
                >
                  <HugeIcon name="download" size="lg" />
                  <span>
                    {release.hasBinaryRelease ? "Baixar para Windows" : "Baixar pacote PC"}
                  </span>
                </a>
                <a href="#downloads" className="btn btn--m btn--outline">
                  <span>Outras plataformas</span>
                </a>
              </div>
            </div>

            <div className="ticks-frame" id="listagem">
              <div className="workbench">
                <div className="workbench__head">
                  <div className="sunken-rail" role="tablist" aria-label="Modo do painel">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={tab === "list"}
                      className="rail-tab"
                      onClick={() => setTab("list")}
                    >
                      <HugeIcon name="laptop" size="sm" />
                      <span>Listagem de PCs</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={tab === "remote"}
                      className="rail-tab"
                      onClick={() => setTab("remote")}
                    >
                      <HugeIcon name="eye" size="sm" />
                      <span>Controle e tela</span>
                    </button>
                  </div>

                  <span className={devices.length > 0 ? "chip chip--live" : "chip"}>
                    <HugeIcon name="wifi" size="sm" />
                    <span>
                      {devices.length === 1
                        ? "1 PC online"
                        : `${devices.length} PCs online`}
                    </span>
                  </span>
                </div>

                {tab === "list" ? (
                  <>
                    <div className="field-row">
                      <label className="field">
                        <span className="field__label">Sala de listagem</span>
                        <input
                          className="input"
                          name="room"
                          value={room}
                          onChange={(e) => setRoom(e.target.value)}
                          placeholder="minha-rede"
                          autoComplete="off"
                        />
                      </label>
                      <button
                        type="button"
                        className="btn btn--m btn--tonal"
                        onClick={() => fetchDevices(room)}
                        disabled={loadingList}
                      >
                        <HugeIcon name="reload" size="md" />
                        <span>{loadingList ? "Buscando…" : "Atualizar"}</span>
                      </button>
                    </div>

                    {listError && <div className="alert-error">{listError}</div>}

                    {devices.length === 0 ? (
                      <div className="empty-state">
                        <p className="empty-state__title">
                          Nenhum PC ativo na sala “{room || "minha-rede"}”
                        </p>
                        <p className="empty-state__desc">
                          Execute o agente no computador apontando para esta sala. Assim que ele
                          iniciar, o nome da máquina, o IP local e a resolução aparecem aqui e no
                          app do celular.
                        </p>
                        <a href="#downloads" className="btn btn--s btn--outline">
                          <HugeIcon name="download" size="md" />
                          <span>Baixar agente para este PC</span>
                        </a>
                      </div>
                    ) : (
                      <div className="pc-list">
                        {devices.map((pc) => (
                          <article key={pc.id} className="pc-tray">
                            <div className="pc-tray__body">
                              <div className="pc-tray__ident">
                                <span className="pc-tray__icon pc-tray__icon--online">
                                  <HugeIcon
                                    name={pc.monitors > 1 ? "monitor" : "laptop"}
                                    size="md"
                                  />
                                </span>
                                <div className="pc-tray__titles">
                                  <span className="pc-tray__name">{pc.name}</span>
                                  <span className="pc-tray__os">{pc.os}</span>
                                </div>
                              </div>
                              <span className="chip chip--live">Online</span>
                            </div>

                            <div className="pc-tray__foot">
                              <div className="pc-tray__specs">
                                <span className="pc-tray__ip">
                                  {pc.ip}:{pc.port}
                                </span>
                                <span className="pc-tray__res">
                                  {pc.width} × {pc.height} px
                                </span>
                              </div>
                              <button
                                type="button"
                                className="btn btn--s btn--tonal"
                                onClick={() => connectToPc(pc.ip, pc.port, pin)}
                              >
                                <span>Controlar</span>
                                <HugeIcon name="arrow-right" size="sm" />
                              </button>
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="remote-surface">
                    <div className="field-row">
                      <label className="field">
                        <span className="field__label">IP local do PC</span>
                        <input
                          className="input"
                          name="hostIp"
                          value={hostIp}
                          onChange={(e) => setHostIp(e.target.value)}
                          placeholder="192.168.1.42"
                          inputMode="decimal"
                        />
                      </label>
                      <label className="field" style={{ flex: "0 1 112px" }}>
                        <span className="field__label">PIN</span>
                        <input
                          className="input"
                          name="pin"
                          value={pin}
                          onChange={(e) => setPin(e.target.value)}
                          placeholder="4 dígitos"
                          inputMode="numeric"
                        />
                      </label>
                      {wsState === "connected" ? (
                        <button
                          type="button"
                          className="btn btn--m btn--outline"
                          onClick={disconnectWs}
                        >
                          <HugeIcon name="power" size="md" />
                          <span>Sair</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn--m btn--primary"
                          onClick={() => connectToPc(hostIp, Number(hostPort || 8765), pin)}
                        >
                          <span>{wsState === "connecting" ? "Conectando…" : "Conectar"}</span>
                        </button>
                      )}
                    </div>

                    {wsMessage && <div className="alert-error">{wsMessage}</div>}

                    <div
                      className="screen-stage"
                      onPointerDown={(e) => {
                        if (wsState !== "connected") return;
                        draggingRef.current = { active: true, x: e.clientX, y: e.clientY };
                      }}
                      onPointerMove={(e) => {
                        if (!draggingRef.current.active || wsState !== "connected") return;
                        const dx = (e.clientX - draggingRef.current.x) * 1.5;
                        const dy = (e.clientY - draggingRef.current.y) * 1.5;
                        draggingRef.current.x = e.clientX;
                        draggingRef.current.y = e.clientY;
                        sendWs({ type: "move", dx, dy });
                      }}
                      onPointerUp={() => {
                        draggingRef.current.active = false;
                      }}
                      onClick={(e) => {
                        if (wsState !== "connected") return;
                        if (screenOn) {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const x = (e.clientX - rect.left) / Math.max(1, rect.width);
                          const y = (e.clientY - rect.top) / Math.max(1, rect.height);
                          sendWs({ type: "abs_click", x, y, button: "left", count: 1 });
                        } else {
                          sendWs({ type: "click", button: "left", count: 1 });
                        }
                      }}
                    >
                      {frameUrl && screenOn ? (
                        <>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={frameUrl}
                            alt="Tela do computador transmitida ao vivo"
                            className="screen-stage__img"
                          />
                          <span
                            className="screen-stage__cursor"
                            style={{
                              left: `${cursor.x * 100}%`,
                              top: `${cursor.y * 100}%`,
                            }}
                          />
                        </>
                      ) : (
                        <div className="screen-stage__placeholder">
                          <HugeIcon name={screenOn ? "eye" : "mouse"} size="lg" />
                          <span>
                            {wsState === "connected"
                              ? "Arraste para mover o cursor ou ligue a tela ao vivo abaixo."
                              : "Conecte ao IP local de um PC da listagem para controlar aqui ou use o app nativo."}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="remote-actions">
                      <div className="remote-actions__group">
                        <button
                          type="button"
                          className="btn btn--s btn--tonal"
                          disabled={wsState !== "connected"}
                          onClick={() => sendWs({ type: "click", button: "left" })}
                        >
                          <span>Clique esquerdo</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn--s btn--tonal"
                          disabled={wsState !== "connected"}
                          onClick={() => sendWs({ type: "click", button: "right" })}
                        >
                          <span>Clique direito</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        className={
                          screenOn ? "btn btn--s btn--primary" : "btn btn--s btn--outline"
                        }
                        disabled={wsState !== "connected"}
                        onClick={toggleScreen}
                      >
                        <HugeIcon name={screenOn ? "eye-disable" : "eye"} size="sm" />
                        <span>{screenOn ? "Pausar tela" : "Ver tela ao vivo"}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="band band--quiet" id="arquitetura">
        <div className="shell">
          <div className="section-head">
            <h2 className="section-title">Duas pontas leves na mesma rede.</h2>
            <p className="section-sub">
              O agente Python controla o cursor e captura a tela direto no sistema operacional; o
              app nativo recebe tudo via WebSocket binário sem passar vídeo por servidor externo.
            </p>
          </div>

          <div className="arch-grid">
            <div className="arch-panel">
              <div className="sunken-rail" role="tablist" aria-label="Camada da arquitetura">
                <button
                  type="button"
                  role="tab"
                  aria-selected={archTab === "pc"}
                  className="rail-tab"
                  onClick={() => setArchTab("pc")}
                >
                  <HugeIcon name="computer" size="sm" />
                  <span>Agente PC</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={archTab === "mobile"}
                  className="rail-tab"
                  onClick={() => setArchTab("mobile")}
                >
                  <HugeIcon name="smart-phone" size="sm" />
                  <span>App celular</span>
                </button>
              </div>

              <p className="section-sub">
                {archTab === "pc"
                  ? "Roda na bandeja do Windows sem exigir Python instalado quando baixado como executável. Publica IP local, resolução e status na sala para aparecer na listagem."
                  : "Construído em React Native com Expo em TypeScript. Lê o QR Code pela câmera, lista todos os PCs disponíveis e alterna entre trackpad multitouch e tela ao vivo clicável."}
              </p>
            </div>

            <div className="spec-rows">
              {archTab === "pc" ? (
                <>
                  <div className="spec-row">
                    <span className="spec-row__key">Controle de mouse e teclado</span>
                    <span className="spec-row__val">Win32 SendInput nativo e fallback pynput</span>
                  </div>
                  <div className="spec-row">
                    <span className="spec-row__key">Captura de tela ao vivo</span>
                    <span className="spec-row__val">mss com JPEG binário sob demanda</span>
                  </div>
                  <div className="spec-row">
                    <span className="spec-row__key">Descoberta e listagem</span>
                    <span className="spec-row__val">UDP 41234, Zeroconf e sala HTTP</span>
                  </div>
                  <div className="spec-row">
                    <span className="spec-row__key">Segurança na rede local</span>
                    <span className="spec-row__val">PIN de 4 dígitos salvo por máquina</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="spec-row">
                    <span className="spec-row__key">Plataformas nativas</span>
                    <span className="spec-row__val">Android APK e iOS via Expo EAS</span>
                  </div>
                  <div className="spec-row">
                    <span className="spec-row__key">Gestos de trackpad</span>
                    <span className="spec-row__val">1 dedo move, toque clica, 2 dedos rola</span>
                  </div>
                  <div className="spec-row">
                    <span className="spec-row__key">Espelhamento interativo</span>
                    <span className="spec-row__val">Toque direto na tela clica no pixel exato</span>
                  </div>
                  <div className="spec-row">
                    <span className="spec-row__key">Pareamento rápido</span>
                    <span className="spec-row__val">Listagem automática, QR Code ou IP manual</span>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="band" id="downloads">
        <div className="shell">
          <div className="section-head">
            <h2 className="section-title">Baixe o agente nos seus outros PCs.</h2>
            <p className="section-sub">
              Cada máquina instalada entra na mesma sala e aparece automaticamente na listagem do
              seu celular.
            </p>
          </div>

          <div className="download-list">
            <div className="download-row download-row--featured">
              <div className="download-row__info">
                <span className="download-row__icon">
                  <HugeIcon name="monitor" size="lg" />
                </span>
                <div className="download-row__text">
                  <h3 className="download-row__title">Windows</h3>
                  <p className="download-row__desc">
                    {release.hasBinaryRelease
                      ? `Executável pronto da versão ${release.tag}, sem precisar instalar Python.`
                      : "Pacote pronto com inicializador run.bat e build automático de .exe via GitHub Releases."}
                  </p>
                </div>
              </div>
              <div className="download-row__actions">
                <a
                  href={release.windowsUrl}
                  className="btn btn--m btn--primary"
                  target="_blank"
                  rel="noreferrer"
                >
                  <HugeIcon name="download" size="md" />
                  <span>{release.hasBinaryRelease ? "Baixar .exe" : "Baixar para Windows"}</span>
                </a>
              </div>
            </div>

            <div className="download-row">
              <div className="download-row__info">
                <span className="download-row__icon">
                  <HugeIcon name="laptop" size="lg" />
                </span>
                <div className="download-row__text">
                  <h3 className="download-row__title">macOS e Linux</h3>
                  <p className="download-row__desc">
                    Binários gerados pelo GitHub Actions ou execução direta via Python 3.10+.
                  </p>
                </div>
              </div>
              <div className="download-row__actions">
                <a
                  href={release.releasesPage}
                  className="btn btn--s btn--outline"
                  target="_blank"
                  rel="noreferrer"
                >
                  <span>Ver releases</span>
                </a>
                <a
                  href={release.sourceZip}
                  className="btn btn--s btn--tonal"
                  target="_blank"
                  rel="noreferrer"
                >
                  <HugeIcon name="download" size="sm" />
                  <span>Código Python</span>
                </a>
              </div>
            </div>

            <div className="download-row">
              <div className="download-row__info">
                <span className="download-row__icon">
                  <HugeIcon name="smart-phone" size="lg" />
                </span>
                <div className="download-row__text">
                  <h3 className="download-row__title">App nativo para celular</h3>
                  <p className="download-row__desc">
                    {release.hasAndroidApk
                      ? `APK Android pronto da versão ${release.tag} e código React Native Expo para iOS.`
                      : "Projeto React Native Expo com build automático de APK Android pelo GitHub Actions."}
                  </p>
                </div>
              </div>
              <div className="download-row__actions">
                {release.androidApkUrl ? (
                  <a
                    href={release.androidApkUrl}
                    className="btn btn--s btn--tonal"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <HugeIcon name="download" size="sm" />
                    <span>Baixar APK Android</span>
                  </a>
                ) : null}
                <a
                  href={`https://github.com/${release.repo}/tree/main/mobile-app`}
                  className="btn btn--s btn--outline"
                  target="_blank"
                  rel="noreferrer"
                >
                  <span>Código mobile</span>
                </a>
              </div>
            </div>
          </div>

          <div className="cmd-strip">
            <code className="cmd-strip__code">{agentCommand}</code>
            <button type="button" className="btn btn--s btn--tonal" onClick={handleCopyCommand}>
              <HugeIcon name={copiedCmd ? "copy-check" : "copy"} size="sm" />
              <span>{copiedCmd ? "Copiado" : "Copiar comando"}</span>
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
