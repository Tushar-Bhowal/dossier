"use client";

import * as React from "react";
import { MapPin } from "lucide-react";
import type { Redaction, Region } from "@roleground/core/resume";
import { Composer as ChatComposer } from "@/components/chat/Composer";
import { useScenario } from "@/lib/resume/demo/scenario";

export interface ImportedText {
  original: string;
  redaction: Redaction;
}

export type Attachment =
  | { status: "reading"; name: string }
  | { status: "ready"; name: string; imported: ImportedText }
  | { status: "unreadable"; name: string; reason: string };

export function Composer({
  region, onRegionChange, attachment, ...props
}: Omit<React.ComponentProps<typeof ChatComposer>, "id" | "maxLength" | "attachment"> & {
  region?: Region;
  onRegionChange?: (region: Region) => void;
  attachment?: Attachment | null;
}) {
  const id = React.useId();
  const scenario = useScenario();
  const hidden = attachment?.status === "ready" ? attachment.imported.redaction.items.length : 0;
  return <ChatComposer
    {...props}
    id={id}
    maxLength={props.variant === "hero" ? 20_000 : 1000}
    forceUnsupported={scenario.fail === "no_speech"}
    attachment={attachment && {
      name: attachment.name,
      status: attachment.status,
      description: attachment.status === "reading" ? "Reading in your browser…"
        : attachment.status === "unreadable" ? attachment.reason
        : `Read in your browser · ${hidden} contact detail${hidden === 1 ? "" : "s"} hidden from the AI`,
    }}
    actions={region && onRegionChange && (
      <button
        type="button"
        onClick={() => onRegionChange(region === "IN" ? "abroad" : "IN")}
        aria-label={`Applying for jobs ${region === "IN" ? "in India" : "outside India"}. Click to change.`}
        title="Where you're applying — this decides things like whether a photo is expected"
        className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold text-white/70 transition-colors hover:bg-white/[0.06] hover:text-white"
      >
        <MapPin className="size-4 text-[#ff7a5c]" aria-hidden />
        {region === "IN" ? "Jobs in India" : "Jobs abroad"}
      </button>
    )}
  />;
}
