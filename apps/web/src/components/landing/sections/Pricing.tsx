import { ArrowUpRight, Check, FileDown } from "lucide-react";
import { SecondaryButton } from "../Buttons";
import { Container, Section } from "../SectionHeading";
import { PremiumWaitlist } from "./PremiumWaitlist";

const FREE_FEATURES = ["Researched company kits", "Job-specific practice questions", "Application tracker"];
const PREMIUM_FEATURES = ["Higher company kit limits", "Role-specific prep roadmaps", "Graded mock interviews"];

function PlanFeatures({ features }: { features: string[] }) {
  return (
    <ul className="space-y-3 text-sm text-white/80 sm:text-[15px]">
      {features.map((feature) => (
        <li key={feature} className="flex items-center gap-3">
          <Check size={16} className="shrink-0 text-[#ff8c73]" aria-hidden />
          {feature}
        </li>
      ))}
    </ul>
  );
}

export function Pricing() {
  return (
    <Section id="pricing">
      <Container className="max-w-[1128px]">
        <header className="mb-8 grid gap-x-10 gap-y-4 sm:mb-12 md:grid-cols-[1.4fr_1fr] md:items-end">
          <div>
            <p className="mb-4 text-sm font-semibold text-[#ff8c73]">Pricing</p>
            <h2 className="text-balance text-4xl font-semibold leading-[1.06] tracking-[-0.05em] text-white sm:text-5xl lg:text-[56px]">
              Start with your next interview.
            </h2>
          </div>
          <p className="max-w-sm text-pretty text-base leading-relaxed text-white/70 sm:text-lg">
            Build a company kit for free. Get on the list for more practice when Premium opens.
          </p>
        </header>

        <div className="overflow-hidden rounded-lg border border-white/10 bg-[#0f0f0f]">
          <div className="grid md:grid-cols-[0.95fr_1.05fr]">
            <article className="flex flex-col gap-6 p-6 sm:p-9 lg:p-10">
              <h3 className="text-lg font-semibold text-white">Free</h3>
              <div>
                <p className="text-[52px] font-semibold leading-none tracking-[-0.06em] text-white lg:text-[64px]">$0</p>
                <p className="mt-3 text-sm text-white/65">Free to start · No card needed</p>
              </div>
              <PlanFeatures features={FREE_FEATURES} />
              <div className="mt-auto pt-2">
                <SecondaryButton href="/login?mode=register" className="w-full sm:w-auto">
                  Start free <ArrowUpRight size={17} aria-hidden />
                </SecondaryButton>
              </div>
            </article>

            <article className="group/premium relative isolate flex flex-col gap-6 overflow-hidden border-t border-white/10 bg-[radial-gradient(ellipse_at_top_right,rgba(251,65,40,0.16),transparent_65%)] p-6 sm:p-9 md:border-l md:border-t-0 lg:p-10">
              <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px overflow-hidden bg-primary/20">
                <div className="absolute inset-y-0 right-0 w-2/3 bg-linear-to-l from-[#ff8c73] to-transparent opacity-65 motion-safe:transition-[transform,opacity] motion-safe:duration-700 group-focus-within/premium:opacity-100 group-hover/premium:opacity-100 motion-safe:group-focus-within/premium:-translate-x-1/2 motion-safe:group-hover/premium:-translate-x-1/2" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <h3 className="text-lg font-semibold text-white">Premium</h3>
                <p className="text-sm font-medium text-[#ffab99]">Waitlist open</p>
              </div>
              <div>
                <p className="flex flex-wrap items-baseline gap-x-3 text-white">
                  <span className="text-[52px] font-semibold leading-none tracking-[-0.06em] lg:text-[64px]">$12</span>
                  <span className="text-sm text-white/65">USD / month</span>
                </p>
                <p className="mt-3 text-sm text-white/65">Planned price at launch</p>
              </div>
              <PlanFeatures features={PREMIUM_FEATURES} />
              <div className="mt-auto pt-2">
                <PremiumWaitlist />
                <noscript>
                  <p className="text-sm text-white/70">Enable JavaScript to join the Premium waitlist.</p>
                </noscript>
              </div>
            </article>
          </div>

          <div className="flex items-start gap-3 border-t border-white/10 bg-white/[0.025] px-6 py-4 text-sm leading-relaxed text-white/65 sm:px-9 lg:px-10">
            <FileDown size={17} className="mt-0.5 shrink-0 text-[#ff8c73]" aria-hidden />
            <p><strong className="font-semibold text-white/90">Resume exports stay free.</strong> PDF and Word, without watermarks.</p>
          </div>
        </div>
      </Container>
    </Section>
  );
}
