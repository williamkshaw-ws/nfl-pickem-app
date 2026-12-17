import { buildVenmoPayUrl } from "@/lib/payouts";

/**
 * Compact "pay the commissioner" link for page headers: Venmo's blue tile with a "V",
 * so it reads as Venmo without spelling the name out in a crowded header.
 */
export function VenmoPayButton({ handle, note, amount = 0 }: { handle: string; note: string; amount?: number }) {
  return (
    <a
      href={buildVenmoPayUrl(handle, amount, note)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center justify-center w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-[#008cff] hover:bg-[#0074d4] text-white shadow-xs transition shrink-0 cursor-pointer"
      title={`Pay commissioner on Venmo (@${handle})`}
      aria-label={`Pay commissioner on Venmo (@${handle})`}
    >
      <span className="text-sm sm:text-base font-black italic leading-none -ml-px" aria-hidden="true">
        V
      </span>
    </a>
  );
}
