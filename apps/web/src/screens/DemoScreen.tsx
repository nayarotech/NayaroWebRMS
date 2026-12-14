import { useEffect, type JSX } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { SiteFooter, SiteHeader, TrialButton, siteContainer } from '@/components/marketing/SiteChrome';
import { cn } from '@/lib/utils';

const DEMO_VIDEO_ID = '8yhyDYGpUH0';

/** The public video walkthrough is available without signing in. */
export function DemoScreen(): JSX.Element {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'Watch demo · Nayaro RMS';
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    return () => {
      document.title = previousTitle;
    };
  }, []);

  return (
    <div className="bg-base text-text min-h-dvh">
      <a
        href="#main-content"
        className="bg-accent sr-only z-50 rounded-control px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <SiteHeader />
      <main id="main-content" className={cn(siteContainer, 'py-10 sm:py-12')}>
        <section aria-labelledby="demo-heading" className="mx-auto max-w-5xl">
          <h1
            id="demo-heading"
            className="font-display text-[2.25rem] leading-[1.04] font-bold text-balance sm:text-[3.25rem]"
          >
            See Nayaro RMS in action.
          </h1>
          <p className="text-text-2 mt-4 text-[17px] leading-relaxed sm:text-[18px]">
            Take a closer look at Nayaro RMS before starting your free trial.
          </p>
          <div className="border-border-3 mt-7 aspect-video overflow-hidden rounded-panel border bg-black">
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${DEMO_VIDEO_ID}?rel=0&playsinline=1`}
              title="Nayaro RMS workflow demo"
              width={1280}
              height={720}
              className="block h-full w-full border-0"
              allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
            <a
              href={`https://www.youtube.com/watch?v=${DEMO_VIDEO_ID}`}
              target="_blank"
              rel="noreferrer"
              className="text-muted hover:text-text focus-visible:ring-accent/40 inline-flex min-h-11 items-center gap-1.5 rounded-control text-[14px] font-medium underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
              aria-label="Watch on YouTube (opens in a new tab)"
            >
              Watch on YouTube
              <ArrowUpRight size={16} aria-hidden />
            </a>
            <TrialButton />
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
