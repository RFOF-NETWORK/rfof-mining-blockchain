use sha3::{Digest, Sha3_256};

pub const MAX_DATA_SIZE: usize = 1023;
pub const MAX_REFS: usize = 4;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Cell {
    pub data: Vec<u8>,
    pub refs: Vec<Cell>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CellError {
    DataTooLarge,
    TooManyRefs,
    BadMagic,
    Truncated,
    IndexOutOfBounds,
}

impl std::fmt::Display for CellError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            CellError::DataTooLarge => write!(f, "cell: data exceeds 1023 bytes"),
            CellError::TooManyRefs => write!(f, "cell: more than 4 references"),
            CellError::BadMagic => write!(f, "boc: bad magic"),
            CellError::Truncated => write!(f, "boc: truncated bag"),
            CellError::IndexOutOfBounds => write!(f, "boc: reference index out of bounds"),
        }
    }
}

impl std::error::Error for CellError {}

impl Cell {
    pub fn new(data: Vec<u8>, refs: Vec<Cell>) -> Result<Self, CellError> {
        if data.len() > MAX_DATA_SIZE {
            return Err(CellError::DataTooLarge);
        }
        if refs.len() > MAX_REFS {
            return Err(CellError::TooManyRefs);
        }
        Ok(Cell { data, refs })
    }

    pub fn hash(&self) -> [u8; 32] {
        let mut hasher = Sha3_256::new();
        hasher.update((self.data.len() as u32).to_be_bytes());
        hasher.update(&self.data);
        hasher.update((self.refs.len() as u32).to_be_bytes());
        for r in &self.refs {
            hasher.update(r.hash());
        }
        hasher.finalize().into()
    }

    pub fn encode(&self) -> Result<Vec<u8>, CellError> {
        self.validate()?;
        let mut order: Vec<&Cell> = Vec::new();
        let mut index = std::collections::HashMap::new();
        self.collect(&mut order, &mut index);

        let mut buf = Vec::with_capacity(4096);
        buf.extend_from_slice(b"RBOC");
        buf.extend_from_slice(&(order.len() as u32).to_be_bytes());
        for cell in &order {
            buf.extend_from_slice(&(cell.data.len() as u32).to_be_bytes());
            buf.extend_from_slice(&cell.data);
            buf.push(cell.refs.len() as u8);
            for r in &cell.refs {
                buf.extend_from_slice(&index[&r.hash()].to_be_bytes());
            }
        }
        Ok(buf)
    }

    pub fn decode(data: &[u8]) -> Result<Self, CellError> {
        if data.len() < 8 {
            return Err(CellError::Truncated);
        }
        if &data[0..4] != b"RBOC" {
            return Err(CellError::BadMagic);
        }
        let count = u32::from_be_bytes([data[4], data[5], data[6], data[7]]);
        if count == 0 || count as usize > data.len() {
            return Err(CellError::Truncated);
        }
        let mut pos = 8usize;
        let mut cells: Vec<Cell> = Vec::with_capacity(count as usize);
        let mut ref_lists: Vec<Vec<u32>> = Vec::with_capacity(count as usize);

        for _ in 0..count {
            if pos + 4 > data.len() {
                return Err(CellError::Truncated);
            }
            let data_len = u32::from_be_bytes([data[pos], data[pos + 1], data[pos + 2], data[pos + 3]]) as usize;
            pos += 4;
            if pos + data_len + 1 > data.len() {
                return Err(CellError::Truncated);
            }
            let c_data = data[pos..pos + data_len].to_vec();
            pos += data_len;
            let ref_count = data[pos] as usize;
            pos += 1;
            if ref_count > MAX_REFS {
                return Err(CellError::TooManyRefs);
            }
            let mut refs = Vec::with_capacity(ref_count);
            for _ in 0..ref_count {
                if pos + 4 > data.len() {
                    return Err(CellError::Truncated);
                }
                refs.push(u32::from_be_bytes([
                    data[pos],
                    data[pos + 1],
                    data[pos + 2],
                    data[pos + 3],
                ]));
                pos += 4;
            }
            cells.push(Cell { data: c_data, refs: Vec::new() });
            ref_lists.push(refs);
        }

        for (i, refs) in ref_lists.into_iter().enumerate() {
            for idx in refs {
                if idx as usize >= cells.len() {
                    return Err(CellError::IndexOutOfBounds);
                }
                let referenced = cells[idx as usize].clone();
                cells[i].refs.push(referenced);
            }
        }
        Ok(cells.remove(0))
    }

    fn validate(&self) -> Result<(), CellError> {
        if self.data.len() > MAX_DATA_SIZE {
            return Err(CellError::DataTooLarge);
        }
        if self.refs.len() > MAX_REFS {
            return Err(CellError::TooManyRefs);
        }
        for r in &self.refs {
            r.validate()?;
        }
        Ok(())
    }

    fn collect<'a>(&'a self, order: &mut Vec<&'a Cell>, index: &mut std::collections::HashMap<[u8; 32], u32>) -> u32 {
        let h = self.hash();
        if let Some(&idx) = index.get(&h) {
            return idx;
        }
        let idx = order.len() as u32;
        order.push(self);
        index.insert(h, idx);
        for r in &self.refs {
            r.collect(order, index);
        }
        idx
    }
}

pub fn merkle_root(hashes: &[[u8; 32]]) -> [u8; 32] {
    let mut hasher = Sha3_256::new();
    hasher.update((hashes.len() as u32).to_be_bytes());
    for h in hashes {
        hasher.update(h);
    }
    hasher.finalize().into()
}

pub fn weight(stake: u64, storage: u64) -> f64 {
    ((1.0 + stake as f64).sqrt()) * ((1.0 + storage as f64).sqrt())
}

pub fn leading_zero_bits(hash: &[u8; 32]) -> u32 {
    let mut zeros = 0u32;
    for &b in hash {
        if b == 0 {
            zeros += 8;
            continue;
        }
        for bit in (0..8).rev() {
            if b & (1 << bit) == 0 {
                zeros += 1;
            } else {
                return zeros;
            }
        }
    }
    zeros
}

pub const BLOCK_REWARD: u64 = 50;
pub const HALVING_INTERVAL: u64 = 4 * 365 * 24 * 3600 / 6;
pub const MINER_SHARE: u64 = 80;
pub const RENT_BURN_RATE: u64 = 50;

pub fn reward_at(height: u64) -> u64 {
    let mut reward = BLOCK_REWARD;
    for _ in 0..(height / HALVING_INTERVAL) {
        reward /= 2;
        if reward == 0 {
            return 0;
        }
    }
    reward
}

pub fn split_reward(reward: u64) -> (u64, u64) {
    let miner = reward * MINER_SHARE / 100;
    (miner, reward - miner)
}

pub fn split_rent(rent: u64) -> (u64, u64) {
    let burned = rent * RENT_BURN_RATE / 100;
    (burned, rent - burned)
}

#[cfg(test)]
mod lib_test;
