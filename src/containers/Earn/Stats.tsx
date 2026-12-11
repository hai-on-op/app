import { useMemo } from 'react'
import { useAccount } from 'wagmi'

import { formatNumberWithStyle } from '~/utils'
import { useStoreActions } from '~/store'
import { useEarnContext } from '~/providers/EarnProvider'

import { HaiButton } from '~/styles'
import { RewardsTokenArray } from '~/components/TokenArray'
import { Stats, type StatProps } from '~/components/Stats'
import { Loader } from '~/components/Loader'
import { RefreshCw } from 'react-feather'
import styled from 'styled-components'

const StyledRewardsAPYContainer = styled.div`
    display: flex;
    align-items: flex-start;
    justify-content: flex-start;
`

const StyledRewardsAPY = styled.div`
    font-size: 2.2em;
    font-weight: 700;
    text-decoration: line-through;
`

const StyledRewardsAPYWithBoost = styled.div`
    color: #00ac11;
    font-size: 2.2em;
    font-weight: 700;
    margin-left: 8px;
`

export function EarnStats() {
    const { address } = useAccount()

    const { averageAPR, totalBoostablePosition, totalRewardsValue, rewardTokens, loading, netBoostValue } =
        useEarnContext()
    const { popupsModel: popupsActions } = useStoreActions((actions) => actions)
    const netBoostFormatted = `${formatNumberWithStyle(netBoostValue, { minDecimals: 0, maxDecimals: 2 })}x`

    const formattedWeightedAPR = useMemo(() => {
        return formatNumberWithStyle(averageAPR && averageAPR.averageWeightedAPR ? averageAPR.averageWeightedAPR : 0, {
            maxDecimals: 2,
            scalingFactor: 1,
            suffixed: true,
            style: 'percent',
        })
    }, [averageAPR])

    const formattedBoostedAPR = useMemo(() => {
        return formatNumberWithStyle(
            averageAPR && averageAPR.averageWeightedBoostedAPR ? averageAPR.averageWeightedBoostedAPR : 0,
            {
                maxDecimals: 2,
                scalingFactor: 1,
                suffixed: true,
                style: 'percent',
            }
        )
    }, [averageAPR])

    const formattedZeroAPR = useMemo(() => {
        return formatNumberWithStyle(0, {
            maxDecimals: 2,
            scalingFactor: 100,
            suffixed: true,
            style: 'percent',
        })
    }, [])

    const formattedAPR = useMemo(() => {
        if (averageAPR && averageAPR.averageWeightedBoostedAPR && averageAPR.averageWeightedAPR) {
            if (formattedWeightedAPR !== formattedBoostedAPR) {
                return (
                    <StyledRewardsAPYContainer>
                        <StyledRewardsAPY> {formattedWeightedAPR} </StyledRewardsAPY>
                        <StyledRewardsAPYWithBoost>{formattedBoostedAPR}</StyledRewardsAPYWithBoost>
                    </StyledRewardsAPYContainer>
                )
            } else {
                return formattedWeightedAPR
            }
        } else {
            return formattedZeroAPR
        }
    }, [averageAPR, formattedWeightedAPR, formattedBoostedAPR, formattedZeroAPR])

    const dummyStats: StatProps[] = [
        {
            header: formatNumberWithStyle(totalBoostablePosition, {
                maxDecimals: 1,
                suffixed: true,
                style: 'currency',
            }),
            label: 'Value With Estimated APR',
            tooltip:
                'USD value of positions included in your personalized rewards APR. Campaigns with only pool-level estimates are excluded.',
        },
        {
            header: totalBoostablePosition > 0 ? netBoostFormatted : '—',
            label: 'My Net HAI Boost',
            badge: totalBoostablePosition > 0 ? 'BOOST' : undefined,
            tooltip: 'Average of your position boosts, weighted by the USD value included in your rewards APR.',
        },
        {
            header: totalBoostablePosition > 0 ? formattedAPR : '—',
            label: 'My Rewards APR',
            tooltip: 'Estimated APR across positions with a personalized reward calculation.',
        },
        {
            header: loading ? (
                <Loader speed={0.5} icon={<RefreshCw />} />
            ) : (
                formatNumberWithStyle(totalRewardsValue, {
                    style: 'currency',
                    minDecimals: 0,
                    maxDecimals: 2,
                })
            ),
            headerStatus:
                rewardTokens.length > 0 ? <RewardsTokenArray tokens={rewardTokens as any} hideLabel /> : undefined,
            label: 'My Claimable Rewards',
            tooltip: 'Accumulated rewards available to claim from your participation in various strategies',
            button: (
                <HaiButton $variant="yellowish" onClick={() => popupsActions.setIsClaimPopupOpen(true)}>
                    Claim
                </HaiButton>
            ),
        },
    ]

    if (!address) return null

    return <Stats stats={dummyStats} columns="repeat(3, 1fr) 1.2fr" fun />
}
