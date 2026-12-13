import type { JSX, ReactNode } from 'react';
import { Link } from 'react-router';
import { Check } from 'lucide-react';
import { RmsWordmark } from '@/components/brand/Brand';
import counterPhoto from '@/assets/photos/khaja-ghar-counter-kathmandu.jpg';
import { NayaroAttribution } from './NayaroBrand';

const PROMISES = [
  'Orders reach the kitchen the moment you tap Send.',
  'Bills carry VAT, service charge and PAN, numbered by fiscal year.',
  'Every void, refund and discount is kept, with who and why.',
];

/**
 * Sign-in and registration. The left column is the restaurant: a real
 * Kathmandu counter, and three things the product does, set on the grid.
 * The form sits on warm white. Below 1024px only the form is shown.
 */
export function AuthLayout({ children }: { readonly children: ReactNode }): JSX.Element {
  return (
    <div className="bg-base grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <aside className="bg-surface-2 border-border hidden border-r lg:flex lg:flex-col">
        <div className="flex flex-1 flex-col px-10 pt-8 pb-10 xl:px-14">
          <Link to="/" aria-label="Nayaro RMS home" className="w-fit">
            <RmsWordmark size="lg" />
          </Link>

          <h2 className="font-display mt-auto max-w-md pt-10 text-[2.5rem] leading-[1.04] font-bold text-balance">
            Every table, every ticket, every rupee: on the record.
          </h2>
          <p lang="ne" className="text-muted mt-3 max-w-md text-[15px]">
            टेबलदेखि बिलसम्म, सबै काम एउटै ठाउँमा।
          </p>
          <ul className="border-border-3 mt-8 max-w-md space-y-3 border-t pt-6">
            {PROMISES.map((text) => (
              <li key={text} className="text-text-2 flex gap-3 text-[14px]">
                <Check aria-hidden size={16} strokeWidth={2.25} className="text-accent mt-0.5 shrink-0" />
                {text}
              </li>
            ))}
          </ul>
        </div>
        <figure className="relative h-[38vh] min-h-56 overflow-hidden">
          <img
            src={counterPhoto}
            alt="The counter of a khaja ghar in Kathmandu during service"
            className="size-full object-cover"
          />
          <figcaption className="absolute right-4 bottom-3 rounded-control bg-black/55 px-2 py-1 text-[11px] text-white">
            Kathmandu · photo by Dipesh Manandhar
          </figcaption>
        </figure>
        <NayaroAttribution className="text-muted px-10 py-4 text-caption xl:px-14" />
      </aside>

      <main className="flex flex-col px-5 py-8 sm:px-10">
        <Link to="/" aria-label="Nayaro RMS home" className="mb-8 w-fit lg:hidden">
          <RmsWordmark />
        </Link>
        <div className="mx-auto my-auto w-full max-w-[420px]">{children}</div>
      </main>
    </div>
  );
}
