//! BLAKE3 hashing and 128-bit token-weighted blind semantic SimHash + Hamming distance.

/// Compute 32-byte BLAKE3 digest of arbitrary bytes.
#[inline]
pub fn blake3_hash(data: &[u8]) -> [u8; 32] {
    *blake3::hash(data).as_bytes()
}

#[inline]
fn fold_token(accum: &mut [i64; 128], raw_tok: &str) -> bool {
    let norm = raw_tok.trim().to_lowercase();
    if norm.is_empty() {
        return false;
    }
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"GOSSIP-SIMHASH-128\0");
    hasher.update(norm.as_bytes());
    let digest = hasher.finalize();
    let bytes = digest.as_bytes();
    for (bit_idx, slot) in accum.iter_mut().enumerate() {
        let bit = (bytes[bit_idx >> 3] >> (bit_idx & 7)) & 1;
        if bit == 1 {
            *slot += 1;
        } else {
            *slot -= 1;
        }
    }
    true
}

/// Compute 128-bit token-weighted SimHash from UTF-8 tokens joined by whitespace or delimiters.
///
/// Order-invariant across token permutations; preserves term frequency weights and folds Unicode
/// case so semantically similar SEL intents have small Hamming distance while distinct topics
/// average ~64 bits.
pub fn blake3_simhash_128(tokens_joined_utf8: &[u8]) -> [u8; 16] {
    if tokens_joined_utf8.is_empty() {
        return [0u8; 16];
    }

    let text = String::from_utf8_lossy(tokens_joined_utf8);
    let mut accum = [0i64; 128];
    let mut token_count = 0usize;

    // Primary pass: extract Unicode alphanumeric runs (handles Cyrillic, Latin, digits, tags).
    let mut current = String::new();
    for ch in text.chars() {
        if ch.is_alphanumeric() || ch == '_' || ch == '-' {
            current.push(ch);
        } else if !current.is_empty() {
            if fold_token(&mut accum, &current) {
                token_count += 1;
            }
            current.clear();
        }
    }
    if !current.is_empty() && fold_token(&mut accum, &current) {
        token_count += 1;
    }

    // Fallback pass when input consists solely of non-alphanumeric symbols separated by whitespace/commas.
    if token_count == 0 {
        for part in text.split(|c: char| c.is_whitespace() || c == ',' || c == ';' || c == '\0') {
            if fold_token(&mut accum, part) {
                token_count += 1;
            }
        }
    }

    if token_count == 0 {
        return [0u8; 16];
    }

    let mut out = [0u8; 16];
    for (bit_idx, &score) in accum.iter().enumerate() {
        if score > 0 {
            out[bit_idx >> 3] |= 1u8 << (bit_idx & 7);
        }
    }
    out
}

/// Compute Hamming distance (0..=128) between two 128-bit SimHash fingerprints.
#[inline]
pub fn hamming_distance_128(a: &[u8; 16], b: &[u8; 16]) -> u32 {
    let mut dist = 0u32;
    for i in 0..16 {
        dist += (a[i] ^ b[i]).count_ones();
    }
    dist
}
