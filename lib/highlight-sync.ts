type Granularity = "day" | "week" | "month"

export type HighlightState = {
  enabled: boolean
  granularity: Granularity
  range: { start: Date; end: Date } | null
}

const listeners = new Set<(s: HighlightState) => void>()

const state: HighlightState = {
  enabled: false,
  granularity: "day",
  range: null,
}

const notify = () => {
  for (const l of Array.from(listeners)) l({ ...state })
}

export const highlightSync = {
  subscribe(fn: (s: HighlightState) => void) {
    listeners.add(fn)
    fn({ ...state })
    return () => {
      listeners.delete(fn)
    }
  },
  setEnabled(enabled: boolean) {
    state.enabled = enabled
    if (!enabled) state.range = null
    notify()
  },
  setGranularity(g: Granularity) {
    state.granularity = g
    notify()
  },
  setRange(start: Date, end: Date) {
    if (!state.enabled) return
    // Avoid noisy notifications if the range didn't change
    const prev = state.range
    if (prev && prev.start.getTime() === start.getTime() && prev.end.getTime() === end.getTime()) return
    state.range = { start, end }
    notify()
  },
  clear() {
    state.range = null
    notify()
  },
}
