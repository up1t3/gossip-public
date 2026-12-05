//! NIST FIPS 203 ML-KEM-768 wrapper using caller-supplied deterministic entropy seeds.

use crate::error::CoreError;
use ml_kem::{
    array::Array, kem::Decapsulate, EncapsulateDeterministic, EncodedSizeUser, KemCore, MlKem768,
    B32,
};
use zeroize::Zeroize;

pub const MLKEM768_EK_LEN: usize = 1184;
pub const MLKEM768_DK_LEN: usize = 2400;
pub const MLKEM768_CT_LEN: usize = 1088;
pub const MLKEM768_SS_LEN: usize = 32;
pub const MLKEM768_KEYGEN_SEED_LEN: usize = 64;
pub const MLKEM768_ENCAPS_SEED_LEN: usize = 32;

const KYBER_Q: u16 = 3329;
const EK_POLY_BYTES: usize = 1152; // 3 * 256 * 12 / 8

/// Validate FIPS 203 §7.2 encapsulation key modulus condition: every 12-bit integer in `t_hat` < 3329.
fn validate_ek_modulus(ek_bytes: &[u8; MLKEM768_EK_LEN]) -> Result<(), CoreError> {
    let t_bytes = &ek_bytes[..EK_POLY_BYTES];
    for chunk in t_bytes.chunks_exact(3) {
        let c0 = u16::from(chunk[0]) | (u16::from(chunk[1] & 0x0f) << 8);
        let c1 = (u16::from(chunk[1]) >> 4) | (u16::from(chunk[2]) << 4);
        if c0 >= KYBER_Q || c1 >= KYBER_Q {
            return Err(CoreError::InvalidEncapsulationKey);
        }
    }
    Ok(())
}

/// Generate a FIPS 203 ML-KEM-768 keypair `(ek_1184, dk_2400)` deterministically from 64B `d || z`.
pub fn keygen(seed64: &[u8; MLKEM768_KEYGEN_SEED_LEN]) -> ([u8; MLKEM768_EK_LEN], [u8; MLKEM768_DK_LEN]) {
    let mut d_arr = [0u8; 32];
    let mut z_arr = [0u8; 32];
    d_arr.copy_from_slice(&seed64[..32]);
    z_arr.copy_from_slice(&seed64[32..64]);

    let d = B32::from(d_arr);
    let z = B32::from(z_arr);
    let (dk, ek) = MlKem768::generate_deterministic(&d, &z);

    d_arr.zeroize();
    z_arr.zeroize();

    let ek_enc = ek.as_bytes();
    let dk_enc = dk.as_bytes();
    (ek_enc.0, dk_enc.0)
}

/// Encapsulate a 32-byte shared secret to `ek_1184` using 32-byte randomness `m`.
pub fn encapsulate(
    ek_bytes: &[u8; MLKEM768_EK_LEN],
    seed32: &[u8; MLKEM768_ENCAPS_SEED_LEN],
) -> Result<([u8; MLKEM768_CT_LEN], [u8; MLKEM768_SS_LEN]), CoreError> {
    validate_ek_modulus(ek_bytes)?;
    let ek_arr = Array(*ek_bytes);
    let ek = <MlKem768 as KemCore>::EncapsulationKey::from_bytes(&ek_arr);
    let mut m_arr = *seed32;
    let m = B32::from(m_arr);
    let (ct, ss) = ek
        .encapsulate_deterministic(&m)
        .map_err(|_| CoreError::EncryptionFailed)?;
    m_arr.zeroize();
    Ok((ct.0, ss.0))
}

/// Decapsulate ciphertext `ct_1088` using decapsulation key `dk_2400` (IND-CCA2 implicit rejection).
pub fn decapsulate(
    dk_bytes: &[u8; MLKEM768_DK_LEN],
    ct_bytes: &[u8; MLKEM768_CT_LEN],
) -> Result<[u8; MLKEM768_SS_LEN], CoreError> {
    let dk_arr = Array(*dk_bytes);
    let dk = <MlKem768 as KemCore>::DecapsulationKey::from_bytes(&dk_arr);
    let ct = Array(*ct_bytes);
    let ss = dk
        .decapsulate(&ct)
        .map_err(|_| CoreError::DecryptionFailed)?;
    Ok(ss.0)
}
