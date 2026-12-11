import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, useHistory } from 'react-router-dom'
import { ThemeProvider } from 'styled-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ManageVault } from '..'
import { darkTheme } from '~/styles/themes'
import { VaultAction } from '~/utils'

const { useVault, updateForm } = vi.hoisted(() => ({ useVault: vi.fn(), updateForm: vi.fn() }))

vi.mock('~/providers/VaultProvider', () => ({ useVault }))
vi.mock('~/providers/AnalyticsProvider', () => ({
    useAnalytics: () => ({ isOpenableCollateral: (symbol: string) => symbol !== 'ALETH' }),
}))
vi.mock('~/store', () => {
    const state = {
        connectWalletModel: {
            tokensData: {
                HAIVELOV2: { isCollateral: true },
                HAIAEROV2: { isCollateral: true },
                ALETH: { isCollateral: true },
            },
        },
    }
    return { useStoreState: (selector: (value: typeof state) => unknown) => selector(state) }
})
vi.mock('~/hooks', () => ({ useMediaQuery: () => false, useVaultById: () => ({ vault: undefined }) }))
vi.mock('~/components/ProxyPrompt', () => ({
    ProxyPrompt: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock('~/providers/HaiVeloProvider', () => ({
    HaiVeloProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock('~/providers/MinterProtocolProvider', () => ({
    MinterProtocolProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock('~/components/TokenArray', () => ({ RewardsTokenArray: () => <div>Legacy rewards</div> }))
vi.mock('~/components/Modal/MigrateHaiVeloV2Modal', () => ({ MigrateHaiVeloV2Modal: () => null }))
vi.mock('../Overview', () => ({ Overview: () => <div>Legacy vault overview</div> }))
vi.mock('../HaiVeloOverview', () => ({ HaiVeloOverview: () => <div>Legacy haiVELO overview</div> }))
vi.mock('../VaultActions', () => ({ VaultActions: () => <div>Vault actions</div> }))
vi.mock('../MintHaiVeloActions', () => ({ MintHaiVeloActions: () => <div>Legacy haiVELO mint form</div> }))
vi.mock('../ManageDropdown', () => ({ ManageDropdown: () => <div>Legacy vault selector</div> }))
vi.mock('../../VaultById/ActivityTable', () => ({ ActivityTable: () => <div>Legacy vault activity</div> }))
vi.mock('../Minter', () => ({
    MinterOverview: () => <div>Legacy haiAERO overview</div>,
    MintActions: () => <div>Legacy haiAERO mint form</div>,
    BridgeTab: ({ initialDirection }: { initialDirection?: string }) => (
        <div>Legacy haiAERO bridge: {initialDirection}</div>
    ),
}))
vi.mock('../Minter/AeroV2Panel', () => ({
    AeroV2Panel: ({
        initialMode,
        initialSource,
        onLegacyBridge,
        vaultLink,
    }: {
        initialMode: string
        initialSource: string
        onLegacyBridge: () => void
        vaultLink?: { href: string; label: string }
    }) => (
        <section aria-label="haiAERO v2 form">
            <div>Initial action: {initialMode}</div>
            <div>Migration source: {initialSource}</div>
            {vaultLink && <a href={vaultLink.href}>{vaultLink.label}</a>}
            <button onClick={onLegacyBridge}>Bridge old tokens to Optimism</button>
        </section>
    ),
}))

function renderRoute(path: string) {
    let history!: ReturnType<typeof useHistory>
    function RouteContent() {
        history = useHistory()
        return <ManageVault />
    }
    const content = () => (
        <MemoryRouter initialEntries={[path]}>
            <ThemeProvider theme={darkTheme}>
                <RouteContent />
            </ThemeProvider>
        </MemoryRouter>
    )
    const view = render(content())
    return { history, rerender: () => view.rerender(content()) }
}

function expectV2OnlyNavigation() {
    expect(screen.getByRole('button', { name: 'haiAERO v2', pressed: true })).toBeTruthy()
    for (const name of [
        'Mint haiAERO v1',
        'Bridge haiAERO v1',
        'Create legacy vault',
        'Manage legacy vault',
        'Activity',
    ]) {
        expect(screen.queryByRole('button', { name })).toBeNull()
    }
}

describe('haiAERO v2 route integration', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        useVault.mockReturnValue({ action: VaultAction.CREATE, vault: undefined, updateForm })
    })

    afterEach(cleanup)

    it('opens the new mint form by default on haiAERO without legacy rewards or vault controls', () => {
        renderRoute('/haiAERO')

        expect(screen.getByRole('region', { name: 'haiAERO v2 form' })).toBeTruthy()
        expect(screen.getByText('Initial action: mint')).toBeTruthy()
        expect(screen.getByRole('link', { name: 'Open a haiAERO v2 vault' }).getAttribute('href')).toBe(
            '/vaults/open?collateral=HAIAEROV2'
        )
        expect(screen.queryByText('Legacy haiAERO mint form')).toBeNull()
        expect(screen.queryByText('Legacy rewards')).toBeNull()
        expect(screen.queryByText('Legacy vault selector')).toBeNull()
        expectV2OnlyNavigation()
    })

    it('keeps the v2 action selected when an existing wallet vault finishes loading', () => {
        const { rerender } = renderRoute('/haiAERO?tab=aero-v2&mode=bridge')
        expect(screen.getByText('Initial action: bridge')).toBeTruthy()
        expectV2OnlyNavigation()

        useVault.mockReturnValue({
            action: VaultAction.DEPOSIT_BORROW,
            vault: { id: '42', collateralName: 'HAIAEROV2' },
            updateForm,
        })
        rerender()

        expect(screen.getByText('Initial action: bridge')).toBeTruthy()
        expect(screen.getByRole('link', { name: 'Manage haiAERO v2 vault #42' }).getAttribute('href')).toBe(
            '/vaults/manage?id=42'
        )
        expect(screen.queryByText('Vault actions')).toBeNull()
        expectV2OnlyNavigation()
    })

    it('opens the Optimism vault form for haiAERO v2 without legacy mint or rewards controls', () => {
        renderRoute('/vaults/open?collateral=HAIAEROV2')

        expect(screen.getByRole('button', { name: 'Create Vault', pressed: true })).toBeTruthy()
        expect(screen.getByText('Vault actions')).toBeTruthy()
        expect(screen.queryByText('Legacy haiAERO mint form')).toBeNull()
        expect(screen.queryByText('Legacy rewards')).toBeNull()
    })

    it('uses the destination page instead of stale vault state when changing minter routes', () => {
        useVault.mockReturnValue({
            action: VaultAction.DEPOSIT_BORROW,
            vault: { id: '21', collateralName: 'HAIVELOV2' },
            updateForm,
        })
        const { history } = renderRoute('/haiVELO?tab=aero-v2')
        expect(screen.getByText('Initial action: migrate')).toBeTruthy()

        act(() => history.push('/haiAERO'))
        expect(screen.getByText('Initial action: mint')).toBeTruthy()
        expect(screen.getByText('Migration source: haiAeroV1')).toBeTruthy()
        expectV2OnlyNavigation()
        expect(screen.queryByText('Legacy haiAERO mint form')).toBeNull()
        expect(screen.queryByText('Legacy haiVELO mint form')).toBeNull()
    })

    it.each(['legacy-mint', 'manage', 'activity', 'unknown'])(
        'replaces the retired or invalid haiAERO %s tab with v2 without adding a browser history entry',
        (tab) => {
            useVault.mockReturnValue({
                action: VaultAction.DEPOSIT_BORROW,
                vault: { id: '42', collateralName: 'HAIAERO' },
                updateForm,
            })
            const { history } = renderRoute(`/haiAERO?tab=${tab}`)

            expect(history.location.search).toBe('?tab=aero-v2')
            expect(history.length).toBe(1)
            expectV2OnlyNavigation()
            expect(screen.getByText('Initial action: mint')).toBeTruthy()
            expect(screen.queryByText('Legacy haiAERO mint form')).toBeNull()
            expect(screen.queryByText('Vault actions')).toBeNull()
            expect(screen.queryByText('Legacy vault activity')).toBeNull()
        }
    )

    it('retains the requested v2 action when replacing a retired tab URL', () => {
        const { history } = renderRoute('/haiAERO?tab=legacy-mint&mode=migrate')

        expect(history.location.search).toBe('?tab=aero-v2&mode=migrate')
        expect(screen.getByText('Initial action: migrate')).toBeTruthy()
        expectV2OnlyNavigation()
    })

    it('opens the legacy bridge as a migration step and restores the journey with browser back', () => {
        const { history } = renderRoute('/haiAERO?tab=aero-v2&mode=migrate')
        fireEvent.click(screen.getByRole('button', { name: 'Bridge old tokens to Optimism' }))

        expect(history.location.search).toBe('?tab=aero-v2&mode=migrate&step=legacy-bridge')
        expect(screen.getByText('Legacy haiAERO bridge: base-to-optimism')).toBeTruthy()
        expect(screen.queryByRole('region', { name: 'haiAERO v2 form' })).toBeNull()
        expect(screen.queryByText('Legacy rewards')).toBeNull()
        expect(screen.queryByText('Legacy vault selector')).toBeNull()
        expectV2OnlyNavigation()

        fireEvent.click(screen.getByRole('button', { name: 'Continue to migration' }))
        expect(history.location.search).toBe('?tab=aero-v2&mode=migrate')
        expect(screen.getByText('Initial action: migrate')).toBeTruthy()
        expect(screen.getByText('Migration source: haiAeroV1')).toBeTruthy()

        act(() => history.goBack())
        expect(screen.getByText('Legacy haiAERO bridge: base-to-optimism')).toBeTruthy()
        expectV2OnlyNavigation()
        act(() => history.goBack())
        expect(screen.getByText('Initial action: migrate')).toBeTruthy()
        expect(history.location.search).toBe('?tab=aero-v2&mode=migrate')
    })

    it('replaces an old legacy bridge link with the v2 migration prerequisite', () => {
        const { history } = renderRoute('/haiAERO?tab=legacy-bridge')

        expect(history.location.search).toBe('?tab=aero-v2&mode=migrate&step=legacy-bridge')
        expect(history.length).toBe(1)
        expect(screen.getByText('Legacy haiAERO bridge: base-to-optimism')).toBeTruthy()
        expectV2OnlyNavigation()

        fireEvent.click(screen.getByRole('button', { name: 'Continue to migration' }))
        expect(screen.getByText('Initial action: migrate')).toBeTruthy()
    })

    it('leaves the migration prerequisite when the v2 navigation tab is selected', () => {
        const { history } = renderRoute('/haiAERO?tab=aero-v2&mode=migrate&step=legacy-bridge')
        fireEvent.click(screen.getByRole('button', { name: 'haiAERO v2' }))

        expect(history.location.search).toBe('?tab=aero-v2')
        expect(screen.getByText('Initial action: mint')).toBeTruthy()
        expect(screen.queryByText('Legacy haiAERO bridge: base-to-optimism')).toBeNull()
        expectV2OnlyNavigation()
    })

    it('initializes haiVELO migration with the matching legacy source', () => {
        renderRoute('/haiVELO?tab=aero-v2')

        expect(screen.getByText('Initial action: migrate')).toBeTruthy()
        expect(screen.getByText('Migration source: haiVeloV2')).toBeTruthy()
        expect(screen.queryByText('Legacy haiVELO mint form')).toBeNull()
    })

    it('keeps the original haiVELO mint and vault actions and browser navigation', () => {
        const { history } = renderRoute('/haiVELO')
        expect(screen.getByText('Legacy haiVELO mint form')).toBeTruthy()

        fireEvent.click(screen.getByRole('button', { name: 'Create legacy vault' }))
        expect(history.location.search).toBe('?tab=manage')
        expect(screen.getByText('Vault actions')).toBeTruthy()

        fireEvent.click(screen.getByRole('button', { name: 'Mint haiVELO' }))
        expect(history.location.search).toBe('?tab=legacy-mint')
        expect(screen.getByText('Legacy haiVELO mint form')).toBeTruthy()

        act(() => history.goBack())
        expect(screen.getByText('Vault actions')).toBeTruthy()
    })

    it('lets haiVELO v1 vault owners enter the new migration without mixing in the old migration modal', () => {
        useVault.mockReturnValue({
            action: VaultAction.DEPOSIT_BORROW,
            vault: { id: '12', collateralName: 'HAIVELO' },
            updateForm,
        })
        const { history } = renderRoute('/vaults/manage?id=12')
        expect(screen.getByText('Vault actions')).toBeTruthy()

        fireEvent.click(screen.getByRole('button', { name: 'Migrate to haiAERO v2' }))

        expect(new URLSearchParams(history.location.search).get('id')).toBe('12')
        expect(screen.getByText('Initial action: migrate')).toBeTruthy()
        expect(screen.getByText('Migration source: haiVeloV1')).toBeTruthy()
        expect(screen.queryByRole('button', { name: 'Migrate to haiVELO v2' })).toBeNull()
    })

    it.each(['ALETH', 'UNKNOWN'])(
        'hides new-vault controls for unavailable collateral %s, even via a direct tab link',
        (symbol) => {
            renderRoute(`/vaults/open?collateral=${symbol}&tab=manage`)

            expect(screen.queryByRole('button', { name: 'Create Vault' })).toBeNull()
            expect(screen.queryByText('Vault actions')).toBeNull()
        }
    )

    it('keeps existing deprecated collateral vaults manageable', () => {
        useVault.mockReturnValue({
            action: VaultAction.DEPOSIT_BORROW,
            vault: { id: '7', collateralName: 'ALETH' },
            updateForm,
        })
        renderRoute('/vaults/manage?id=7')

        expect(screen.getByRole('button', { name: 'Manage', pressed: true })).toBeTruthy()
        expect(screen.getByText('Vault actions')).toBeTruthy()
    })

    it('keeps legacy haiAERO vault management and activity reachable through the vault route', () => {
        useVault.mockReturnValue({
            action: VaultAction.DEPOSIT_BORROW,
            vault: { id: '42', collateralName: 'HAIAERO' },
            updateForm,
        })
        const { history } = renderRoute('/vaults/manage?id=42')
        expect(screen.getByText('Vault actions')).toBeTruthy()
        expect(screen.getByText('Legacy vault selector')).toBeTruthy()
        expect(screen.queryByRole('region', { name: 'haiAERO v2 form' })).toBeNull()

        act(() => history.push('/vaults/manage?id=42&tab=activity'))
        expect(screen.getByText('Legacy vault activity')).toBeTruthy()

        fireEvent.click(screen.getByRole('button', { name: 'Manage legacy vault' }))
        expect(new URLSearchParams(history.location.search).get('id')).toBe('42')
        expect(screen.getByText('Vault actions')).toBeTruthy()
    })
})
