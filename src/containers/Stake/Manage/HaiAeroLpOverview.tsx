import { ExternalLink } from 'react-feather'
import styled from 'styled-components'

import { Link } from '~/components/Link'
import type { useHaiAeroLpPosition } from '~/hooks/staking/useHaiAeroLpPosition'
import { useLpRewardWeight } from '~/hooks/staking/useEarnLpBoosts'
import { formatHaiAeroLpAmount, haiAeroAeroLp } from '~/staking/configs/haiAeroAeroLp'
import { Text } from '~/styles'
import { formatRewardBoost } from '~/utils/formatting'
import { formatTimeFromSeconds } from '~/utils/time'
import { GetLpButton, OverviewContainer, OverviewGrid, OverviewHeader } from './OverviewLayout'
import { OverviewStat } from './OverviewStat'

type HaiAeroLpOverviewProps = {
    position: ReturnType<typeof useHaiAeroLpPosition>['data']
    connected: boolean
    loading: boolean
}

const percentage = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 2 })

export function HaiAeroLpOverview({ position, connected, loading }: HaiAeroLpOverviewProps) {
    const account = connected ? position : undefined
    const { boost } = useLpRewardWeight(account?.account, 'haiAero', !!account?.account, false)
    const share = account && (account.totalStaked.isZero() ? 0 : Number(account.staked) / Number(account.totalStaked))
    const shareLabel = share === undefined ? '—' : share > 0 && share < 0.0001 ? '<0.01%' : percentage.format(share)

    return (
        <OverviewContainer>
            <OverviewHeader>
                <Text $fontWeight={700}>Staking Overview</Text>
                <GetLpButton href={haiAeroAeroLp.poolUrl} target="_blank" rel="noopener noreferrer">
                    Get haiAERO/AERO LP on Aero <ExternalLink size={14} />
                </GetLpButton>
            </OverviewHeader>
            <PoolGrid $borderOpacity={0.2}>
                <OverviewStat
                    label="Total Staked haiAERO/AERO LP"
                    labelOnTop
                    value={formatHaiAeroLpAmount(position?.totalStaked)}
                    tokenLabel={position && 'haiAERO/AERO LP'}
                    loading={loading}
                />
                <OverviewStat
                    label="My Staked haiAERO/AERO LP"
                    labelOnTop
                    value={formatHaiAeroLpAmount(account?.staked)}
                    tokenLabel={account && 'haiAERO/AERO LP'}
                    loading={connected && loading}
                />
                <OverviewStat label="My staking share" value={shareLabel} loading={connected && loading} />
                <OverviewStat
                    label="Pending withdrawal"
                    value={formatHaiAeroLpAmount(account?.pending)}
                    tokenLabel={account && 'LP'}
                    loading={connected && loading}
                />
                <OverviewStat
                    label="Withdrawal cooldown"
                    value={position ? formatTimeFromSeconds(position.cooldown) : '—'}
                    loading={loading}
                />
                {connected && (
                    <OverviewStat
                        label="My LP reward boost"
                        value={boost === undefined ? '—' : formatRewardBoost(boost)}
                        tooltip="Your share of staked KITE on Optimism increases the weight of your Base LP rewards, up to 2×. LP tokens in a pending withdrawal count until you withdraw them."
                    />
                )}
            </PoolGrid>
            <ContractLink href={`https://basescan.org/address/${haiAeroAeroLp.manager}`}>
                View staking contract on BaseScan ↗
            </ContractLink>
        </OverviewContainer>
    )
}

const PoolGrid = styled(OverviewGrid)`
    ${({ theme }) => theme.mediaWidth.upToExtraSmall`
        & > :nth-child(n) {
            grid-column: 1 / -1;
        }
    `}
`

const ContractLink = styled(Link)`
    margin-top: 16px;
    font-size: 0.8em;
`
