import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Combines class names using clsx and tailwind-merge
 * This function deduplicates Tailwind classes and merges them properly
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

