// What a test report still needs, per tab. Used for the tab markers and the
// "Save anyway?" check - it never blocks saving (a tester may need to save a
// partial report and come back).

export type ReportTab = 'Device' | 'Initial' | 'Repairs'
export type ReportIssue = { tab: ReportTab; message: string }

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- report fields are a loose record
type Form = Record<string, any>

const filled = (v: unknown) => v !== undefined && v !== null && String(v).trim() !== ''
const yes = (v: unknown) => v === true || v === 1 || v === '1'

const DC = ['DC', 'DCDA', 'DCDAII']
const RP = ['RP', 'RPDA', 'RPDAII']
const VB = ['PVB', 'SVB', 'AVB']

export function reportIssues(f: Form): ReportIssue[] {
  const issues: ReportIssue[] = []
  const add = (tab: ReportTab, message: string) => issues.push({ tab, message })

  if (!filled(f.serial_number)) add('Device', 'Serial number')
  if (!filled(f.type)) add('Device', 'Assembly type')
  if (!filled(f.size)) add('Device', 'Size')

  // a removed assembly or an air gap has no test readings
  if (String(f.state || '').toUpperCase() === 'REMOVED' || f.type === 'AG' || !filled(f.type)) return issues

  // ---- initial test ----
  if (yes(f.initialTest_pass) && yes(f.initialTest_fail)) add('Initial', 'Initial test is marked both Pass and Fail')
  else if (!yes(f.initialTest_pass) && !yes(f.initialTest_fail)) add('Initial', 'Initial test result (Pass or Fail)')

  if (DC.includes(f.type)) {
    if (!filled(f.RPA1_psid)) add('Initial', 'Check #1 PSID')
    if (!filled(f.RPA2_psid)) add('Initial', 'Check #2 PSID')
  } else if (RP.includes(f.type)) {
    if (!filled(f.RPA_pressdrop)) add('Initial', 'Relief valve pressdrop')
    if (!filled(f.RPA_opened_at) && !yes(f.RPA_did_not_open)) add('Initial', 'Relief valve: opened at, or "did not open"')
  } else if (VB.includes(f.type)) {
    if (!filled(f.VB_air_opened_at) && !yes(f.VB_air_didNotOpen)) add('Initial', 'Air inlet: opened at, or "did not open"')
    if (!filled(f.VB_check_pressdrop) && !yes(f.VB_check_failed)) add('Initial', 'Check valve pressdrop, or "failed"')
  }

  // ---- repairs: only after a failed initial test ----
  if (yes(f.initialTest_fail)) {
    if (yes(f.repair_pass) && yes(f.repair_fail)) add('Repairs', 'Repair test is marked both Pass and Fail')
    else if (!yes(f.repair_pass) && !yes(f.repair_fail)) add('Repairs', 'Repair test result (Pass or Fail)')
  }

  return issues
}

export const tabHasIssues = (issues: ReportIssue[], tab: ReportTab) => issues.some((i) => i.tab === tab)
