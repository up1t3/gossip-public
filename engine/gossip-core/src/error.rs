//! Error types and C-ABI status codes for `gossip-core`.

use core::fmt;

/// Unified error type returned by `gossip-core` cryptographic primitives.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CoreError {
    InvalidArgument,
    InvalidKeyLength,
    NonContributoryDh,
    EncryptionFailed,
    DecryptionFailed,
    InvalidState,
    InvalidCommit,
    MemberEvicted,
    NoDecryptablePath,
    InvalidEncapsulationKey,
}

impl CoreError {
    /// Convert error to a deterministic negative C-ABI error code.
    #[inline]
    pub const fn code(self) -> i32 {
        match self {
            Self::InvalidArgument => -1,
            Self::InvalidKeyLength => -2,
            Self::NonContributoryDh => -3,
            Self::EncryptionFailed => -4,
            Self::DecryptionFailed => -5,
            Self::InvalidState => -6,
            Self::InvalidCommit => -7,
            Self::MemberEvicted => -8,
            Self::NoDecryptablePath => -9,
            Self::InvalidEncapsulationKey => -10,
        }
    }
}

impl fmt::Display for CoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidArgument => write!(f, "invalid argument or null pointer"),
            Self::InvalidKeyLength => write!(f, "invalid key or buffer length"),
            Self::NonContributoryDh => write!(f, "non-contributory X25519 low-order point"),
            Self::EncryptionFailed => write!(f, "AEAD encryption failed"),
            Self::DecryptionFailed => write!(f, "AEAD authentication tag mismatch"),
            Self::InvalidState => write!(f, "corrupt or incompatible TreeKEM state"),
            Self::InvalidCommit => write!(f, "corrupt or epoch-mismatched TreeKEM commit"),
            Self::MemberEvicted => write!(f, "member leaf is blank or evicted"),
            Self::NoDecryptablePath => write!(f, "no decryptable copath secret for member"),
            Self::InvalidEncapsulationKey => write!(f, "invalid FIPS 203 ML-KEM-768 encapsulation key"),
        }
    }
}
