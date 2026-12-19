import React from "react";
import { HUGE_ICONS, HugeIconName } from "./huge-icons-data";

interface HugeIconProps {
  name: HugeIconName;
  size?: "sm" | "md" | "lg";
  className?: string;
}

export function HugeIcon({ name, size = "md", className }: HugeIconProps) {
  const sizeClass = size === "sm" ? "icon icon--sm" : size === "lg" ? "icon icon--lg" : "icon";
  return (
    <svg
      className={className ? `${sizeClass} ${className}` : sizeClass}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: HUGE_ICONS[name] }}
    />
  );
}
