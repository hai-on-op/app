import { useEffect } from 'react'
import { useMediaQuery } from '~/hooks'
import { useEarnContext } from '~/providers/EarnProvider'

import { NavContainer } from '~/components/NavContainer'
import { StrategyTable } from './StrategyTable'
import { CheckboxButton } from '~/components/CheckboxButton'
import { SortByDropdown } from '~/components/SortByDropdown'
import { WrapperAd } from '~/components/WrapperAd'
import { useAccount } from 'wagmi'
import { getErrorMessage, shouldHaltExecution } from '~/utils/errorHandling'

import { HAI_AERO_LP_STAKE_PATH } from '~/staking/configs/haiAeroAeroLp'
import { useAeroRewardsActive } from '~/hooks/useAeroRewardsActive'
import { AERO_LP_KITE_PER_DAY, AERO_REWARDS_START_TIME } from '~/utils/rewards'

export function Earn() {
    const { isConnected } = useAccount()
    const aeroRewardsActive = useAeroRewardsActive()
    const { headers, rows, loading, error, sorting, setSorting, filterEmpty, setFilterEmpty } = useEarnContext()

    const isUpToMedium = useMediaQuery('upToMedium')
    useEffect(() => {
        if (!isConnected) setFilterEmpty(false)
    }, [isConnected, setFilterEmpty])

    return (
        <NavContainer
            navItems={[`All Strategies (${rows.length})`]}
            selected={0}
            onSelect={() => 0}
            compactQuery="upToMedium"
            headerContent={
                <>
                    {isConnected && (
                        <CheckboxButton checked={filterEmpty} toggle={() => setFilterEmpty((e) => !e)}>
                            Only Show My Positions
                        </CheckboxButton>
                    )}
                    {isUpToMedium && <SortByDropdown headers={headers} sorting={sorting} setSorting={setSorting} />}
                </>
            }
        >
            <StrategyTable
                headers={headers}
                rows={rows as any}
                loading={loading}
                error={shouldHaltExecution(error) ? getErrorMessage(error) : undefined}
                sorting={sorting}
                setSorting={setSorting}
            />
            <WrapperAd
                heading="haiAERO v2/AERO"
                status={aeroRewardsActive ? 'NOW LIVE' : 'UPCOMING'}
                description={
                    aeroRewardsActive
                        ? `Share ${AERO_LP_KITE_PER_DAY} KITE per day by staking LP tokens on Base.`
                        : `Stake LP tokens on Base to share ${AERO_LP_KITE_PER_DAY} KITE per day from ${new Date(
                              AERO_REWARDS_START_TIME
                          ).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })} UTC.`
                }
                cta="Stake LP tokens"
                ctaLink={HAI_AERO_LP_STAKE_PATH}
                tokenImages={['KITE']}
            />
        </NavContainer>
    )
}
