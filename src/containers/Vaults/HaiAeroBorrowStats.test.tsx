import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HaiAeroBorrowStats } from './HaiAeroBorrowStats'

const mocks = vi.hoisted(() => ({ active: vi.fn(), borrowers: vi.fn(), prices: vi.fn() }))
vi.mock('~/hooks/useMinterVaults', () => ({ useHaiAeroBorrowerSnapshot: mocks.borrowers }))
vi.mock('~/hooks/useAeroRewardsActive', () => ({ useAeroRewardsActive: mocks.active }))
vi.mock('~/hooks/useHaiMarketPrice', () => ({ useHaiMarketPrice: () => ({ priceUsd: 1 }) }))
vi.mock('~/providers/VelodromePriceProvider', () => ({ useVelodromePrices: mocks.prices }))
vi.mock('./Manage/OverviewStat', () => ({
    OverviewStat: ({ label, value }: { label: string; value: string }) => <div aria-label={label}>{value}</div>,
}))

describe('haiAERO v2 vault borrow stats', () => {
    afterEach(cleanup)
    beforeEach(() => {
        mocks.active.mockReturnValue(true)
        mocks.prices.mockReturnValue({ prices: { KITE: { raw: '1' } } })
        mocks.borrowers.mockReturnValue({
            blockNumber: 1,
            totalDebt: 310,
            walletDebts: { alice: 150, bob: 160 },
            vaultOwners: { '878': 'bob', '879': 'alice' },
        })
    })
    it('uses the on-chain owner of the viewed vault even when another borrower is connected', () => {
        const { rerender } = render(<HaiAeroBorrowStats vaultId="879" wallet="Bob" />)
        expect(screen.getByLabelText("Vault owner's borrow boost").textContent).toBe('1.48×')
        const expected = (50 * 365 * (1 + 150 / 310)) / (150 * (1 + 150 / 310) + 160 * (1 + 160 / 310))
        expect(screen.getByLabelText("Owner's borrow rewards APR").textContent).toBe(
            expected.toLocaleString('en-US', { style: 'percent', maximumFractionDigits: 2 })
        )
        rerender(<HaiAeroBorrowStats vaultId="878" />)
        expect(screen.getByLabelText("Vault owner's borrow boost").textContent).toBe('1.52×')
    })
    it('keeps the borrow multiplier available while a token price is unavailable', () => {
        mocks.prices.mockReturnValue({ prices: {} })
        render(<HaiAeroBorrowStats vaultId="878" />)
        expect(screen.getByLabelText("Vault owner's borrow boost").textContent).toBe('1.52×')
        expect(screen.getByLabelText("Owner's borrow rewards APR").textContent).toBe('—')
    })
    it('shows only a pool average for an unverified vault and follows the wallet on the create screen', () => {
        const { rerender } = render(<HaiAeroBorrowStats vaultId="888" wallet="Alice" />)
        expect(screen.getByLabelText("Vault owner's borrow boost").textContent).toBe('—')
        expect(screen.getByLabelText('Pool borrow rewards APR').textContent).toBe('5,887.1%')
        rerender(<HaiAeroBorrowStats wallet="Alice" />)
        expect(screen.getByLabelText("Vault owner's borrow boost").textContent).toBe('1.48×')
    })
    it('hides the stats before the campaign starts', () => {
        mocks.active.mockReturnValue(false)
        const { container } = render(<HaiAeroBorrowStats />)
        expect(container.textContent).toBe('')
        expect(mocks.borrowers).toHaveBeenCalledWith(false)
    })
})
