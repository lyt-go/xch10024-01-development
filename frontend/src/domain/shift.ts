import type { EntryRow } from '@/data/types'
import { listRows } from '@/data/local-store'

export const MODULE = 'shift'
export const ENTITY = '班次交接'
export const NAME = '班次交接'
export const OPERATION_TERM = '确认出发'
export const CREDENTIAL_MODULE = 'credential'
export const FIELDS = ["出发人员", "接替人员", "交接地点", "登记编号", "负责人", "生效版本", "附注", "出发时刻", "出发路线", "实际路段", "第一站", "核查理由"]
export const REQUIRED_FIELDS = ["出发人员", "接替人员", "交接地点"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {
  "确认出发": "已确认",
  "提交确认": "待确认",
  "撤回记录": "已撤回",
}

/** 路况异常的通行状况写法：只有这些写法算「确认可通行」。 */
export const PASSABLE_STATUSES = ['可通行', '通行正常', '畅通', '已恢复通行']
/** 路况异常的通行状况写法：出现这些词就算确认封闭。 */
export const BLOCKED_STATUSES = ['封闭', '封路', '中断', '禁止通行', '不可通行', '塌方', '停用']

/** 一条可以走的步行路线（由若干路段接成，按路段编号识别，同名路线不合并）。 */
export type RouteOption = {
  /** 路段编号链，例如 ROUT-0003+ROUT-0004。 */
  code: string
  start: string
  end: string
  segments: string[]
  corridor: string[]
  firstStop: string
  eta: number
  /** 路段是否全部已确认、且没有已确认封闭的路况异常。 */
  available: boolean
  /** 被判封闭的路段编号。 */
  blocks: string[]
  /** 已确认可通行的路段编号。 */
  passing: string[]
  /** 不能通行时的原因。 */
  reason: string
}

export type BlockedHazard = {
  code: string
  road: string
  status: string
  time: string
  reason: string
}

/** 交接处待确认的通行判断，和本班要走的路线冲突时单列出来。 */
export type PendingConflict = {
  hazardId: number
  code: string
  road: string
  status: string
  time: string
  reason: string
}

export type HandoverConfirmation = {
  role: '原交接人员' | '改接人员'
  place: string
  person: string
  detail: string
}

export type DepartureCheck = {
  shiftId: number
  shift: EntryRow
  origin: string
  destination: string
  /** 班次是否还没出发。 */
  awaiting: boolean
  /** 交接处的待确认请求（待确认班次与待确认路况异常的编号）。 */
  pendingRequest: number[] | null
  /** 已确认可通行、但交接处仍有针对该路段的待确认请求的路线。 */
  availableWithPending: (RouteOption & { conflictIds: number[] })[]
  /** 这些待确认请求里，和本班可放行路线冲突的通行判断（按路段编号）。 */
  pendingConflicts: PendingConflict[]
  routes: RouteOption[]
  blocked: BlockedHazard[]
  handovers: HandoverConfirmation[]
  /** 锁定的出发凭据（已出发班次），直接取自交接记录，不随路况变化重算。 */
  archived: ArchiveSnapshot | null
  /** 可以放行的路线；同一终点时按预计耗时排序。 */
  allowed: RouteOption[]
  /** 受已确认封闭影响、不能放行的路线。 */
  shut: RouteOption[]
  /** 另一条同名路线：与封闭记录同名但路段编号不同的路线，用来按编号对照。 */
  sameNameRecords: { code: string; start: string; end: string; status: string; note: string; blocked: boolean; passing: boolean }[]
  /** 受这些封闭影响、还没出发的班次。 */
  affectsPending: number[]
  /** 已经出发、不受影响的班次（凭据仍可回溯）。 */
  alreadyDeparted: number[]
}

export type ArchiveSnapshot = {
  routeCode: string
  corridor: string
  firstStop: string
  reason: string
  basis: string
  time: string
  credentialNo: string
}

function text(row: EntryRow, field: string): string {
  const value = row[field]
  return value === null || value === undefined ? '' : String(value).trim()
}

function statusWords(raw: string): string[] {
  return raw.split(/[\s,，、;；/|]+/).filter(Boolean)
}

/** 只按「通行状况」判断，避免备注里出现「上周封闭、现已可通行」这类描述时误判。 */
export function hazardPassable(row: EntryRow): boolean {
  const words = statusWords(text(row, '通行状况'))
  if (words.some((word) => BLOCKED_STATUSES.includes(word))) return false
  return words.some((word) => PASSABLE_STATUSES.includes(word))
}

export function hazardBlocked(row: EntryRow): boolean {
  const words = statusWords(text(row, '通行状况'))
  if (words.some((word) => BLOCKED_STATUSES.includes(word))) return true
  return text(row, '通行状况').includes('封闭')
}

/** 已经出发的班次：有出发凭据，或状态已确认且写了出发时刻。 */
export function hasDeparted(row: EntryRow): boolean {
  return Boolean(text(row, '出发凭据')) || (row.status === '已确认' && Boolean(text(row, '出发时刻')))
}

function routeRows(): EntryRow[] {
  return typeof window === 'undefined' ? [] : listRows('route')
}

function hazardRows(): EntryRow[] {
  return typeof window === 'undefined' ? [] : listRows('hazard')
}

function minutesOf(row: EntryRow): number {
  const explicit = text(row, '预计耗时')
  const match = explicit.match(/(\d+(?:\.\d+)?)/) ?? text(row, '路段长度').match(/(\d+(?:\.\d+)?)/)
  if (!match) return 0
  // 没有预计耗时的老数据，按每公里 20 分钟估算。
  return explicit
    ? Math.round(Number(match[1]))
    : Math.round(Number(match[1]) * 20)
}

function hazardCodes(row: EntryRow): string[] {
  return text(row, '登记编号').split(/[+、,，]/).map((part) => part.trim()).filter(Boolean)
}

function hazardsFor(code: string): EntryRow[] {
  return hazardRows().filter((row) => hazardCodes(row).includes(code) && text(row, 'status') === '已确认')
}

function segment(code: string): EntryRow | undefined {
  return routeRows().find((row) => text(row, '登记编号') === code)
}

function segmentLabel(code: string, from: string, to: string): string {
  return `${from} → ${to}（${code}）`
}

/**
 * 从出发地出发，把路段接成完整路线。
 * 只按路段编号连接：同名「北段」的另一条路线有不同编号，不会被一起判封闭。
 * 每条路段都要走它的起点、终点；能接上才是一条完整路线。
 */
function chainsFrom(origin: string): RouteOption[] {
  const rows = routeRows().filter((row) => text(row, 'status') === '已确认' && !row.abnormal)
  const results: RouteOption[] = []

  const walk = (
    node: string,
    used: EntryRow[],
    blocked: string[],
    passing: string[],
    passed: string[],
  ) => {
    const next = rows.filter(
      (row) =>
        text(row, '起始点位') === node &&
        !used.some((item) => text(item, '登记编号') === text(row, '登记编号')),
    )
    if (!next.length) {
      if (used.length) results.push(assemble(origin, used, blocked, passing, passed))
      return
    }
    for (const row of next) {
      const code = text(row, '登记编号')
      const matched = hazardsFor(code)
      const isBlocked = matched.some((item) => hazardBlocked(item))
      const isPassing = !isBlocked && matched.some((item) => hazardPassable(item))
      walk(
        text(row, '终止点位'),
        [...used, row],
        isBlocked ? [...blocked, code] : blocked,
        isPassing ? [...passing, code] : passing,
        isBlocked || isPassing ? [...passed, code] : passed,
      )
    }
  }

  walk(origin, [], [], [], [])
  // 同名同向的短链会被更长的链覆盖；同名不同编号的路线各自保留。
  return results
    .filter((option) => option.segments.length > 0)
    .filter(
      (option) =>
        !results.some(
          (other) =>
            other.start === option.start &&
            other.end === option.end &&
            other.segments.length > option.segments.length,
        ),
    )
    .sort((a, b) => a.eta - b.eta)
}

function assemble(origin: string, used: EntryRow[], blocked: string[], passing: string[], passed: string[]): RouteOption {
  const corridor = used.map((row) => segmentLabel(text(row, '登记编号'), text(row, '起始点位'), text(row, '终止点位')))
  const end = text(used[used.length - 1], '终止点位')
  const eta = used.reduce((sum, row) => sum + minutesOf(row), 0)
  const segments = used.map((row) => text(row, '登记编号'))
  // 第一站取路上第一个有人接应的落脚点（东门 / 林站）；没有就取第一个中途点，单段路线取终点。
  const stops = used.slice(0, -1).map((row) => text(row, '终止点位'))
  const waiting = new Set(handoverConfirmations().map((item) => item.place))
  const firstStop = stops.find((stop) => waiting.has(stop)) ?? stops[0] ?? end
  const available = passed.length === used.length && blocked.length === 0
  const unchecked = used.filter((row) => !passed.includes(text(row, '登记编号')))
  const reason = blocked.length
    ? `路段 ${blocked.join('、')} 已被已确认的路况异常封闭`
    : unchecked.length
      ? `路段 ${unchecked.join('、')} 还没有已确认的通行记录，核查不足`
      : ''
  return { code: segments.join('+'), start: origin, end, segments, corridor, firstStop, eta, available, blocks: blocked, passing, reason }
}

export function routeOptions(origin: string): RouteOption[] {
  if (typeof window === 'undefined') return []
  return chainsFrom(origin)
}

/** 按路段编号列出每条路线：同名路线在这里各自一行，不会被合并。 */
export function routeLedger(): { code: string; start: string; end: string; status: string; note: string; blocked: boolean; passing: boolean }[] {
  if (typeof window === 'undefined') return []
  return routeRows().map((row) => {
    const code = text(row, '登记编号')
    const matched = hazardsFor(code)
    return {
      code,
      start: text(row, '起始点位'),
      end: text(row, '终止点位'),
      status: text(row, 'status'),
      note: text(row, '附注'),
      blocked: matched.some((item) => hazardBlocked(item)),
      passing: matched.some((item) => hazardPassable(item)),
    }
  })
}

export function blockedHazards(): BlockedHazard[] {
  if (typeof window === 'undefined') return []
  return hazardRows()
    .filter((row) => text(row, 'status') === '已确认' && hazardBlocked(row))
    .map((row) => ({
      code: hazardCodes(row)[0] ?? '',
      road: text(row, '道路名称'),
      status: text(row, '通行状况'),
      time: text(row, '发现时刻'),
      reason: text(row, '附注'),
    }))
}

/** 交接处的确认请求：待确认的班次、待确认的路况异常。 */
export function pendingHandoverRequests(shiftId?: number): number[] {
  if (typeof window === 'undefined') return []
  const pending: number[] = []
  for (const row of listRows('shift')) {
    if (shiftId !== undefined && Number(row.id) === shiftId) continue
    if (text(row, 'status') === '待确认') pending.push(Number(row.id))
  }
  for (const row of listRows('hazard')) {
    if (text(row, 'status') === '待确认') pending.push(Number(row.id))
  }
  return pending
}

/** 待确认的路况异常里，涉及指定路段编号的那些请求。 */
export function pendingConflictsFor(route: { segments: string[] } | undefined): PendingConflict[] {
  if (!route || typeof window === 'undefined') return []
  return hazardRows()
    .filter((row) => text(row, 'status') === '待确认')
    .map((row) => ({
      hazardId: Number(row.id),
      code: hazardCodes(row)[0] ?? '',
      road: text(row, '道路名称'),
      status: text(row, '通行状况'),
      time: text(row, '发现时刻'),
      reason: text(row, '附注'),
    }))
    .filter((item) => route.segments.includes(item.code))
}

export function handoverConfirmations(): HandoverConfirmation[] {
  return [
    { role: '原交接人员', place: '东门', person: '己', detail: '原交接人员仍在东门等候；南段先到东门，可直接完成原位交接。' },
    { role: '改接人员', place: '林站', person: '庚', detail: '改接人员已在林站就位；林站绕线先到林站，改接后再往终点。' },
  ]
}

/** 已出发班次的出发凭据快照：直接从交接记录读取，不按现在的路况重算。 */
export function archivedSnapshot(row: EntryRow): ArchiveSnapshot | null {
  if (!hasDeparted(row)) return null
  return {
    routeCode: text(row, '出发路线'),
    corridor: text(row, '实际路段'),
    firstStop: text(row, '第一站'),
    reason: text(row, '核查理由'),
    basis: text(row, '核查依据'),
    time: text(row, '出发时刻'),
    credentialNo: text(row, '出发凭据'),
  }
}

export function departureCheck(shiftId: number): DepartureCheck | undefined {
  if (typeof window === 'undefined') return undefined
  const shiftRow = listRows('shift').find((row) => Number(row.id) === shiftId)
  if (!shiftRow) return undefined
  const origin = text(shiftRow, '交接地点')
  const routes = routeOptions(origin)
  const blocked = blockedHazards()
  const pending = pendingHandoverRequests(shiftId)
  const archived = archivedSnapshot(shiftRow)

  const confirmedPassable = routes.filter((route) => route.available)
  const pendingConflicts = routes.flatMap((route) => pendingConflictsFor(route))
  const availableWithPending = confirmedPassable
    .map((route) => ({ ...route, conflictIds: pendingConflictsFor(route).map((item) => item.hazardId) }))
    .filter((route) => route.conflictIds.length)
  const allowed = confirmedPassable.filter(
    (route) => !availableWithPending.some((item) => item.code === route.code),
  )
  const shut = routes.filter((route) => !route.available)
  // 同名路线按路段编号对照：与封闭记录同名、但不是同一编号的路线各自列出。
  const sameNameRecords = routeLedger().filter((item) =>
    blocked.some((hazard) => hazard.road && item.note.includes(hazard.road) && !item.blocked),
  )
  const destination = allowed[0]?.end ?? routes[0]?.end ?? ''

  // 北段封闭只影响还没出发的班次；已经出发的班次仍按当时的出发凭据留存。
  const affectsPending: number[] = []
  const alreadyDeparted: number[] = []
  for (const row of listRows('shift')) {
    if (Number(row.id) === shiftId) continue
    const usedCode = text(row, '出发路线')
    if (!usedCode) continue
    const touched = blocked.some((item) => usedCode.split('+').map((part) => part.trim()).includes(item.code))
    if (!touched) continue
    if (hasDeparted(row)) alreadyDeparted.push(Number(row.id))
    else affectsPending.push(Number(row.id))
  }

  return {
    shiftId,
    shift: shiftRow,
    origin,
    destination,
    awaiting: !hasDeparted(shiftRow),
    pendingRequest: pending.length ? pending : null,
    pendingConflicts,
    availableWithPending,
    routes,
    blocked,
    handovers: handoverConfirmations(),
    archived,
    sameNameRecords,
    allowed,
    shut,
    affectsPending,
    alreadyDeparted,
  }
}

/** 确认出发时调用：把实际路段、第一站和依据固化成出发凭据快照。 */
export function buildCredential(
  route: Pick<RouteOption, 'corridor' | 'firstStop'>,
  reason: string,
  basis: string,
  departureTime: string,
): Record<string, string> {
  return {
    实际路段: route.corridor.join('；'),
    第一站: route.firstStop,
    核查理由: reason.trim(),
    核查依据: basis,
    出发时刻: departureTime,
  }
}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}

export const shiftDomain = {
  MODULE,
  ENTITY,
  NAME,
  OPERATION_TERM,
  FIELDS,
  REQUIRED_FIELDS,
  STATUS_ORDER,
  ACTION_RULES,
  validate,
  actionTarget,
  domainSnapshot,
}
