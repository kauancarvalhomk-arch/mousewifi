import React from "react";
import { SvgXml } from "react-native-svg";
import { HUGE_ICONS, HugeIconName } from "./huge-icons-data";
import { colors } from "../theme/tokens";

interface HugeIconProps {
  name: HugeIconName;
  size?: 16 | 20 | 24 | 32;
  color?: string;
}

export function HugeIcon({ name, size = 20, color = colors.ink }: HugeIconProps) {
  const inner = HUGE_ICONS[name].replaceAll("currentColor", color);
  const xml = `<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
  return <SvgXml xml={xml} width={size} height={size} />;
}
