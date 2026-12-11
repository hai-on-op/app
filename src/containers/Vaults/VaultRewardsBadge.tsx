import { useWeeklyHaiRewardForHaiVelo, useWeeklyHaiRewardForHaiAero } from '~/apr/queries/useWeeklyHaiReward'
import { useAeroRewardsActive } from '~/hooks/useAeroRewardsActive'
import type { RewardToken } from '~/types/rewards'
import { RewardsTokenArray } from '~/components/TokenArray'
import { getVaultSchedule } from '~/services/rewards/vaultRewardsService'

export function VaultRewardsBadge({ collateral }: { collateral: string }) {
    const active = useAeroRewardsActive()
    const borrowTokens = getVaultSchedule(collateral, active).map(({ token }) => token)
    const velo = ['HAIVELO', 'HAIVELOV2'].includes(collateral)
    const aero = collateral === 'HAIAERO'
    const { data: veloFunding } = useWeeklyHaiRewardForHaiVelo(velo)
    const { data: aeroFunding } = useWeeklyHaiRewardForHaiAero(aero)
    const earnsHaiOnDeposit = (velo && Number(veloFunding) > 0) || (aero && Number(aeroFunding) > 0)
    if (!earnsHaiOnDeposit && !borrowTokens.length) return null

    const tokens: RewardToken[] = earnsHaiOnDeposit ? ['HAI', ...borrowTokens] : borrowTokens
    const tooltip = [
        earnsHaiOnDeposit && 'Funded HAI voting rewards vest over seven days for qualifying positions.',
        borrowTokens.length > 0 && `Earn ${borrowTokens.join(' and ')} for borrowing HAI against this asset.`,
    ]
        .filter(Boolean)
        .join(' ')

    return <RewardsTokenArray tokens={tokens} label="EARN" tooltip={tooltip} />
}
