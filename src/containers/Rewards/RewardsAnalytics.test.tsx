import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { renderWithProviders } from '~/test/testUtils'
import { RewardsAnalytics } from './index'
import type { RewardsReport } from './types'

vi.mock('./EarningsChart', () => ({ EarningsChart: () => null }))

afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
})

it('includes a wallet first seen in the partial day in both the summary and the daily details', async () => {
    const address = '0x328cace41eadf6df6e693b8e4810bf97aac4f5ee'
    const day = {
        dayTimestamp: Date.parse('2026-12-11T00:00:00Z') / 1000,
        date: '2026-12-11',
        strategyTotals: [],
        totalRewardByToken: {},
        totalBoostedPositions: 0,
        users: {},
    }
    const wallet = {
        dailyEarned: { KITE: 5 },
        dailyStrategyEarned: { minter: { KITE: 5 } },
        dailyStrategyShare: {},
        strategyPositions: {
            minter: {
                KITE: {
                    avgWeight: 1.5,
                    avgUnboostedWeight: 1,
                    avgTotalWeight: 3,
                    avgTotalUnboostedWeight: 2,
                    avgPosition: 1,
                    avgTotalPosition: 2,
                    endOfDayWeight: 1.5,
                    endOfDayBoost: 1.5,
                    isDelayed: false,
                },
            },
        },
        kiteStaked: 0,
        kiteShare: 0,
        boosts: { minter: 2 },
        hasBoostedPosition: true,
    }
    const report: RewardsReport = {
        generatedAt: '2026-12-11T18:18:12Z',
        periodDays: 2,
        totalDaysWithData: 2,
        globalAverages: { avgDailyRewardByToken: {}, avgBoostedPositions: 1, avgDailyStrategyTotals: [] },
        dailyReports: [
            day,
            {
                ...day,
                dayTimestamp: day.dayTimestamp + 86400,
                date: '2026-12-12',
                users: { [address]: wallet },
                totalRewardByToken: { KITE: 10 },
                strategyTotals: [{ token: 'KITE', strategy: 'minter', totalReward: 10 }],
            },
        ],
        users: [
            {
                address,
                avgDailyEarnedByToken: { KITE: 5 },
                avgDailyStrategyEarned: {},
                avgDailyStrategyShare: {},
                avgKiteStaked: 0,
                avgKiteShare: 0,
                avgBoosts: {},
                daysActive: 1,
            },
        ],
    }
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({ ok: true, json: async () => report }))
    )
    renderWithProviders(<RewardsAnalytics />)
    expect(await screen.findByText(/2026-12-11 18:18:12 UTC.*partial day ending 2026-12-12/)).toBeTruthy()
    fireEvent.change(screen.getByPlaceholderText('Enter 0x address to view rewards...'), { target: { value: address } })
    expect(screen.getByText('Avg Reported Boost')).toBeTruthy()
    expect(screen.getByText('1 / 2')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Daily Details' }))
    fireEvent.click(screen.getByText('Partial day ending 2026-12-12 UTC'))
    expect(screen.getByText('Latest reported boost')).toBeTruthy()
    expect(screen.queryByText('Closing boost')).toBeNull()
})
