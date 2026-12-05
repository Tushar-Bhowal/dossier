"use client";

import { useRef } from "react";
import { motion, useScroll, useTransform } from "motion/react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { LightRays } from "@/components/ui/light-rays";
import { NoiseTexture } from "@/components/ui/noise-texture";
import { AnimatedShinyText } from "@/components/ui/animated-shiny-text";
import { Accent, Container } from "../SectionHeading";
import { PrimaryButton, SecondaryButton } from "../Buttons";
import { EASE_OUT } from "../motion/Reveal";
import { RoadmapDemo } from "../mocks/RoadmapDemo";
import { Embers } from "../motion/Embers";

const LINES: { text: string; accent?: boolean }[][] = [
  [{ text: "Interview" }, { text: "prep" }, { text: "for" }, { text: "any" }, { text: "role," }],
  [{ text: "researched", accent: true }, { text: "for" }, { text: "you." }],
];

// CSS rather than motion: the headline must paint on the first frame, before any JavaScript runs.
function Word({ text, accent, i }: { text: string; accent?: boolean; i: number }) {
  return (
    <span
      className="inline-block animate-[word-in_0.8s_cubic-bezier(0.22,1,0.36,1)_both] motion-reduce:animate-none"
      style={{ animationDelay: `${0.1 + i * 0.06}s` }}
    >
      {accent ? <Accent>{text}</Accent> : text}
    </span>
  );
}

export function Hero() {
  const demoRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: demoRef, offset: ["start end", "start 30%"] });
  const rotateX = useTransform(scrollYProgress, [0, 1], [14, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [0.95, 1]);

  let wordIndex = 0;

  return (
    <section className="relative overflow-hidden pb-24 pt-28 sm:pb-36 sm:pt-36 lg:pt-40">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute left-1/2 top-0 h-[640px] w-[1200px] max-w-[200vw] -translate-x-1/2 bg-[radial-gradient(ellipse_45%_55%_at_50%_0%,rgba(255,96,48,0.30),rgba(255,96,48,0.08)_45%,transparent_75%)]" />
        <LightRays
          color="rgba(255, 96, 48, 0.24)"
          count={8}
          blur={40}
          speed={16}
          length="75vh"
          className="[mask-image:linear-gradient(to_bottom,black_30%,transparent_80%)]"
        />
        <Embers className="absolute inset-0 size-full" count={70} />
        <NoiseTexture className="opacity-[0.18] mix-blend-overlay dark:opacity-[0.18]" frequency={0.7} />
        <div className="absolute inset-x-0 bottom-0 h-56 bg-gradient-to-b from-transparent to-background" />
      </div>

      <Container className="relative">
        <div className="sm:mx-5 lg:mx-9">
          <motion.a
            href="#resume-studio"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: EASE_OUT }}
            className="group mb-6 inline-flex items-center gap-2.5 rounded-lg py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring sm:mb-8"
          >
            <span className="font-semibold text-[#ff7a5c]">Next</span>
            <AnimatedShinyText className="mx-0 text-white/75 motion-reduce:animate-none dark:text-white/75" shimmerWidth={80}>
              Resume Studio, in any language
            </AnimatedShinyText>
            <ArrowRight
              className="size-3.5 shrink-0 text-white/60 transition-transform group-hover:translate-x-0.5"
              aria-hidden
            />
          </motion.a>

          <div className="grid gap-6 lg:grid-cols-[1.7fr_1fr] lg:items-start lg:gap-10">
            <h1 className="text-balance text-[clamp(2.25rem,8vw,3.5rem)] font-semibold leading-[1.04] tracking-[-0.05em] text-white lg:text-[clamp(2.75rem,4.4vw,3.5rem)]">
              {LINES.map((line, li) => (
                <span key={li} className="block">
                  {line.map((w, wi) => (
                    <span key={wi}>
                      <Word text={w.text} accent={w.accent} i={wordIndex++} />
                      {wi < line.length - 1 && " "}
                    </span>
                  ))}
                </span>
              ))}
            </h1>

            <div className="max-w-[26rem] lg:pt-3">
              <p className="text-pretty text-[17px] leading-relaxed text-white/70 sm:text-lg">
                Roleground studies how real companies hire, then turns it into a roadmap, practice, a mock interview
                that tells you the truth, and a resume that fits the job.
              </p>

              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.8, ease: EASE_OUT, delay: 0.45 }}
                className="mt-5 flex flex-wrap gap-3"
              >
                <PrimaryButton href="/login?mode=register" size="sm">
                  Start free <ArrowUpRight className="size-4" aria-hidden />
                </PrimaryButton>
                <SecondaryButton href="#how" size="sm">
                  See how it works
                </SecondaryButton>
              </motion.div>

              <p className="mt-4 text-sm font-medium text-white/55">
                Free to start · No card needed · PDF export always free
              </p>
            </div>
          </div>
        </div>

        <div ref={demoRef} className="relative mt-16 w-full [perspective:1400px] sm:mt-20">
          <div
            aria-hidden
            className="pointer-events-none absolute left-1/2 top-[-60px] h-[1400px] w-[2400px] -translate-x-1/2 rounded-[50%] border-t border-white/[0.14] shadow-[0_-1px_40px_rgba(251,65,40,0.25)] [mask-image:linear-gradient(to_right,transparent_10%,black_35%,black_65%,transparent_90%)]"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -inset-x-16 -top-16 bottom-0 rounded-[50%] bg-[radial-gradient(ellipse_at_top,rgba(251,65,40,0.28),transparent_60%)] blur-2xl"
          />
          <motion.div
            style={{ rotateX, scale, transformOrigin: "50% 0%" }}
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1, ease: EASE_OUT, delay: 0.35 }}
            className="relative motion-reduce:!transform-none"
          >
            <RoadmapDemo />
          </motion.div>
        </div>
      </Container>
    </section>
  );
}
