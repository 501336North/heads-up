/** The turn that already got its one heads-up (ADR-009). */
export type HeadsUpReportedTurn = string
/** When the open check started (ms since the epoch), 0 when none is open, so checks never overlap (unless stuck). */
export type HeadsUpCheckStartedAt = number
/** The findings already reported in this session, each as its quoted line. */
export type HeadsUpReported = string[]

declare module 'claude-code' {
  interface PluginState {
    'heads-up': {
      reportedTurn: HeadsUpReportedTurn
      checkStartedAt: HeadsUpCheckStartedAt
      reported: HeadsUpReported
    }
  }
}
