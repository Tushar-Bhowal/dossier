"use client";

import * as React from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import type { ChatMessageView } from "@roleground/core/applications";
import type { ResumeReceipt } from "./submission";
import type { ResumeImportDraft } from "./useResumeImport";
import { ResumeTaskView } from "./ResumeTaskView";
import { AlertCircle, LoaderCircle, RefreshCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AssistantMessage, AssistantText, DoneSummary, UserMessage } from "@/components/chat/Messages";
import { PartView } from "./cards";
import type { Assistant } from "./useAssistant";

type ConversationItem =
  | { kind: "message"; value: ChatMessageView }
  | { kind: "resume"; value: ResumeImportDraft; createdAt: string }
  | { kind: "receipt"; value: ResumeReceipt };

export function Thread({ assistant }: { assistant: Assistant }) {
  const { messages, busy, step, failure } = assistant;
  const end = React.useRef<HTMLDivElement>(null);
  const last = messages.at(-1);

  const reduceMotion = useReducedMotion();
  const task = assistant.resume;
  const items: ConversationItem[] = [
    ...messages.map((value): ConversationItem => ({ kind: "message", value })),
    ...task.receipts.map((value): ConversationItem => ({ kind: "receipt", value })),
  ];
  if (task.draft?.submission) items.push({ kind: "resume", value: task.draft, createdAt: task.draft.submission.createdAt });
  const time = (item: ConversationItem) => item.kind === "resume" ? item.createdAt : item.value.createdAt;
  items.sort((a, b) => Date.parse(time(a)) - Date.parse(time(b)));
  const tail = items.at(-1)?.value.id;
  const follow = React.useRef(true);

  React.useEffect(() => {
    const target = end.current;
    if (!target) return;
    const observer = new IntersectionObserver(([entry]) => { follow.current = !!entry?.isIntersecting; }, {
      rootMargin: "0px 0px 140px 0px",
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    if (follow.current) end.current?.scrollIntoView({ block: "end", behavior: reduceMotion ? "instant" : "smooth" });
  }, [tail, busy, failure, reduceMotion, task.draft?.phase]);

  const announcement = busy ? `${step ?? "Working"}…` : failure ? failure.message : last?.role === "assistant" ? last.text : "";

  return (
    <div className="flex flex-col gap-6">
      {items.map((item, index) => {
        if (item.kind === "receipt") return (
          <AssistantMessage key={item.value.id}>
            <div role="status"><DoneSummary>{item.value.outcome === "saved" ? "Your profile was saved." : "Review complete. No profile changes were saved."}</DoneSummary></div>
          </AssistantMessage>
        );
        if (item.kind === "resume") return (
          <motion.div key={item.value.id} className="flex flex-col gap-5"
            initial={reduceMotion ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            <UserMessage text={item.value.submission?.text ?? ""} fileName={item.value.fileName} />
            <AssistantMessage><ResumeTaskView task={task} draft={item.value} /></AssistantMessage>
          </motion.div>
        );
        const message = item.value;
        const previous = items[index - 1];
        return message.role === "user" ? (
          <UserMessage key={message.id} text={message.text} fileName={message.attachmentLabel} />
        ) : (
          <AssistantMessage key={message.id} avatar={previous?.kind !== "message" || previous.value.role !== "assistant"}>
            {message.text && <AssistantText>{message.text}</AssistantText>}
            {message.parts.length > 0 && (
              <div className="flex flex-col gap-2">
                {message.parts.map((part, j) => <PartView key={j} part={part} messageId={message.id} assistant={assistant} />)}
              </div>
            )}
          </AssistantMessage>
        );
      })}

      {busy && (
        <AssistantMessage>
          <p className="flex items-center gap-2 pt-0.5 text-[15px] font-medium text-white/60">
            <LoaderCircle className="size-4 motion-safe:animate-spin text-[#ff7a5c]" aria-hidden />
            {step ?? "Working"}…
          </p>
        </AssistantMessage>
      )}

      {failure && !busy && (
        <AssistantMessage avatar={last?.role !== "assistant"}>
          <div className="flex flex-col gap-3 rounded-lg border border-red-400/20 bg-red-500/[0.05] p-4">
            <p className="flex items-start gap-2 text-[15px] font-medium text-red-100">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
              {failure.message}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={() => {
                  assistant.dismissFailure();
                    void assistant.send(failure.text, failure.attachment, failure.intent);
                }}
                disabled={assistant.blocked}
              >
                <RefreshCcw className="size-3.5" aria-hidden /> Try again
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/applications">Do it by hand</Link>
              </Button>
            </div>
          </div>
        </AssistantMessage>
      )}

      <div ref={end} className="h-px scroll-mb-[var(--chat-composer-clearance,12rem)] md:scroll-mb-[var(--chat-composer-clearance,9rem)]" />
      <p className="sr-only" aria-live="polite" role="status">
        {announcement}
      </p>
    </div>
  );
}
