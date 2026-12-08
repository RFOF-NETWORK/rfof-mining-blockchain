use crate::{merkle_root, reward_at, split_rent, split_reward, weight, Cell, CellError,
            HALVING_INTERVAL, MAX_DATA_SIZE, MAX_REFS};

fn leaf(data: &[u8]) -> Cell {
    Cell::new(data.to_vec(), Vec::new()).unwrap()
}

#[test]
fn hash_is_deterministic_and_structure_sensitive() {
    let l = leaf(b"payload");
    let a = Cell::new(b"root".to_vec(), vec![l.clone()]).unwrap();
    let b = Cell::new(b"root".to_vec(), vec![l.clone()]).unwrap();
    assert_eq!(a.hash(), b.hash());

    let x = leaf(b"x");
    let y = leaf(b"y");
    let left = Cell::new(b"p".to_vec(), vec![x.clone(), y.clone()]).unwrap();
    let right = Cell::new(b"p".to_vec(), vec![y, x]).unwrap();
    assert_ne!(left.hash(), right.hash());
}

#[test]
fn boc_round_trip_with_dedup() {
    let big = leaf(&vec![0xAB_u8; MAX_DATA_SIZE]);
    let l = leaf(b"leaf-1");
    let root = Cell::new(b"root".to_vec(), vec![l.clone(), big.clone(), l]).unwrap();

    let enc = root.encode().unwrap();
    let count = u32::from_be_bytes([enc[4], enc[5], enc[6], enc[7]]);
    assert_eq!(count, 3);

    let dec = Cell::decode(&enc).unwrap();
    assert_eq!(dec.hash(), root.hash());
    assert_eq!(dec.refs.len(), 3);
    assert_eq!(dec.refs[1].data.len(), MAX_DATA_SIZE);
    assert_eq!(dec.refs[0].hash(), dec.refs[2].hash());
}

#[test]
fn limit_errors() {
    assert_eq!(
        Cell::new(vec![0u8; MAX_DATA_SIZE + 1], Vec::new()).unwrap_err(),
        CellError::DataTooLarge
    );
    let l = leaf(b"l");
    assert_eq!(
        Cell::new(b"r".to_vec(), vec![l.clone(); MAX_REFS + 1]).unwrap_err(),
        CellError::TooManyRefs
    );
    assert!(Cell::new(vec![0u8; MAX_DATA_SIZE], vec![l.clone(), l.clone(), l.clone(), l])
        .is_ok());
}

#[test]
fn decode_rejects_garbage() {
    assert_eq!(Cell::decode(b"nonsense").unwrap_err(), CellError::BadMagic);
    assert_eq!(Cell::decode(b"RB").unwrap_err(), CellError::Truncated);
    let mut corrupt = leaf(b"x").encode().unwrap();
    corrupt[4] = 0xFF;
    corrupt[5] = 0xFF;
    corrupt[6] = 0xFF;
    corrupt[7] = 0xFF;
    assert!(Cell::decode(&corrupt).is_err());
}

#[test]
fn merkle_root_order_sensitive() {
    let a = leaf(b"a");
    let b = leaf(b"b");
    let r1 = merkle_root(&[a.hash(), b.hash()]);
    let r2 = merkle_root(&[a.hash(), b.hash()]);
    let r3 = merkle_root(&[b.hash(), a.hash()]);
    assert_eq!(r1, r2);
    assert_ne!(r1, r3);
}

#[test]
fn weight_requires_both_dimensions() {
    assert_eq!(weight(0, 0), 1.0);
    assert!(weight(1_000_000, 0) < weight(1_000_000, 1_000_000));
    assert!(weight(1_000_000, 0) < 2.0 * weight(250_000, 0));
}

#[test]
fn emission_halving_and_splits() {
    assert_eq!(reward_at(0), 50);
    assert_eq!(reward_at(HALVING_INTERVAL), 25);
    assert_eq!(reward_at(3 * HALVING_INTERVAL + 7), 6);
    assert_eq!(split_reward(50), (40, 10));
    assert_eq!(split_rent(10), (5, 5));
}

#[test]
fn leading_zero_counts() {
    use crate::leading_zero_bits;
    assert_eq!(leading_zero_bits(&[0u8; 32]), 256);
    let mut h = [0u8; 32];
    h[1] = 0xFF;
    assert_eq!(leading_zero_bits(&h), 8);
}
