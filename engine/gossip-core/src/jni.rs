//! Optional Android JNI wrappers enabled with `--features android-jni`.

use jni::objects::{JByteArray, JClass};
use jni::sys::{jbyteArray, jint, jobjectArray};
use jni::JNIEnv;

use crate::{mlkem, simhash, treekem, x25519_rfc};

fn throw_illegal_arg(env: &mut JNIEnv<'_>, msg: &str) {
    let _ = env.throw_new("java/lang/IllegalArgumentException", msg);
}

fn read_exact_bytes<const N: usize>(
    env: &mut JNIEnv<'_>,
    arr: &JByteArray<'_>,
    label: &str,
) -> Option<[u8; N]> {
    let Ok(vec) = env.convert_byte_array(arr) else {
        throw_illegal_arg(env, &format!("failed to read {label}"));
        return None;
    };
    if vec.len() != N {
        throw_illegal_arg(
            env,
            &format!("invalid {label} length: expected {N}, got {}", vec.len()),
        );
        return None;
    }
    let mut out = [0u8; N];
    out.copy_from_slice(&vec);
    Some(out)
}

fn new_byte_array_pair(
    env: &mut JNIEnv<'_>,
    first: &[u8],
    second: &[u8],
) -> jobjectArray {
    let Ok(cls) = env.find_class("[B") else {
        return core::ptr::null_mut();
    };
    let Ok(a) = env.byte_array_from_slice(first) else {
        return core::ptr::null_mut();
    };
    let Ok(b) = env.byte_array_from_slice(second) else {
        return core::ptr::null_mut();
    };
    let Ok(arr) = env.new_object_array(2, cls, a) else {
        return core::ptr::null_mut();
    };
    if env.set_object_array_element(&arr, 1, b).is_err() {
        return core::ptr::null_mut();
    }
    arr.into_raw()
}

fn new_byte_array_triple(
    env: &mut JNIEnv<'_>,
    first: &[u8],
    second: &[u8],
    third: &[u8],
) -> jobjectArray {
    let Ok(cls) = env.find_class("[B") else {
        return core::ptr::null_mut();
    };
    let Ok(a) = env.byte_array_from_slice(first) else {
        return core::ptr::null_mut();
    };
    let Ok(b) = env.byte_array_from_slice(second) else {
        return core::ptr::null_mut();
    };
    let Ok(c) = env.byte_array_from_slice(third) else {
        return core::ptr::null_mut();
    };
    let Ok(arr) = env.new_object_array(3, cls, a) else {
        return core::ptr::null_mut();
    };
    if env.set_object_array_element(&arr, 1, b).is_err() {
        return core::ptr::null_mut();
    }
    if env.set_object_array_element(&arr, 2, c).is_err() {
        return core::ptr::null_mut();
    }
    arr.into_raw()
}

#[no_mangle]
pub extern "system" fn Java_com_gossip_core_GossipCoreNative_mlkem768Keygen<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    seed64: JByteArray<'local>,
) -> jobjectArray {
    let Some(seed) = read_exact_bytes::<64>(&mut env, &seed64, "seed64") else {
        return core::ptr::null_mut();
    };
    let (ek, dk) = mlkem::keygen(&seed);
    new_byte_array_pair(&mut env, &ek, &dk)
}

#[no_mangle]
pub extern "system" fn Java_com_gossip_core_GossipCoreNative_mlkem768Encaps<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    ek1184: JByteArray<'local>,
    seed32: JByteArray<'local>,
) -> jobjectArray {
    let Some(ek) = read_exact_bytes::<1184>(&mut env, &ek1184, "ek1184") else {
        return core::ptr::null_mut();
    };
    let Some(seed) = read_exact_bytes::<32>(&mut env, &seed32, "seed32") else {
        return core::ptr::null_mut();
    };
    match mlkem::encapsulate(&ek, &seed) {
        Ok((ct, ss)) => new_byte_array_pair(&mut env, &ct, &ss),
        Err(e) => {
            throw_illegal_arg(&mut env, &e.to_string());
            core::ptr::null_mut()
        }
    }
}

