//! C-ABI exports for WebAssembly (`wasm32-unknown-unknown`) and native FFI callers.

use core::alloc::Layout;
use core::slice;
use std::alloc::{alloc, dealloc};

use crate::error::CoreError;
use crate::{mlkem, simhash, treekem, x25519_rfc};

unsafe fn read_slice<'a>(ptr: *const u8, len: usize) -> Result<&'a [u8], CoreError> {
    if len == 0 {
        return Ok(&[]);
    }
    if ptr.is_null() {
        return Err(CoreError::InvalidArgument);
    }
    Ok(unsafe { slice::from_raw_parts(ptr, len) })
}

unsafe fn read_fixed<const N: usize>(ptr: *const u8) -> Result<&'static [u8; N], CoreError> {
    if ptr.is_null() {
        return Err(CoreError::InvalidArgument);
    }
    let s = unsafe { slice::from_raw_parts(ptr, N) };
    s.try_into().map_err(|_| CoreError::InvalidKeyLength)
}

unsafe fn write_fixed<const N: usize>(ptr: *mut u8, src: &[u8; N]) -> Result<(), CoreError> {
    if ptr.is_null() {
        return Err(CoreError::InvalidArgument);
    }
    let dst = unsafe { slice::from_raw_parts_mut(ptr, N) };
    dst.copy_from_slice(src);
    Ok(())
}

/// Allocate `size` bytes with 1-byte alignment inside WASM linear memory.
/// Returns `null` if `size == 0` or allocation fails.
#[no_mangle]
pub extern "C" fn gossip_alloc(size: usize) -> *mut u8 {
    if size == 0 {
        return core::ptr::null_mut();
    }
    let Ok(layout) = Layout::from_size_align(size, 1) else {
        return core::ptr::null_mut();
    };
    unsafe { alloc(layout) }
}

/// Deallocate a block previously allocated via `gossip_alloc(size)`.
#[no_mangle]
pub unsafe extern "C" fn gossip_dealloc(ptr: *mut u8, size: usize) {
    if ptr.is_null() || size == 0 {
        return;
    }
    if let Ok(layout) = Layout::from_size_align(size, 1) {
        unsafe { dealloc(ptr, layout) };
    }
}

unsafe fn write_allocated_buf(
    data: &[u8],
    out_ptr: *mut usize,
    out_len: *mut usize,
) -> Result<(), CoreError> {
    if out_ptr.is_null() || out_len.is_null() {
        return Err(CoreError::InvalidArgument);
    }
    if data.is_empty() {
        unsafe {
            *out_ptr = 0;
            *out_len = 0;
        }
        return Ok(());
    }
    let ptr = gossip_alloc(data.len());
    if ptr.is_null() {
        return Err(CoreError::InvalidState);
    }
    unsafe {
        core::ptr::copy_nonoverlapping(data.as_ptr(), ptr, data.len());
        *out_ptr = ptr as usize;
        *out_len = data.len();
    }
    Ok(())
}

#[no_mangle]
pub unsafe extern "C" fn gossip_mlkem768_keygen(
    seed64_ptr: *const u8,
    ek_out_ptr: *mut u8,
    dk_out_ptr: *mut u8,
) -> i32 {
    let Ok(seed) = (unsafe { read_fixed::<64>(seed64_ptr) }) else {
        return CoreError::InvalidArgument.code();
    };
    let (ek, dk) = mlkem::keygen(seed);
    if let Err(e) = unsafe { write_fixed(ek_out_ptr, &ek) } {
        return e.code();
    }
    if let Err(e) = unsafe { write_fixed(dk_out_ptr, &dk) } {
        return e.code();
    }
    0
}

#[no_mangle]
pub unsafe extern "C" fn gossip_mlkem768_encaps(
    ek_ptr: *const u8,
    seed32_ptr: *const u8,
    ct_out_ptr: *mut u8,
    ss_out_ptr: *mut u8,
) -> i32 {
    let Ok(ek) = (unsafe { read_fixed::<{ mlkem::MLKEM768_EK_LEN }>(ek_ptr) }) else {
        return CoreError::InvalidArgument.code();
    };
    let Ok(seed) = (unsafe { read_fixed::<32>(seed32_ptr) }) else {
        return CoreError::InvalidArgument.code();
    };
    match mlkem::encapsulate(ek, seed) {
        Ok((ct, ss)) => {
            if let Err(e) = unsafe { write_fixed(ct_out_ptr, &ct) } {
                return e.code();
            }
            if let Err(e) = unsafe { write_fixed(ss_out_ptr, &ss) } {
                return e.code();
            }
            0
        }
        Err(e) => e.code(),
    }
}

