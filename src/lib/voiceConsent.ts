const CONSENT = "voice-consent";

/** Whether someone on this phone has agreed to have their voice turned into words. */
export function hasAgreed(): boolean {
  try {
    return window.localStorage.getItem(CONSENT) === "yes";
  } catch {
    return false;
  }
}

/** If the browser blocks storage, we simply ask again next time. */
export function rememberAgreement(): void {
  try {
    window.localStorage.setItem(CONSENT, "yes");
  } catch {
    // Asking twice is better than not asking.
  }
}
