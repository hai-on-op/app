import type { ReactNode } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Link, MemoryRouter } from 'react-router-dom'
import { ThemeProvider } from 'styled-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { darkTheme } from '~/styles/themes'
import { ConnectButton } from '../ConnectButton'

const wallet = vi.hoisted(() => ({
    account: { displayName: 'test-wallet' } as { displayName: string } | undefined,
    chain: { id: 8453, unsupported: false },
    openConnectModal: vi.fn(),
    openAccountModal: vi.fn(),
    openChainModal: vi.fn(),
}))

vi.mock('@rainbow-me/rainbowkit', () => ({
    darkTheme: () => ({}),
    RainbowKitProvider: ({ children }: { children: ReactNode }) => children,
    ConnectButton: { Custom: ({ children }: { children: (state: typeof wallet) => ReactNode }) => children(wallet) },
}))
vi.mock('~/utils', async () => ({
    ...(await vi.importActual<typeof import('~/utils')>('~/utils')),
    NETWORK_ID: 10,
}))
vi.mock('~/utils/wallet', () => ({ chains: [] }))
vi.mock('~/hooks', () => ({
    useAddTokens: () => ({ addTokens: vi.fn() }),
    useBalances: () => [{ raw: 1 }, { raw: 2 }],
}))
vi.mock('~/store', () => ({
    useStoreState: () => ({
        connectWalletModel: { ethBalance: { 10: 3 } },
        vaultModel: { singleVault: { collateralName: 'HAIVELOV2' } },
    }),
}))

function renderRoute(route: string) {
    render(
        <MemoryRouter initialEntries={[route]}>
            <Link to="/earn">Earn</Link>
            <ThemeProvider theme={darkTheme}>
                <ConnectButton showBalance="horizontal" />
            </ThemeProvider>
        </MemoryRouter>
    )
}

describe('wallet network prompt', () => {
    beforeEach(() => {
        wallet.account = { displayName: 'test-wallet' }
        wallet.chain = { id: 8453, unsupported: false }
        vi.clearAllMocks()
    })
    afterEach(cleanup)

    it('opens the account on Base in the haiAERO UI and prompts to switch after leaving it', () => {
        renderRoute('/haiAERO?tab=aero-v2&mode=migrate&step=legacy-bridge')
        fireEvent.click(screen.getByRole('button', { name: 'test-wallet' }))
        expect(wallet.openAccountModal).toHaveBeenCalledOnce()
        expect(screen.queryByTitle('Add HAI & KITE to Wallet')).toBeNull()

        fireEvent.click(screen.getByRole('link', { name: 'Earn' }))
        fireEvent.click(screen.getByRole('button', { name: 'Switch Network' }))
        expect(wallet.openChainModal).toHaveBeenCalledOnce()
    })

    it.each([
        ['/stake/hai-aero-aero-lp', true],
        ['/stake/hai-velo-velo-lp', false],
        ['/haiAERO', true],
        ['/haiVELO?tab=aero-v2', true],
        ['/vaults/manage?id=123&tab=aero-v2', true],
        ['/vaults/open?collateral=HAIAERO&tab=legacy-mint', true],
        ['/vaults/open?collateral=HAIAERO&tab=manage', false],
        ['/vaults/open?collateral=WETH&tab=aero-v2', false],
        ['/vaults?tab=aero-v2', false],
        ['/haiVELO', false],
    ] as const)('uses the wallet state for the active panel at %s', (route, supportsBase) => {
        renderRoute(route)
        expect(screen.getByRole('button', { name: supportsBase ? 'test-wallet' : 'Switch Network' })).toBeTruthy()
    })

    it('keeps the configured network account and token controls', () => {
        wallet.chain.id = 10
        renderRoute('/vaults')
        expect(screen.getByRole('button', { name: 'test-wallet' })).toBeTruthy()
        expect(screen.getAllByTitle('Add HAI & KITE to Wallet')).toHaveLength(2)
    })

    it('keeps the wallet prompt for an unsupported network on the haiAERO page', () => {
        wallet.chain = { id: 1, unsupported: true }
        renderRoute('/haiAERO')
        expect(screen.getByRole('button', { name: 'Switch Network' })).toBeTruthy()
    })

    it('still offers to connect when the wallet is disconnected', () => {
        wallet.account = undefined
        renderRoute('/haiAERO')
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
        expect(wallet.openConnectModal).toHaveBeenCalledOnce()
    })
})