#[no_mangle]
pub unsafe extern "C" fn gossip_mlkem768_decaps(
    dk_ptr: *const u8,
    ct_ptr: *const u8,
    ss_out_ptr: *mut u8,
) -> i32 {
    let Ok(dk) = (unsafe { read_fixed::<{ mlkem::MLKEM768_DK_LEN }>(dk_ptr) }) else {
        return CoreError::InvalidArgument.code();
    };
    let Ok(ct) = (unsafe { read_fixed::<{ mlkem::MLKEM768_CT_LEN }>(ct_ptr) }) else {
        return CoreError::InvalidArgument.code();
    };
    match mlkem::decapsulate(dk, ct) {
        Ok(ss) => match unsafe { write_fixed(ss_out_ptr, &ss) } {
            Ok(()) => 0,
            Err(e) => e.code(),
        },
        Err(e) => e.code(),
    }
}

#[no_mangle]
pub unsafe extern "C" fn gossip_x25519_keygen(
    seed32_ptr: *const u8,
    priv_out_ptr: *mut u8,
    pub_out_ptr: *mut u8,
) -> i32 {
    let Ok(seed) = (unsafe { read_fixed::<32>(seed32_ptr) }) else {
        return CoreError::InvalidArgument.code();
    };
    let (priv_k, pub_k) = x25519_rfc::keygen(seed);
    if let Err(e) = unsafe { write_fixed(priv_out_ptr, &priv_k) } {
        return e.code();
    }
    if let Err(e) = unsafe { write_fixed(pub_out_ptr, &pub_k) } {
        return e.code();
    }
    0
}

#[no_mangle]
pub unsafe extern "C" fn gossip_x25519_dh(
    priv32_ptr: *const u8,
    pub32_ptr: *const u8,
    ss_out_ptr: *mut u8,
) -> i32 {
    let Ok(priv32) = (unsafe { read_fixed::<32>(priv32_ptr) }) else {
        return CoreError::InvalidArgument.code();
    };
    let Ok(pub32) = (unsafe { read_fixed::<32>(pub32_ptr) }) else {
        return CoreError::InvalidArgument.code();
    };
    match x25519_rfc::diffie_hellman(priv32, pub32) {
        Ok(ss) => match unsafe { write_fixed(ss_out_ptr, &ss) } {
            Ok(()) => 0,
            Err(e) => e.code(),
        },
        Err(e) => e.code(),
    }
}

#[no_mangle]
pub unsafe extern "C" fn gossip_blake3_hash(
    data_ptr: *const u8,
    data_len: usize,
    out32_ptr: *mut u8,
) -> i32 {
    let Ok(data) = (unsafe { read_slice(data_ptr, data_len) }) else {
        return CoreError::InvalidArgument.code();
    };
    let digest = simhash::blake3_hash(data);
    match unsafe { write_fixed(out32_ptr, &digest) } {
        Ok(()) => 0,
        Err(e) => e.code(),
    }
}

#[no_mangle]
pub unsafe extern "C" fn gossip_simhash128(
    tokens_ptr: *const u8,
    tokens_len: usize,
    out16_ptr: *mut u8,
) -> i32 {
    let Ok(tokens) = (unsafe { read_slice(tokens_ptr, tokens_len) }) else {
        return CoreError::InvalidArgument.code();
    };
    let fp = simhash::blake3_simhash_128(tokens);
    match unsafe { write_fixed(out16_ptr, &fp) } {
        Ok(()) => 0,
        Err(e) => e.code(),
    }
}

#[no_mangle]
pub unsafe extern "C" fn gossip_hamming128(a16_ptr: *const u8, b16_ptr: *const u8) -> i32 {
    let Ok(a) = (unsafe { read_fixed::<16>(a16_ptr) }) else {
        return CoreError::InvalidArgument.code();
    };
    let Ok(b) = (unsafe { read_fixed::<16>(b16_ptr) }) else {
        return CoreError::InvalidArgument.code();
    };
    simhash::hamming_distance_128(a, b) as i32
}

#[no_mangle]
pub unsafe extern "C" fn gossip_treekem_create(
    creator_secret32_ptr: *const u8,
    out_state_ptr: *mut usize,
    out_state_len: *mut usize,
) -> i32 {
    let Ok(secret) = (unsafe { read_fixed::<32>(creator_secret32_ptr) }) else {
        return CoreError::InvalidArgument.code();
    };
    let state = treekem::create(secret);
    match unsafe { write_allocated_buf(&state, out_state_ptr, out_state_len) } {
        Ok(()) => 0,
        Err(e) => e.code(),
    }
}

