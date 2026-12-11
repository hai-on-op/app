import type { StrategyTotalEntry, StrategyPosition, DailyUserData, DailyReport } from './types'

// Sum duplicate strategy+token entries (e.g. two lpStaking pools)
export function sumStrategyTotals(totals: StrategyTotalEntry[]): StrategyTotalEntry[] {
    const map = new Map<string, StrategyTotalEntry>()
    for (const entry of totals) {
        const key = `${entry.strategy}|${entry.token}`
        const existing = map.get(key)
        if (existing) {
            if (entry.avgDailyTotal !== undefined) {
                existing.avgDailyTotal = (existing.avgDailyTotal || 0) + entry.avgDailyTotal
            }
            if (entry.totalReward !== undefined) {
                existing.totalReward = (existing.totalReward || 0) + entry.totalReward
            }
        } else {
            map.set(key, { ...entry })
        }
    }
    return Array.from(map.values())
}

// User's fraction of daily pool for a token
export function calcUserShare(userEarned: number, totalReward: number): number {
    if (!totalReward) return 0
    return userEarned / totalReward
}

export function isPartialReportDay(day: Pick<DailyReport, 'dayTimestamp'>, generatedAt: string): boolean {
    return day.dayTimestamp * 1000 > Date.parse(generatedAt)
}

export function getReportedBoosts(day: DailyUserData): Record<string, number> {
    const boosts: Record<string, number> = {}
    if (day.strategyPositions === undefined) {
        // Older reports only identify an eligible campaign when they record earnings for it.
        for (const [strategy, boost] of Object.entries(day.boosts ?? {})) {
            const paid = Object.entries(day.dailyStrategyEarned ?? {}).some(
                ([key, earned]) =>
                    key.toLowerCase() === strategy.toLowerCase() && Object.values(earned).some((amount) => amount > 0)
            )
            if (paid && Number.isFinite(boost) && boost >= 1 && boost <= 2) boosts[strategy] = boost
        }
        return boosts
    }

    for (const [strategy, byToken] of Object.entries(day.strategyPositions)) {
        // Combined legacy LP entries carry no pool identity. Retain the report's own key.
        let entries = Object.entries(byToken)
        if (strategy === 'minter' || strategy === 'lpStaking' || strategy.startsWith('lpStaking_')) {
            entries = entries.filter(([token]) => token === 'KITE')
        } else if (['haivelo', 'haivelo-historical', 'haiaero'].includes(strategy.toLowerCase())) {
            entries = entries.filter(([token]) => token === 'HAI')
        }
        const valid = entries.filter(
            ([, pos]) =>
                pos.endOfDayWeight > 0 &&
                Number.isFinite(pos.endOfDayBoost) &&
                pos.endOfDayBoost >= 1 &&
                pos.endOfDayBoost <= 2
        )
        const distinct = new Set(valid.map(([, pos]) => pos.endOfDayBoost))
        for (const [token, pos] of valid) {
            const key = distinct.size > 1 ? `${getStrategyLabel(strategy)} (${token})` : strategy
            boosts[key] = pos.endOfDayBoost
        }
    }
    return boosts
}

export function averageReportedBoosts(days: DailyUserData[]): Record<string, number> {
    const totals: Record<string, { sum: number; count: number }> = {}
    for (const day of days) {
        for (const [strategy, boost] of Object.entries(getReportedBoosts(day))) {
            if (!Number.isFinite(boost) || boost < 1 || boost > 2) continue
            const total = totals[strategy] ?? { sum: 0, count: 0 }
            total.sum += boost
            total.count += 1
            totals[strategy] = total
        }
    }
    return Object.fromEntries(Object.entries(totals).map(([strategy, { sum, count }]) => [strategy, sum / count]))
}

// Max boost potential: how much more the user would earn at 2.0x boost
export function calcMaxBoostPotential(
    pos: StrategyPosition,
    strategyPoolTotal: number,
    currentEarned: number
): { maxEarned: number; extraEarned: number; pctIncrease: number } | null {
    if (strategyPoolTotal <= 0 || currentEarned <= 0 || pos.avgUnboostedWeight <= 0) return null
    const s = pos.avgWeight / pos.avgTotalWeight
    const b = pos.avgWeight / pos.avgUnboostedWeight
    if (!(s > 0 && s <= 1 && b >= 1 && b < 2)) return null
    const maxShare = (2 * s) / (b * (1 - s) + 2 * s)
    const maxEarned = strategyPoolTotal * maxShare
    const extraEarned = maxEarned - currentEarned
    const pctIncrease = extraEarned / currentEarned

    return { maxEarned, extraEarned, pctIncrease }
}

