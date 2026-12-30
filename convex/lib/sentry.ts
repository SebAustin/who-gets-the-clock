import type { Problem } from "./problems";

/** Convex gives functions their settings here, and nothing else of Node. */
declare const process: { env: Readonly<Record<string, string | undefined>> };

type Device = Readonly<{ browser: string; system: string }>;
const UNKNOWN: Device = { browser: "Unknown", system: "Unknown" };

/**
 * Passes a problem on to Sentry, from our server, so that Sentry never sees anyone's network
 * address. Does nothing without a `SENTRY_DSN`, and never fails: a report about something that
 * broke must not break anything else.
 */
export async function tellSentry(problem: Problem, device: Device = UNKNOWN): Promise<void> {
  const project = projectIn(process.env.SENTRY_DSN);
  if (!project) return;
  const eventId = crypto.randomUUID().replaceAll("-", "");
  const envelope = [
    { event_id: eventId, sent_at: new Date().toISOString() },
    { type: "event" },
    eventFor(problem, device, eventId),
  ];
  try {
    const response = await fetch(project.address, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_client=who-gets-the-clock/1.0, sentry_key=${project.key}`,
      },
      body: envelope.map((part) => `${JSON.stringify(part)}\n`).join(""),
    });
    if (!response.ok) console.error(`Sentry refused a report, with status ${response.status}`);
  } catch {
    console.error("Sentry could not be reached");
  }
}

function eventFor({ name, message, server, frames }: Problem, device: Device, eventId: string) {
  const site = process.env.CONVEX_SITE_URL ?? "";
  return {
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: "javascript",
    level: "error",
    tags: { ...device, ...(server ? { server_function: server } : {}) },
    sdk: { name: "who-gets-the-clock", version: "1.0", settings: { infer_ip: "never" } },
    exception: {
      values: [
        {
          type: name,
          value: server ? `${message} in ${server}` : message,
          ...(frames.length > 0 ? { stacktrace: { frames: framesFor(frames, site) } } : {}),
        },
      ],
    },
  };
}

/** Sentry wants the oldest call first. */
function framesFor(frames: Problem["frames"], site: string) {
  return frames.toReversed().map(({ at, file, line, column }) => ({
    function: at,
    filename: file,
    abs_path: `${site}${file}`,
    lineno: line,
    colno: column,
    in_app: true,
  }));
}

/** A DSN looks like `https://key@host/project`. */
function projectIn(dsn: string | undefined): { address: string; key: string } | null {
  if (!dsn || !URL.canParse(dsn)) return null;
  const { protocol, username, host, pathname } = new URL(dsn);
  const id = pathname.slice(1);
  if (!/^https?:$/.test(protocol) || !username || !/^\d+$/.test(id)) return null;
  return { address: `${protocol}//${host}/api/${id}/envelope/`, key: username };
}

/** Enough to find a phone like it, too little to recognise one. */
export function deviceFrom(userAgent: string): Device {
  // Android phones also call themselves Linux.
  const systems = ["iPhone", "iPad", "Android", "Windows", "Mac", "Linux"];
  const system = systems.find((name) => userAgent.includes(name)) ?? "Unknown";
  const known = [
    ["Edge", /Edg\w*\/(\d+)/],
    ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/],
    ["Samsung", /SamsungBrowser\/(\d+)/],
    ["Chrome", /(?:Chrome|CriOS)\/(\d+)/],
    ["Safari", /Version\/(\d+)[\d.]* .*Safari/],
  ] as const;
  for (const [name, pattern] of known) {
    const version = pattern.exec(userAgent)?.[1];
    if (version) return { browser: `${name} ${version}`, system };
  }
  return { browser: "Unknown", system };
}
