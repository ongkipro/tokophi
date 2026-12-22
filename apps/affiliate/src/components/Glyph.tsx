import { ICON_PATHS, type IconName } from "./icon-paths";

/** Icon.astro for React islands. The markup is this app's own constant, never input. */
export function Glyph({ name, className = "size-4 shrink-0" }: { name: IconName; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: ICON_PATHS[name] }} />
  );
}
