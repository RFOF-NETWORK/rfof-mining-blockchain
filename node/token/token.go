package token

const (
	BlockReward = 50

	HalvingInterval = 4 * 365 * 24 * 3600 / 6

	MinerShare     = 80
	EcosystemShare = 20

	RentBurnRate = 50
)

type Supply struct {
	Total         uint64
	Miners        uint64
	EcosystemFund uint64
	Burned        uint64
}

func RewardAt(height uint64) uint64 {
	era := height / HalvingInterval
	var reward uint64 = BlockReward
	for i := uint64(0); i < era; i++ {
		reward /= 2
		if reward == 0 {
			return 0
		}
	}
	return reward
}

func SplitReward(reward uint64) (miner uint64, ecosystem uint64) {
	miner = reward * MinerShare / 100
	ecosystem = reward - miner
	return miner, ecosystem
}

func SplitRent(rent uint64) (burned uint64, providers uint64) {
	burned = rent * RentBurnRate / 100
	providers = rent - burned
	return burned, providers
}

func MaxSupply() uint64 {
	var total uint64
	for height := uint64(0); ; height += HalvingInterval {
		eraReward := RewardAt(height)
		if eraReward == 0 {
			break
		}
		total += eraReward * HalvingInterval
	}
	return total
}
