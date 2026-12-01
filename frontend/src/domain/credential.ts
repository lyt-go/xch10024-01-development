import type { EntryRow } from '@/data/types'

export const MODULE = 'credential'
export const ENTITY = '出发凭据'
export const NAME = '出发凭据'
export const OPERATION_TERM = '留档'
export const FIELDS = ["班次编号", "出发人员", "出发时刻", "实际路段", "第一站", "核查理由", "核查依据", "凭据编号"]
export const REQUIRED_FIELDS = ["班次编号", "出发人员", "实际路段", "第一站", "核查理由"]
export const STATUS_ORDER = ["已留档"]
export const ACTION_RULES: Record<string, string> = {}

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
    artifact: `${ENTITY}记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: { 已留档: rows.length },
  }
}
