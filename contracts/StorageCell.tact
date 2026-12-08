import "@stdlib/deploy";

message StoreCell {
    data: Slice;
    prepaidBlocks: Int;
}

message RentCell {
    address: Int;
    blocks: Int;
}

message StorageChallenge {
    address: Int;
    seed: Int;
}

message StorageProof {
    address: Int;
    seed: Int;
    proof: Int;
}

message WithdrawFees {
    amount: Int;
}

contract StorageCell with Deployable {

    owner: Address;
    rents: map<Int, Int>;
    cellSizes: map<Int, Int>;
    feesCollected: Int;

    init(owner: Address) {
        self.owner = owner;
        self.rents = emptyMap();
        self.cellSizes = emptyMap();
        self.feesCollected = 0;
    }

    fun rentPricePerBlock(): Int {
        return 10;
    }

    get fun contractBalance(): Int {
        return myBalance();
    }

    receive(msg: StoreCell) {
        let pricePerBlock: Int = self.rentPricePerBlock();
        let price: Int = pricePerBlock * msg.prepaidBlocks;
        require(ctx.value >= price, "RentCells: insufficient value");
        let addr: Int = msg.data.hash();
        self.rents.set(addr, now() + msg.prepaidBlocks);
        self.cellSizes.set(addr, msg.data.bits() / 8);
        self.feesCollected = self.feesCollected + (price / 2);
    }

    receive(msg: RentCell) {
        let expiry: Int? = self.rents.get(msg.address);
        require(expiry != null, "StorageCell: unknown cell");
        require(expiry!! > now(), "StorageCell: rent already expired");
        let pricePerBlock: Int = self.rentPricePerBlock();
        let price: Int = pricePerBlock * msg.blocks;
        require(ctx.value >= price, "StorageCell: insufficient value");
        self.rents.set(msg.address, expiry!! + msg.blocks);
        self.feesCollected = self.feesCollected + (price / 2);
    }

    receive(msg: StorageChallenge) {
        let expiry: Int? = self.rents.get(msg.address);
        require(expiry != null, "StorageCell: unknown cell");
        let proof: Int = self.proofFor(msg.address, msg.seed);
        reply(StorageProof{
            address: msg.address,
            seed: msg.seed,
            proof: proof,
        }.toCell());
    }

    receive(msg: WithdrawFees) {
        require(sender() == self.owner, "StorageCell: only owner");
        send(SendParameters{
            to: self.owner,
            value: msg.amount,
            mode: SendDefaultMode + SendIgnoreErrors,
        });
    }

    get fun expiry(address: Int): Int? {
        return self.rents.get(address);
    }

    get fun fees(): Int {
        return self.feesCollected;
    }

    fun proofFor(address: Int, seed: Int): Int {
        return address ^ seed;
    }
}
