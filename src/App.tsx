import { useSyncExternalStore } from "react";
import { FamilyPage } from "./FamilyPage";
import { DELETED_ROUTE, secretFromHash } from "./lib/links";
import { StartPage } from "./StartPage";

function onHashChange(notify: () => void) {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
}

export function App() {
  const hash = useSyncExternalStore(onHashChange, () => window.location.hash);
  const secret = secretFromHash(hash);
  // The key gives each link a fresh page, so nothing carries over between Siblings.
  return (
    <main>
      {secret === null ? (
        <StartPage hasDeleted={hash === DELETED_ROUTE} />
      ) : (
        <FamilyPage key={secret} secret={secret} />
      )}
    </main>
  );
}
