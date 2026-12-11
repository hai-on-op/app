import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ThemeProvider } from 'styled-components'
import { describe, expect, it, vi } from 'vitest'

import { StrategyTable } from './StrategyTable'
import type { Strategy } from '~/types'
import { darkTheme } from '~/styles/themes'
import { HAI_AERO_LP_STAKE_PATH } from '~/staking/configs/haiAeroAeroLp'
import { AERO_REWARDS_START_TIME } from '~/utils/rewards'

vi.mock('~/store', () => ({ useStoreState: vi.fn() }))
vi.mock('~/providers/AnalyticsProvider', () => ({ useAnalytics: vi.fn() }))
vi.mock('~/hooks', () => ({ useMediaQuery: () => false, useOutsideClick: vi.fn() }))

describe('Earn campaign table', () => {
    it('renders scheduled Base stakes and unavailable OP borrowing even while other markets load', () => {
        const borrower: Strategy = {
            label: 'haiAERO v2',
            pair: ['HAIAEROV2'],
            strategyType: 'borrow',
            rewards: [{ token: 'KITE', emission: 50 }],
            startsAt: AERO_REWARDS_START_TIME,
            tvl: '0',
            apr: 0,
            aprUnavailable: true,
            actionUnavailable: 'Vault unavailable',
        }
        const lp: Strategy = {
            ...borrower,
            label: 'haiAERO v2/AERO',
            pair: ['HAIAEROV2', 'AERO'],
            strategyType: 'stake',
            actionUnavailable: undefined,
            earnLink: HAI_AERO_LP_STAKE_PATH,
            lpStake: { total: 2, user: 0.25 },
        }
        render(
            <MemoryRouter>
                <ThemeProvider theme={darkTheme}>
                    <StrategyTable
                        rows={[borrower, lp]}
                        headers={['Asset', 'Strategy', 'TVP', 'Position', 'Boost', 'APR'].map((label) => ({ label }))}
                        sorting={{ key: 'TVP', dir: 'desc' }}
                        setSorting={vi.fn()}
                        loading
                    />
                </ThemeProvider>
            </MemoryRouter>
        )
        expect(screen.getAllByText('50 KITE/day from Dec 10 UTC')).toHaveLength(2)
        expect(screen.getByText('Vault unavailable')).toBeTruthy()
        expect(screen.queryByText('1–2×')).toBeNull()
        expect(screen.getByText('0.25 LP')).toBeTruthy()
        expect(screen.getByText('2 LP')).toBeTruthy()
        expect(screen.getAllByText('—')).toHaveLength(4)
        expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([HAI_AERO_LP_STAKE_PATH])
        expect(screen.getByRole('status').textContent).toContain('Loading other markets')
    })
    it('displays the wallet boost and both APRs when the pool rate is also available', () => {
        const borrower: Strategy = {
            pair: ['HAIAEROV2'],
            strategyType: 'borrow',
            rewards: [{ token: 'KITE', emission: 50 }],
            tvl: '245.60',
            userPosition: '245.60',
            apr: 32.672,
            poolApr: 32.672,
            boostAPR: { baseAPR: 1633.6, myBoost: 2, myBoostedAPR: 3267.2 },
        }
        render(
            <MemoryRouter>
                <ThemeProvider theme={darkTheme}>
                    <StrategyTable
                        rows={[borrower]}
                        headers={['Asset', 'Strategy', 'TVP', 'Position', 'Boost', 'APR'].map((label) => ({ label }))}
                        sorting={{ key: 'TVP', dir: 'desc' }}
                        setSorting={vi.fn()}
                    />
                </ThemeProvider>
            </MemoryRouter>
        )
        expect(screen.getByText('2×')).toBeTruthy()
        expect(screen.getByText('1,633.6%')).toBeTruthy()
        expect(screen.getByText('3,267.2%')).toBeTruthy()
        expect(screen.queryByText(/pool APR$/)).toBeNull()
    })
})
