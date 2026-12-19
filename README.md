# MouseWifi

Controle o mouse, o teclado e visualize a tela do seu PC em tempo real pelo celular na rede Wi-Fi local — com download pronto para outros PCs e listagem automática de máquinas conectadas.

## Estrutura do projeto

- `pc-agent/` — Agente leve em **Python 3.12+** (FastAPI + WebSocket, controle nativo Win32 `SendInput` / fallback `pynput`, captura de tela `mss` + JPEG binário, descoberta LAN UDP/mDNS, QR Code e bandeja do sistema).
- `mobile-app/` — App nativo em **React Native + Expo (TypeScript)** para Android e iOS (listagem automática de PCs, leitor de QR Code, trackpad multitouch com haptics, visualização da tela ao vivo com toque direto para clicar e teclado/atalhos).
- `web-portal/` — Portal **Next.js** hospedado na Vercel com download direto dos executáveis (GitHub Releases), API de listagem de PCs por sala (`/api/devices`) e controle web direto.
- `.github/workflows/build-pc-agent.yml` — Pipeline automático no GitHub Actions que gera executáveis únicos (`MouseWifi-Agent-Windows.exe`, macOS e Linux) via PyInstaller e publica em GitHub Releases.

## Como rodar o agente no PC

### Opção 1: Executável pronto (Windows / macOS / Linux)
Baixe o binário da última release no portal web ou em **GitHub Releases** e execute direto — não exige Python instalado.

### Opção 2: Pelo código Python
```bash
cd pc-agent
pip install -r requirements.txt
python launcher.py --room minha-rede --portal https://mousewifi.vercel.app
```

No Windows, você também pode abrir `pc-agent/run.bat`.

## Como rodar o app nativo no celular

```bash
cd mobile-app
npm install
npx expo start
```

Escaneie o QR Code com o **Expo Go** no Android/iOS ou gere um APK instalável na nuvem com:

```bash
npx eas build -p android --profile preview
```

## Como rodar o portal web localmente

```bash
cd web-portal
npm install
npm run dev
```