#[no_mangle]
pub unsafe extern "C" fn gossip_treekem_add(
    state_ptr: *const u8,
    state_len: usize,
    new_pub32_ptr: *const u8,
    entropy32_ptr: *const u8,
    out_epoch_key32_ptr: *mut u8,
    out_state_ptr: *mut usize,
    out_state_len: *mut usize,
    out_commit_ptr: *mut usize,
    out_commit_len: *mut usize,
) -> i32 {
    let Ok(state) = (unsafe { read_slice(state_ptr, state_len) }) else {
        return CoreError::InvalidArgument.code();
    };
    let Ok(new_pub) = (unsafe { read_fixed::<32>(new_pub32_ptr) }) else {
        return CoreError::InvalidArgument.code();
    };
    let Ok(entropy) = (unsafe { read_fixed::<32>(entropy32_ptr) }) else {
        return CoreError::InvalidArgument.code();
    };
    if out_epoch_key32_ptr.is_null()
        || out_state_ptr.is_null()
        || out_state_len.is_null()
        || out_commit_ptr.is_null()
        || out_commit_len.is_null()
    {
        return CoreError::InvalidArgument.code();
    }

    match treekem::add_member(state, new_pub, entropy) {
        Ok(res) => {
            if let Err(e) = unsafe { write_fixed(out_epoch_key32_ptr, &res.epoch_key) } {
                return e.code();
            }
            if let Err(e) = unsafe { write_allocated_buf(&res.state_bytes, out_state_ptr, out_state_len) } {
                return e.code();
            }
            if let Err(e) = unsafe { write_allocated_buf(&res.commit_bytes, out_commit_ptr, out_commit_len) } {
                let s_ptr = unsafe { *out_state_ptr } as *mut u8;
                let s_len = unsafe { *out_state_len };
                unsafe { gossip_dealloc(s_ptr, s_len) };
                unsafe {
                    *out_state_ptr = 0;
                    *out_state_len = 0;
                }
                return e.code();
            }
            0
        }
        Err(e) => e.code(),
    }
}

#[no_mangle]
pub unsafe extern "C" fn gossip_treekem_remove(
    state_ptr: *const u8,
    state_len: usize,
    leaf_index: u32,
    entropy32_ptr: *const u8,
    out_epoch_key32_ptr: *mut u8,
    out_state_ptr: *mut usize,
    out_state_len: *mut usize,
    out_commit_ptr: *mut usize,
    out_commit_len: *mut usize,
) -> i32 {
    let Ok(state) = (unsafe { read_slice(state_ptr, state_len) }) else {
        return CoreError::InvalidArgument.code();
    };
    let Ok(entropy) = (unsafe { read_fixed::<32>(entropy32_ptr) }) else {
        return CoreError::InvalidArgument.code();
    };
    if out_epoch_key32_ptr.is_null()
        || out_state_ptr.is_null()
        || out_state_len.is_null()
        || out_commit_ptr.is_null()
        || out_commit_len.is_null()
    {
        return CoreError::InvalidArgument.code();
    }

    match treekem::remove_member(state, leaf_index, entropy) {
        Ok(res) => {
            if let Err(e) = unsafe { write_fixed(out_epoch_key32_ptr, &res.epoch_key) } {
                return e.code();
            }
            if let Err(e) = unsafe { write_allocated_buf(&res.state_bytes, out_state_ptr, out_state_len) } {
                return e.code();
            }
            if let Err(e) = unsafe { write_allocated_buf(&res.commit_bytes, out_commit_ptr, out_commit_len) } {
                let s_ptr = unsafe { *out_state_ptr } as *mut u8;
                let s_len = unsafe { *out_state_len };
                unsafe { gossip_dealloc(s_ptr, s_len) };
                unsafe {
                    *out_state_ptr = 0;
                    *out_state_len = 0;
                }
                return e.code();
            }
            0
        }
        Err(e) => e.code(),
    }
}

#[no_mangle]
pub unsafe extern "C" fn gossip_treekem_process_commit(
    state_ptr: *const u8,
    state_len: usize,
    my_leaf_index: u32,
    my_leaf_priv32_ptr: *const u8,
    commit_ptr: *const u8,
    commit_len: usize,
    out_epoch_key32_ptr: *mut u8,
    out_state_ptr: *mut usize,
    out_state_len: *mut usize,
) -> i32 {
    let Ok(state) = (unsafe { read_slice(state_ptr, state_len) }) else {
        return CoreError::InvalidArgument.code();
    };
    let Ok(priv32) = (unsafe { read_fixed::<32>(my_leaf_priv32_ptr) }) else {
        return CoreError::InvalidArgument.code();
    };
    let Ok(commit) = (unsafe { read_slice(commit_ptr, commit_len) }) else {
        return CoreError::InvalidArgument.code();
    };
    if out_epoch_key32_ptr.is_null() || out_state_ptr.is_null() || out_state_len.is_null() {
        return CoreError::InvalidArgument.code();
    }

    match treekem::process_commit(state, my_leaf_index, priv32, commit) {
        Ok(res) => {
            if let Err(e) = unsafe { write_fixed(out_epoch_key32_ptr, &res.epoch_key) } {
                return e.code();
            }
            if let Err(e) = unsafe { write_allocated_buf(&res.state_bytes, out_state_ptr, out_state_len) } {
                return e.code();
            }
            0
        }
        Err(e) => e.code(),
    }
}
