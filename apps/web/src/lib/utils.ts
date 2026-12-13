import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * tailwind-merge only knows Tailwind's default scale. Without these, a size
 * token such as `text-body` is read as a text *colour* and silently removes
 * `text-white` from the same element (every primary button lost its label
 * colour that way). Keep this list in step with the @theme block in
 * styles/globals.css.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['display', 'title', 'heading', 'body', 'caption', 'overline'],
      font: ['sans', 'mono', 'serial', 'display'],
      radius: ['control', 'card', 'panel'],
      shadow: ['card', 'raised', 'overlay'],
      spacing: ['sidebar', 'sidebar-collapsed', 'topbar', 'touch'],
    },
  },
});

/** Merge Tailwind classes without conflicts. Required by shadcn/ui components. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
