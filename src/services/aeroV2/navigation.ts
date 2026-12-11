import { HAI_AERO_LP_STAKE_PATH } from '~/staking/configs/haiAeroAeroLp'

export function isAeroV2Route(pathname: string, search: string): boolean {
    if (pathname === '/haiAERO') return true

    const params = new URLSearchParams(search)
    const tab = params.get('tab')
    const collateral = params.get('collateral')
    const isMinterRoute =
        pathname === '/haiVELO' ||
        (pathname.startsWith('/vaults') &&
            (tab === 'aero-v2' || ['HAIVELO', 'HAIVELOV2', 'HAIAERO'].includes(collateral || '')))

    return isMinterRoute && tab === 'aero-v2'
}

export function supportsBaseWallet(pathname: string, search: string, managedCollateral?: string): boolean {
    if (pathname === HAI_AERO_LP_STAKE_PATH) return true
    if (pathname === '/haiAERO' || pathname === '/haiVELO') return isAeroV2Route(pathname, search)
    if (pathname !== '/vaults/open' && pathname !== '/vaults/manage') return false

    const params = new URLSearchParams(search)
    const tab = params.get('tab')
    const collateral = pathname === '/vaults/open' ? params.get('collateral')?.toUpperCase() : managedCollateral
    if (tab === 'aero-v2') return collateral === 'HAIAERO' || collateral === 'HAIVELO' || collateral === 'HAIVELOV2'

    return (
        collateral === 'HAIAERO' &&
        (tab === 'legacy-bridge' || tab === 'legacy-mint' || (!tab && pathname === '/vaults/open'))
    )
}
