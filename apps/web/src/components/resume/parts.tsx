"use client";

import * as React from "react";
import { useScenario } from "@/lib/resume/demo/scenario";
import { DictationButton as SharedDictationButton } from "@/components/chat/DictationControls";
import { cn } from "@/lib/utils";

export const panelClass =
  "rounded-lg border border-white/[0.08] bg-[#111111] p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] sm:p-8";

export { DictationLanguageSelect } from "@/components/chat/DictationControls";

export function DictationButton(props: Omit<React.ComponentProps<typeof SharedDictationButton>, "forceUnsupported">) {
  const scenario = useScenario();
  return <SharedDictationButton {...props} forceUnsupported={scenario.fail === "no_speech"} />;
}

export function Chip({
  selected,
  onClick,
  children,
}: {
  selected?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        "inline-flex h-9 items-center rounded-lg border px-3.5 text-sm font-semibold transition-colors",
        selected
          ? "border-primary/50 bg-primary/15 text-white"
          : "border-white/10 bg-white/[0.03] text-white/75 hover:border-white/20 hover:text-white",
      )}
    >
      {children}
    </button>
  );
}
