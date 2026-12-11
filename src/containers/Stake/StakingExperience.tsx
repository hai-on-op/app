import { useState } from 'react'

import type { StakingConfig } from '~/types/stakingConfig'
import { createStakingClient } from '~/services/staking/client'
import { NavContainer } from '~/components/NavContainer'
import { StakingBodyGrid } from './Manage/layout'
import { Overview } from './Manage/Overview'
import { ManageStaking } from './Manage/ManageStaking'
import { StakeActivity } from './Activity'

export type StakingSimulation = {
    stakingAmount: string
    unstakingAmount: string
    setStakingAmount: (amount: string) => void
    setUnstakingAmount: (amount: string) => void
}

type StakingExperienceProps = {
    config: StakingConfig
    client?: ReturnType<typeof createStakingClient>
}

export function StakingExperience({ config, client }: StakingExperienceProps) {
    const [_client] = useState(client || createStakingClient(config))
    const [navIndex, setNavIndex] = useState(0)
    const [stakingAmount, setStakingAmount] = useState('')
    const [unstakingAmount, setUnstakingAmount] = useState('')

    const simulation: StakingSimulation = {
        stakingAmount,
        unstakingAmount,
        setStakingAmount,
        setUnstakingAmount,
    }

    return (
        <NavContainer
            navItems={[`Manage`, 'Activity']}
            selected={navIndex}
            onSelect={(i: number) => setNavIndex(i)}
            compactQuery="upToMedium"
            headerContent={<></>}
        >
            {navIndex === 0 ? (
                <StakingBodyGrid>
                    <Overview simulation={simulation} config={config} />
                    <ManageStaking simulation={simulation} config={config} />
                </StakingBodyGrid>
            ) : (
                <StakeActivity config={config} />
            )}
        </NavContainer>
    )
}
