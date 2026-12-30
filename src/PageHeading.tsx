import { type ReactNode, useEffect, useRef } from "react";

const HEADING_ID = "page-heading";

/** For a control that is about to disappear: gives the keyboard somewhere to go. */
export function focusPageHeading(): void {
  document.getElementById(HEADING_ID)?.focus();
}

/** Takes focus when its page appears, so keyboard and screen reader users arrive with it. */
export function PageHeading({ children, isTag = false }: { children: ReactNode; isTag?: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <h1 id={HEADING_ID} ref={heading} tabIndex={-1} className={isTag ? "luggage" : undefined}>
      {children}
    </h1>
  );
}
