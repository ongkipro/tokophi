import { ICON_PATHS, type IconName } from "./icon-paths";

/** A Lucide icon drawn inline (no icon dependency, no request). Decorative only: every use sits beside
 *  a visible word or inside a control that carries its own `aria-label`, hence `aria-hidden`. Usable
 *  from an Astro page (rendered static) and inside a hydrated island alike. */
export default function Icon({ name, className = "size-4 shrink-0" }: { name: IconName; className?: string }) {
  return (
    <svg className={className} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: ICON_PATHS[name] }} />
  );
}
