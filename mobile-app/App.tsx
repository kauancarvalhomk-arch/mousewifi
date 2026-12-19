import React, { useState } from "react";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ControllerScreen } from "./src/screens/ControllerScreen";
import { DevicesScreen } from "./src/screens/DevicesScreen";
import { QrScannerScreen } from "./src/screens/QrScannerScreen";
import { upsertSavedDevice } from "./src/services/discovery";
import { PcDevice } from "./src/services/types";

type ActiveScreen =
  | { name: "devices" }
  | { name: "scanner" }
  | { name: "controller"; device: PcDevice; pin: string };

export default function App() {
  const [screen, setScreen] = useState<ActiveScreen>({ name: "devices" });

  const openController = async (device: PcDevice, pin: string) => {
    await upsertSavedDevice({ ...device, pin });
    setScreen({ name: "controller", device, pin });
  };

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      {screen.name === "devices" && (
        <DevicesScreen
          onConnect={openController}
          onOpenScanner={() => setScreen({ name: "scanner" })}
        />
      )}
      {screen.name === "scanner" && (
        <QrScannerScreen
          onScanned={openController}
          onCancel={() => setScreen({ name: "devices" })}
        />
      )}
      {screen.name === "controller" && (
        <ControllerScreen
          device={screen.device}
          pin={screen.pin}
          onDisconnect={() => setScreen({ name: "devices" })}
        />
      )}
    </SafeAreaProvider>
  );
}