#[no_mangle]
pub extern "system" fn Java_com_gossip_core_GossipCoreNative_mlkem768Decaps<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    dk2400: JByteArray<'local>,
    ct1088: JByteArray<'local>,
) -> jbyteArray {
    let Some(dk) = read_exact_bytes::<2400>(&mut env, &dk2400, "dk2400") else {
        return core::ptr::null_mut();
    };
    let Some(ct) = read_exact_bytes::<1088>(&mut env, &ct1088, "ct1088") else {
        return core::ptr::null_mut();
    };
    match mlkem::decapsulate(&dk, &ct) {
        Ok(ss) => env
            .byte_array_from_slice(&ss)
            .map(|a| a.into_raw())
            .unwrap_or(core::ptr::null_mut()),
        Err(e) => {
            throw_illegal_arg(&mut env, &e.to_string());
            core::ptr::null_mut()
        }
    }
}

#[no_mangle]
pub extern "system" fn Java_com_gossip_core_GossipCoreNative_x25519Keygen<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    seed32: JByteArray<'local>,
) -> jobjectArray {
    let Some(seed) = read_exact_bytes::<32>(&mut env, &seed32, "seed32") else {
        return core::ptr::null_mut();
    };
    let (priv_k, pub_k) = x25519_rfc::keygen(&seed);
    new_byte_array_pair(&mut env, &priv_k, &pub_k)
}

#[no_mangle]
pub extern "system" fn Java_com_gossip_core_GossipCoreNative_x25519Dh<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    priv32: JByteArray<'local>,
    pub32: JByteArray<'local>,
) -> jbyteArray {
    let Some(sk) = read_exact_bytes::<32>(&mut env, &priv32, "priv32") else {
        return core::ptr::null_mut();
    };
    let Some(pk) = read_exact_bytes::<32>(&mut env, &pub32, "pub32") else {
        return core::ptr::null_mut();
    };
    match x25519_rfc::diffie_hellman(&sk, &pk) {
        Ok(ss) => env
            .byte_array_from_slice(&ss)
            .map(|a| a.into_raw())
            .unwrap_or(core::ptr::null_mut()),
        Err(e) => {
            throw_illegal_arg(&mut env, &e.to_string());
            core::ptr::null_mut()
        }
    }
}

#[no_mangle]
pub extern "system" fn Java_com_gossip_core_GossipCoreNative_blake3Hash<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    data: JByteArray<'local>,
) -> jbyteArray {
    let Ok(bytes) = env.convert_byte_array(&data) else {
        throw_illegal_arg(&mut env, "failed to read data");
        return core::ptr::null_mut();
    };
    let digest = simhash::blake3_hash(&bytes);
    env.byte_array_from_slice(&digest)
        .map(|a| a.into_raw())
        .unwrap_or(core::ptr::null_mut())
}

#[no_mangle]
pub extern "system" fn Java_com_gossip_core_GossipCoreNative_simhash128<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    tokens: JByteArray<'local>,
) -> jbyteArray {
    let Ok(bytes) = env.convert_byte_array(&tokens) else {
        throw_illegal_arg(&mut env, "failed to read tokens");
        return core::ptr::null_mut();
    };
    let fp = simhash::blake3_simhash_128(&bytes);
    env.byte_array_from_slice(&fp)
        .map(|a| a.into_raw())
        .unwrap_or(core::ptr::null_mut())
}

#[no_mangle]
pub extern "system" fn Java_com_gossip_core_GossipCoreNative_hamming128<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    a16: JByteArray<'local>,
    b16: JByteArray<'local>,
) -> jint {
    let Some(a) = read_exact_bytes::<16>(&mut env, &a16, "a16") else {
        return -1;
    };
    let Some(b) = read_exact_bytes::<16>(&mut env, &b16, "b16") else {
        return -1;
    };
    simhash::hamming_distance_128(&a, &b) as jint
}

