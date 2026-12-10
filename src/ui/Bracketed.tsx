import type { ReactNode } from 'react';

/** A section label framed by brackets: [ BODIES ]. The brackets are decoration, hidden from screen readers. */
export function Bracketed({ children }: { children: ReactNode }) {
  return (
    <>
      <span className="bracket" aria-hidden="true">[ </span>
      {children}
      <span className="bracket" aria-hidden="true"> ]</span>
    </>
  );
}
