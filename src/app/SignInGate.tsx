import type { ComponentChildren } from 'preact';
import { useSignInChanged } from '../lib/student';

/**
 * Shows `children` while the storage belongs to this page's student. Once they sign out, or someone else signs
 * in, in another tab, the dashboard is taken away (its loads stop with it): a page left open must not show the
 * first student's data to whoever sits down next. Only a reload shows the dashboard of the student signed in now.
 */
export function SignInGate({ children }: { children: ComponentChildren }) {
  if (!useSignInChanged()) return <>{children}</>;
  return (
    <div class="reloading" role="alert">
      <p>Přihlášení do IS se změnilo, proto se tady už nic nezobrazuje.</p>
      <button class="btn" onClick={() => location.reload()}>
        Načíst znovu
      </button>
    </div>
  );
}
