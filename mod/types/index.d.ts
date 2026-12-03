/** The turn that already got its one heads-up (ADR-009). */
export type HeadsUpReportedTurn = string
/** True while a check's fork has not answered, so checks never overlap. */
export type HeadsUpIsChecking = boolean
/** The findings already reported in this session, each as its quoted line. */
export type HeadsUpReported = string[]

declare module 'claude-code' {
  interface PluginState {
    'heads-up': {
      reportedTurn: HeadsUpReportedTurn
      isChecking: HeadsUpIsChecking
      reported: HeadsUpReported
    }
  }
}
