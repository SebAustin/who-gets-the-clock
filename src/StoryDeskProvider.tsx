import { useAction } from "convex/react";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { api } from "../convex/_generated/api";
import { StoryDesk } from "./lib/storyDesk";
import { clock } from "./lib/words";

type Desk = Readonly<{ desk: StoryDesk; askForToken: () => Promise<string> }>;
const DeskContext = createContext<Desk | null>(null);

/** Goes around everything that changes when the Family moves on, so begun Stories survive it. */
export function StoryDeskProvider({ secret, children }: { secret: string; children: ReactNode }) {
  const newToken = useAction(api.voice.newToken);
  const [desk] = useState(() => new StoryDesk());
  useEffect(() => () => desk.close(), [desk]);
  const askForToken = async () => (await newToken({ secret })).token;
  return (
    <DeskContext value={{ desk, askForToken }}>
      {children}
      <RecordingBar desk={desk} />
    </DeskContext>
  );
}

/** Always in sight while the microphone is on, even if the Object is not. */
function RecordingBar({ desk }: { desk: StoryDesk }) {
  const running = useSyncExternalStore(desk.subscribe, () => desk.running());
  if (!running) return null;
  return (
    <section className="recording-bar" aria-label="The microphone is on">
      <p aria-hidden="true">Recording {clock(running.telling.seconds)}</p>
      <button type="button" onClick={() => desk.stop(running.objectId)}>
        Stop
      </button>
    </section>
  );
}

/** What is being told about this Object, and everything that can be done with it. */
export function useTelling(objectId: string) {
  const context = useContext(DeskContext);
  if (!context) throw new Error("Wrap the page in StoryDeskProvider");
  const { desk, askForToken } = context;
  const telling = useSyncExternalStore(desk.subscribe, () => desk.at(objectId));
  return {
    telling,
    open: () => desk.open(objectId),
    record: () => void desk.record(objectId, askForToken),
    stop: () => desk.stop(objectId),
    write: (words: string) => desk.write(objectId, words),
    clear: () => desk.clear(objectId),
  };
}
