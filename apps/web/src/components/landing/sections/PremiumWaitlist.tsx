"use client";

import { useState, type FormEvent } from "react";
import { ArrowRight, Check } from "lucide-react";
import { Input } from "@/components/ui/input";
import { ApiError, request } from "@/lib/api";
import { cn } from "@/lib/utils";
import { primaryButtonClass } from "../Buttons";

const MESSAGES = {
  idle: "Get a launch email. No payment details needed.",
  submitting: "Joining the waitlist…",
  joined: "You’re on the list. We’ll email you when Premium opens.",
  invalid: "Enter a valid email address.",
  error: "Couldn’t join the waitlist. Please try again.",
};

export function PremiumWaitlist() {
  const [status, setStatus] = useState<keyof typeof MESSAGES>("idle");
  const busy = status === "submitting";
  const joined = status === "joined";

  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || joined) return;
    const email = new FormData(event.currentTarget).get("email");
    setStatus("submitting");
    try {
      await request<void>("/premium-waitlist", { method: "POST", body: JSON.stringify({ email }) });
      setStatus("joined");
    } catch (error) {
      setStatus(error instanceof ApiError && error.status === 400 ? "invalid" : "error");
    }
  }

  return (
    <form method="post" onSubmit={join} className="[@media(scripting:none)]:hidden">
      <label htmlFor="premium-email" className="mb-2 block text-sm font-medium text-white/85">
        Email address
      </label>
      <div className="flex flex-col gap-2 min-[420px]:flex-row">
        <Input
          id="premium-email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          maxLength={254}
          required
          readOnly={busy || joined}
          aria-invalid={status === "invalid" || undefined}
          aria-describedby="premium-waitlist-status"
          onChange={() => {
            if (status === "invalid" || status === "error") setStatus("idle");
          }}
          className="h-12 min-w-0 flex-1 bg-black/25 placeholder:text-white/50"
        />
        <button
          type="submit"
          disabled={busy || joined}
          className={cn(primaryButtonClass, "h-12 shrink-0 whitespace-nowrap px-4 text-sm")}
        >
          {joined ? "Joined" : busy ? "Joining…" : "Join waitlist"}
          {joined ? <Check size={16} aria-hidden /> : <ArrowRight size={16} aria-hidden />}
        </button>
      </div>
      <p
        id="premium-waitlist-status"
        role="status"
        className={cn("mt-2.5 min-h-[1.25rem] text-sm text-white/65", {
          "text-[#ffab99]": status === "invalid" || status === "error",
        })}
      >
        {MESSAGES[status]}
      </p>
    </form>
  );
}
