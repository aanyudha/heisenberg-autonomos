import React from "react";
import logo from "./assets/mermaid-logo.svg?inline";

export function MermaidLogo({ size = 40 }: { size?: number }) {
  return (
    <img
      className="mermaid-logo"
      src={logo}
      width={size}
      height={size}
      alt="Mermaid"
    />
  );
}
