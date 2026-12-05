//! Constant-time RFC 7748 X25519 key generation and Diffie-Hellman with low-order rejection.

use crate::error::CoreError;
use x25519_dalek::{PublicKey, StaticSecret};
use zeroize::Zeroize;

pub const X25519_KEY_LEN: usize = 32;

/// Apply RFC 7748 scalar clamping in place / return clamped 32-byte scalar.
#[inline]
pub fn clamp_scalar(mut scalar: [u8; X25519_KEY_LEN]) -> [u8; X25519_KEY_LEN] {
    scalar[0] &= 248;
    scalar[31] &= 127;
    scalar[31] |= 64;
    scalar
}

/// Derive clamped RFC 7748 X25519 `(private_key, public_key)` from 32-byte seed.
pub fn keygen(seed32: &[u8; X25519_KEY_LEN]) -> ([u8; X25519_KEY_LEN], [u8; X25519_KEY_LEN]) {
    let priv_bytes = clamp_scalar(*seed32);
    let secret = StaticSecret::from(priv_bytes);
    let public = PublicKey::from(&secret);
    (priv_bytes, public.to_bytes())
}

/// Compute constant-time RFC 7748 X25519 shared secret, rejecting non-contributory low-order points.
pub fn diffie_hellman(
    priv32: &[u8; X25519_KEY_LEN],
    pub32: &[u8; X25519_KEY_LEN],
) -> Result<[u8; X25519_KEY_LEN], CoreError> {
    let mut secret_bytes = *priv32;
    let secret = StaticSecret::from(secret_bytes);
    secret_bytes.zeroize();
    let peer_pub = PublicKey::from(*pub32);
    let shared = secret.diffie_hellman(&peer_pub);
    if !shared.was_contributory() {
        return Err(CoreError::NonContributoryDh);
    }
    Ok(shared.to_bytes())
}