// Mean of recorded strategy averages, including unboosted positions.
export function calcAverageBoost(avgBoosts: Record<string, number>): number | undefined {
    const values = Object.values(avgBoosts).filter((b) => Number.isFinite(b) && b >= 1 && b <= 2)
    if (values.length === 0) return undefined
    return values.reduce((sum, v) => sum + v, 0) / values.length
}

// Tiered token amount formatting per spec
export function formatRewardAmount(value: number): string {
    if (value === 0) return '0'
    const abs = Math.abs(value)
    if (abs >= 1000) return value.toFixed(1)
    if (abs >= 1) return value.toFixed(3)
    if (abs >= 0.001) return value.toFixed(5)
    return value.toExponential(2)
}

// Percentage formatting per spec
export function formatShare(value: number): string {
    const pct = value * 100
    if (pct >= 1) return `${pct.toFixed(1)}%`
    if (pct >= 0.01) return `${pct.toFixed(2)}%`
    if (pct > 0) return `${pct.toFixed(4)}%`
    return '0%'
}

export { formatRewardBoost as formatBoost } from '~/utils/formatting'

// Boost color by threshold
export function getBoostColor(boost: number): string {
    if (boost >= 1.8) return '#10b981' // green
    if (boost >= 1.3) return '#f59e0b' // amber
    return '#6b7280' // muted gray
}

// Human-readable boost key labels
export const BOOST_KEY_LABELS: Record<string, string> = {
    minter: 'Minter',
    lpStaking: 'LP staking (combined)',
    haiVELO: 'haiVELO',
    haiAERO: 'haiAERO',
    haivelo: 'haiVELO',
    haiaero: 'haiAERO',
    lpStaking_HAI_BOLD_CURVE: 'LP (HAI/BOLD)',
    lpStaking_BASE_HAIAERO_AERO: 'LP (haiAERO v2/AERO)',
    lpStaking_HAI_VELO_VELO: 'LP (haiVELO/VELO)',
    lp: 'LP (Uniswap)',
}

// Human-readable strategy labels (fallback map — strategies are discovered dynamically)
export const STRATEGY_LABELS: Record<string, string> = {
    haiVELO: 'haiVELO',
    'haiVELO-historical': 'haiVELO (hist)',
    haiAERO: 'haiAERO',
    lpStaking: 'LP Staking',
    lpStaking_BASE_HAIAERO_AERO: 'haiAERO v2/AERO LP Staking',
    lpStaking_HAI_BOLD_CURVE: 'HAI/BOLD LP Staking',
    minter: 'Minter',
    LP: 'LP',
}

// Get display label for a strategy key — falls back to the raw key
export function getStrategyLabel(key: string): string {
    return STRATEGY_LABELS[key] || key
}

// Assign a color to a token dynamically
const TOKEN_COLORS: Record<string, string> = {
    HAI: '#22d3ee',
    KITE: '#10b981',
}
let colorIndex = 0
const FALLBACK_COLORS = ['#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#6366f1']

export function getTokenColor(token: string): string {
    if (TOKEN_COLORS[token]) return TOKEN_COLORS[token]
    const color = FALLBACK_COLORS[colorIndex % FALLBACK_COLORS.length]
    TOKEN_COLORS[token] = color
    colorIndex++
    return color
}

// Human-readable position unit label per strategy
const POSITION_LABELS: Record<string, string> = {
    haiVELO: 'collateral + LP',
    'haiVELO-historical': 'collateral + LP',
    haiAERO: 'collateral',
    minter: 'debt',
    lpStaking: 'LP staked',
    LP: 'LP',
}

export function getPositionLabel(strategy: string): string {
    return POSITION_LABELS[strategy] || 'position'
}

// Get strategy pool total for a specific strategy+token from day's strategyTotals
export function getStrategyPoolTotal(strategyTotals: StrategyTotalEntry[], strategy: string, token: string): number {
    return strategyTotals
        .filter((s) => s.strategy === strategy && s.token === token)
        .reduce((sum, s) => sum + (s.totalReward || 0), 0)
}
