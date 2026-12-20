/** 保留作者填写的日历日期。没有时区时，排序和订阅源统一使用 UTC，避免构建机器改变时间。 */
export function normalizePostDate(value?: string): string {
  const match =
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(
      value?.trim() || '',
    )
  if (!match) return ''
  const [, year, month, day, hour, minute, second, fraction, zone] = match
  const pad = (v: string) => v.padStart(2, '0')
  const date = year + '-' + pad(month) + '-' + pad(day)
  const midnight = new Date(date + 'T00:00:00Z')
  if (
    !Number(year) ||
    !Number.isFinite(+midnight) ||
    !midnight.toISOString().startsWith(date)
  )
    return ''
  if (!hour) return date
  if (+hour > 23 || +minute > 59 || +(second || 0) > 59) return ''
  const offset = zone?.replace(/^([+-]\d{2})(\d{2})$/, '$1:$2') || ''
  const time =
    pad(hour) + ':' + minute + (second ? ':' + second + (fraction || '') : '')
  if (!Number.isFinite(Date.parse(date + 'T' + time + (offset || 'Z'))))
    return ''
  return date + (zone || value?.includes('T') ? 'T' : ' ') + time + offset
}

export function postDate(value?: string): Date | undefined {
  const date = normalizePostDate(value)
  if (!date) return undefined
  const iso = date.replace(' ', 'T')
  return new Date(
    iso.length === 10 || /(?:Z|[+-]\d\d:\d\d)$/.test(iso) ? iso : iso + 'Z',
  )
}

export function newestFirst(a: { date: string }, b: { date: string }) {
  return (
    (postDate(b.date)?.getTime() ?? -Infinity) -
      (postDate(a.date)?.getTime() ?? -Infinity) || 0
  )
}

export function archiveMonth(date: string) {
  return normalizePostDate(date).slice(0, 7) || 'unknown'
}
