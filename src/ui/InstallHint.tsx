/** Safari on an iPhone or iPad, as opposed to the same site opened from the Home Screen. */
const inSafari = () =>
  navigator.maxTouchPoints > 0 && (navigator as Navigator & { standalone?: boolean }).standalone === false

/** The Home Screen copy has its own storage, so it is best added before importing anything. */
export const InstallHint = () =>
  inSafari() && (
    <p className="muted small">
      On an iPhone, open this from your Home Screen: tap Share, then <strong>Add to Home Screen</strong>. Safari can
      clear saved games if you don't visit for a week.
    </p>
  )
