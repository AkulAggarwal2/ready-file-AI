// An Escape that closed an open tooltip is spent. Quick exit (src/safety/QuickExit.tsx)
// skips it, so pressing Escape twice to close a definition doesn't also leave the
// site. Marked per event, so an Escape with no tooltip open still counts.
const handled = new WeakSet<Event>();

export function markEscapeHandled(event: Event): void {
  handled.add(event);
}

export function wasEscapeHandled(event: Event): boolean {
  return handled.has(event);
}
