/**
 * What may be said about something that broke. Errors can repeat anything a Family typed, and
 * their private links, so nothing is scrubbed: a report is built from this short list, and all
 * else is left out. Phones use it before sending, and the server again before passing it on.
 */
export type Problem = Readonly<{
  name: string;
  message: string;
  /** The function on our server that failed, such as `points:save`. */
  server?: string;
  /** Where in our own code, latest call first. */
  frames: readonly Frame[];
}>;
type Frame = Readonly<{ at: string; file: string; line: number; column: number }>;

const LEFT_OUT = "(left out)";
const MAX_FRAMES = 30;

const NAMES: ReadonlySet<string> = new Set([
  "Error", "TypeError", "ReferenceError", "RangeError", "SyntaxError", "URIError", "EvalError",
  "AggregateError", "ConvexError", "AbortError", "NetworkError", "NotAllowedError",
  "NotFoundError", "NotReadableError", "NotSupportedError", "InvalidStateError",
  "QuotaExceededError", "SecurityError", "TimeoutError", "DataError", "EncodingError",
]);

/** The part of a message that each of these finds is all that is kept of it. */
const PHRASES: readonly RegExp[] = [
  /Cannot (?:read|set) propert(?:y|ies) of (?:undefined|null)/,
  /(?:undefined|null) is not (?:an object|a function|iterable)/,
  /is not a function/,
  /is not defined/,
  /Can't find variable/,
  /Maximum call stack size exceeded/,
  /is not valid JSON/,
  /Minified React error #\d{1,4}\b/,
  /Failed to fetch dynamically imported module/,
  /Failed to fetch/,
  /Load failed/,
  /NetworkError when attempting to fetch resource/,
  /Connection lost while (?:action|mutation) was in flight/,
  /Asking for a (?:photo|recording) failed: \d{3}\b/,
  /AssemblyAI (?:refused a token: \d{3}\b|could not be reached|gave no token)/,
  /Server Error/,
  /ArgumentValidationError/,
  /ReturnsValidationError/,
  /Could not find public function/,
];

const SERVER_FUNCTION = /^[A-Za-z]{1,30}:[A-Za-z]{1,30}$/;
const FUNCTION = /^[\w$.]{1,60}$/;
/** Our own files, as built for the website or served during development. */
const FILE = /^(?!.*\.\.)\/(?:assets|src|convex)\/[\w./-]{1,120}\.(?:js|ts|tsx)$/;

export function safeMessage(message: string): string {
  for (const phrase of PHRASES) {
    const found = phrase.exec(message);
    if (found) return found[0];
  }
  return LEFT_OUT;
}

/** `null` when it happened only in someone else's code, such as a browser extension. */
export function describeError(error: unknown, site: string): Problem | null {
  if (!(error instanceof Error)) return { name: "Error", message: LEFT_OUT, frames: [] };
  const calls = callsIn(error);
  const frames = calls.flatMap((call) => frameFor(call, site)).slice(0, MAX_FRAMES);
  if (calls.length > 0 && frames.length === 0) return null;
  const server = /\[CONVEX [QMA]\(([^)]*)\)\]/.exec(error.message)?.[1];
  return {
    name: NAMES.has(error.name) ? error.name : "Error",
    message: safeMessage(error.message),
    ...(server && SERVER_FUNCTION.test(server) ? { server } : {}),
    frames,
  };
}

type Call = Readonly<{ at: string; address: string; line: number; column: number }>;

/** Chrome writes `at name (address:1:2)`, iPhones and Firefox `name@address:1:2`. */
function callsIn({ stack = "", message }: Error): Call[] {
  // Some browsers start the stack with the message, whose lines could look like calls.
  const start = stack.indexOf(message);
  const hasMessageFirst = start >= 0 && /^\w*: $/.test(stack.slice(0, start));
  const calls = hasMessageFirst ? stack.slice(start + message.length) : stack;
  return calls.split("\n").flatMap((line) => {
    const found =
      /^\s*at (?:(.*?) \()?(\S+):(\d+):(\d+)\)?$/.exec(line.replace(/^(\s*at )async /, "$1")) ??
      /^(.*?)@(\S+):(\d+):(\d+)$/.exec(line);
    if (!found) return [];
    const [, at = "", address = "", row, column] = found;
    return [{ at, address, line: Number(row), column: Number(column) }];
  });
}

function frameFor({ at, address, line, column }: Call, site: string): Frame[] {
  if (!address.startsWith(`${site}/`)) return [];
  const file = address.slice(site.length).replace(/[?#].*$/, "");
  if (!FILE.test(file)) return [];
  // `new Desk`, `Object.stop [as onClick]` and `async*load`.
  const name = at.replace(/^new |^async\*| \[as [\w$]+\]$/g, "");
  return [{ at: FUNCTION.test(name) ? name : "?", file, line, column }];
}

/** For what arrives at the server, where anyone can send anything. `null` if it isn't a report. */
export function checkProblem(sent: unknown): Problem | null {
  if (!isRecord(sent)) return null;
  const { name, message, server, frames } = sent;
  if (typeof name !== "string" || !NAMES.has(name)) return null;
  if (typeof message !== "string" || safeMessage(message) !== message) return null;
  if (server !== undefined && !(typeof server === "string" && SERVER_FUNCTION.test(server))) return null;
  if (!Array.isArray(frames) || frames.length > MAX_FRAMES) return null;
  const checked = frames.map(checkFrame);
  if (!checked.every((frame) => frame !== null)) return null;
  return { name, message, ...(server === undefined ? {} : { server }), frames: checked };
}

function checkFrame(sent: unknown): Frame | null {
  if (!isRecord(sent)) return null;
  const { at, file, line, column } = sent;
  if (typeof at !== "string" || !(at === "?" || FUNCTION.test(at))) return null;
  if (typeof file !== "string" || !FILE.test(file)) return null;
  if (!isPosition(line) || !isPosition(column)) return null;
  return { at, file, line, column };
}

function isPosition(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 0 && Number(value) < 10_000_000;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
