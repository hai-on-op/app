import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { ThemeProvider } from 'styled-components'
import { afterEach, expect, it, vi } from 'vitest'
import { computeAllAprs } from '~/apr/orchestrator'
import type { AprInputs } from '~/apr/types'
import { darkTheme } from '~/styles/themes'
import { StrategyDetail } from './StrategyDetail'
import { StrategyTable } from './StrategyTable'

function borrowerRow(hai: number) {
    const collateral = 'HAIAEROV2'
    const lp = { totalStakedLp: 0, userStakedLp: 0, lpPriceUsd: 0, dailyKiteReward: 0 }
    const inputs: AprInputs = {
        prices: { hai, kite: 0.44, aero: 0, velo: 0, op: 0 },
        redemptionRateAnnualized: 1,
        erc20CoinTotalSupply: 0,
        userAddress: 'Alice',
        userHaiBalance: 0,
        totalKiteStaked: 0,
        userKiteStaked: 0,
        stakingRewardRates: [],
        tokenPricesByAddress: {},
        haiVeloCollateralMapping: {},
        haiVeloBoostMap: {},
        haiVeloPrice: 0,
        weeklyHaiRewardForHaiVelo: 0,
        haiAeroCollateralMapping: {},
        haiAeroBoostMap: {},
        haiAeroPrice: 0,
        weeklyHaiRewardForHaiAero: 0,
        haiBoldLp: { ...lp, curveVApy: 0 },
        haiVeloVeloLp: { ...lp, poolTvlUsd: 0, haiRewardsApr: 0 },
        collateralTypes: [{ id: collateral, debtAmount: '310', accumulatedRate: '1' }],
        minterVaults: {
            [collateral]: {
                userDebtMapping: {},
                totalMinted: '310',
                borrowerSnapshot: { blockNumber: 1, walletDebts: { alice: 150, bob: 160 }, totalDebt: 310 },
            },
        },
        vaultRewards: { [collateral]: { KITE: 50, OP: 0 } },
        underlyingAprs: {},
        stabilityFees: {},
        velodromePools: [],
        velodromePositions: [],
        tokensData: {},
    }
    return computeAllAprs(inputs)[`vault-${collateral}`]
}

afterEach(cleanup)

it('preserves debt, weight, and drill-down while the HAI quote is unavailable, then prices the same position', () => {
    const pending = borrowerRow(0)
    expect(pending).toMatchObject({ tvl: 0, userPosition: 0, aprUnavailable: true, boost: null })
    expect(pending.netApr).toBeUndefined()
    const onSelect = vi.fn()
    const { rerender } = render(
        <ThemeProvider theme={darkTheme}>
            <StrategyTable strategies={[pending]} onStrategyClick={onSelect} />
        </ThemeProvider>
    )
    const row = screen.getByText('Mint HAIAEROV2').closest('tr')!
    expect(within(row).getByText('310.00 HAI')).toBeTruthy()
    expect(within(row).getByText('150.00 HAI')).toBeTruthy()
    expect(within(row).getByText('1.48×')).toBeTruthy()
    expect(row.textContent).not.toMatch(/\$/)
    fireEvent.click(row)
    expect(onSelect).toHaveBeenCalledWith(pending.id)

    rerender(
        <ThemeProvider theme={darkTheme}>
            <StrategyDetail strategies={[pending]} defaultExpandedId={pending.id} />
        </ThemeProvider>
    )
    expect(screen.getByText('POSITION TOKENS')).toBeTruthy()
    expect(screen.queryByText('Net APR')).toBeNull()
    const tokens = screen.getByText('HAI (debt)').closest('tr')!
    expect(tokens.textContent).toContain('150.00')
    expect(tokens.textContent).not.toMatch(/\$/)

    const quoted = borrowerRow(1.55)
    expect(quoted.aprUnavailable).toBe(false)
    expect(quoted.tvl).toBeCloseTo(480.5)
    expect(quoted.userPosition).toBeCloseTo(232.5)
    expect(quoted.boost?.myBoost).toBe(pending.walletBoost)
    expect(quoted.poolApr).toBeCloseTo((50 * 0.44 * 365) / 480.5)
})