#[no_mangle]
pub extern "system" fn Java_com_gossip_core_GossipCoreNative_treekemCreate<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    secret32: JByteArray<'local>,
) -> jbyteArray {
    let Some(secret) = read_exact_bytes::<32>(&mut env, &secret32, "secret32") else {
        return core::ptr::null_mut();
    };
    let state = treekem::create(&secret);
    env.byte_array_from_slice(&state)
        .map(|a| a.into_raw())
        .unwrap_or(core::ptr::null_mut())
}

#[no_mangle]
pub extern "system" fn Java_com_gossip_core_GossipCoreNative_treekemAdd<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    state: JByteArray<'local>,
    new_pub32: JByteArray<'local>,
    entropy32: JByteArray<'local>,
) -> jobjectArray {
    let Ok(state_bytes) = env.convert_byte_array(&state) else {
        throw_illegal_arg(&mut env, "failed to read state");
        return core::ptr::null_mut();
    };
    let Some(pub32) = read_exact_bytes::<32>(&mut env, &new_pub32, "new_pub32") else {
        return core::ptr::null_mut();
    };
    let Some(ent32) = read_exact_bytes::<32>(&mut env, &entropy32, "entropy32") else {
        return core::ptr::null_mut();
    };
    match treekem::add_member(&state_bytes, &pub32, &ent32) {
        Ok(res) => new_byte_array_triple(&mut env, &res.state_bytes, &res.commit_bytes, &res.epoch_key),
        Err(e) => {
            throw_illegal_arg(&mut env, &e.to_string());
            core::ptr::null_mut()
        }
    }
}

#[no_mangle]
pub extern "system" fn Java_com_gossip_core_GossipCoreNative_treekemRemove<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    state: JByteArray<'local>,
    leaf_index: jint,
    entropy32: JByteArray<'local>,
) -> jobjectArray {
    if leaf_index < 0 {
        throw_illegal_arg(&mut env, "leaf_index must be non-negative");
        return core::ptr::null_mut();
    }
    let Ok(state_bytes) = env.convert_byte_array(&state) else {
        throw_illegal_arg(&mut env, "failed to read state");
        return core::ptr::null_mut();
    };
    let Some(ent32) = read_exact_bytes::<32>(&mut env, &entropy32, "entropy32") else {
        return core::ptr::null_mut();
    };
    match treekem::remove_member(&state_bytes, leaf_index as u32, &ent32) {
        Ok(res) => new_byte_array_triple(&mut env, &res.state_bytes, &res.commit_bytes, &res.epoch_key),
        Err(e) => {
            throw_illegal_arg(&mut env, &e.to_string());
            core::ptr::null_mut()
        }
    }
}

#[no_mangle]
pub extern "system" fn Java_com_gossip_core_GossipCoreNative_treekemProcessCommit<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    state: JByteArray<'local>,
    leaf_index: jint,
    my_leaf_priv32: JByteArray<'local>,
    commit: JByteArray<'local>,
) -> jobjectArray {
    if leaf_index < 0 {
        throw_illegal_arg(&mut env, "leaf_index must be non-negative");
        return core::ptr::null_mut();
    }
    let Ok(state_bytes) = env.convert_byte_array(&state) else {
        throw_illegal_arg(&mut env, "failed to read state");
        return core::ptr::null_mut();
    };
    let Some(priv32) = read_exact_bytes::<32>(&mut env, &my_leaf_priv32, "my_leaf_priv32") else {
        return core::ptr::null_mut();
    };
    let Ok(commit_bytes) = env.convert_byte_array(&commit) else {
        throw_illegal_arg(&mut env, "failed to read commit");
        return core::ptr::null_mut();
    };
    match treekem::process_commit(&state_bytes, leaf_index as u32, &priv32, &commit_bytes) {
        Ok(res) => new_byte_array_pair(&mut env, &res.state_bytes, &res.epoch_key),
        Err(e) => {
            throw_illegal_arg(&mut env, &e.to_string());
            core::ptr::null_mut()
        }
    }
}
