//! O(log N) Left-Balanced Binary Ratchet Tree (TreeKEM) using RFC 7748 X25519,
//! HKDF-SHA256 path secret chaining, BLAKE3 tree transcript hashing, and AES-256-GCM
//! copath encryption.

use alloc::collections::BTreeMap;
use alloc::vec;
use alloc::vec::Vec;
use aes_gcm::{
    aead::{Aead, KeyInit, Payload},
    Aes256Gcm, Key, Nonce,
};
use hkdf::Hkdf;
use sha2::Sha256;
use zeroize::{Zeroize, Zeroizing};

use crate::error::CoreError;
use crate::x25519_rfc;

const STATE_MAGIC: &[u8; 4] = b"GTK3";
const COMMIT_MAGIC: &[u8; 4] = b"GTC3";
const FORMAT_VERSION: u8 = 1;
const MAX_LEAVES: usize = 65_536;

/// Output of creating a TreeKEM commit (`add_member` or `remove_member`).
#[derive(Debug, Clone)]
pub struct TreeKemCommitOutput {
    pub state_bytes: Vec<u8>,
    pub commit_bytes: Vec<u8>,
    pub epoch_key: [u8; 32],
}

/// Output of applying an incoming TreeKEM commit (`process_commit`).
#[derive(Debug, Clone)]
pub struct TreeKemProcessOutput {
    pub state_bytes: Vec<u8>,
    pub epoch_key: [u8; 32],
}

#[derive(Clone)]
struct TreeKemState {
    epoch: u64,
    num_leaves: u32,
    self_leaf: Option<u32>,
    nodes: Vec<Option<[u8; 32]>>,
    self_node_secrets: BTreeMap<u32, [u8; 32]>,
}

impl Drop for TreeKemState {
    fn drop(&mut self) {
        for secret in self.self_node_secrets.values_mut() {
            secret.zeroize();
        }
    }
}

#[derive(Clone)]
struct PathNodeUpdate {
    node_idx: u32,
    new_pub: [u8; 32],
}

#[derive(Clone)]
struct CopathCiphertext {
    target_node_idx: u32,
    path_step: u32,
    eph_pub: [u8; 32],
    ct_48: [u8; 48],
}

struct TreeKemCommit {
    from_epoch: u64,
    to_epoch: u64,
    is_add: bool,
    target_leaf: u32,
    new_member_pub: Option<[u8; 32]>,
    path_nodes: Vec<PathNodeUpdate>,
    ciphertexts: Vec<CopathCiphertext>,
}

// --- RFC 9420 Left-Balanced Binary Tree Math ---

#[inline]
fn node_width(num_leaves: u32) -> usize {
    if num_leaves == 0 {
        0
    } else {
        2 * (num_leaves as usize) - 1
    }
}

#[inline]
fn level(x: usize) -> u32 {
    x.trailing_ones()
}

#[inline]
fn is_leaf(x: usize) -> bool {
    (x & 1) == 0
}

#[inline]
fn leaf_to_node(leaf_idx: u32) -> usize {
    2 * (leaf_idx as usize)
}

#[inline]
fn root_node(num_leaves: u32) -> usize {
    let w = node_width(num_leaves);
    debug_assert!(w > 0);
    let bit = usize::BITS - 1 - w.leading_zeros();
    (1usize << bit) - 1
}

#[inline]
fn left_child(x: usize) -> Option<usize> {
    let k = level(x);
    if k == 0 {
        None
    } else {
        Some(x ^ (1usize << (k - 1)))
    }
}

fn right_child(x: usize, num_leaves: u32) -> Option<usize> {
    let k = level(x);
    if k == 0 {
        return None;
    }
    let w = node_width(num_leaves);
    let mut r = x ^ (3usize << (k - 1));
    while r >= w {
        r = left_child(r)?;
    }
    Some(r)
}

#[inline]
fn parent_step(x: usize) -> usize {
    let k = level(x);
    let b = (x >> (k + 1)) & 1;
    (x | (1usize << k)) ^ (b << (k + 1))
}

fn parent_node(x: usize, num_leaves: u32) -> Option<usize> {
    if x == root_node(num_leaves) {
        return None;
    }
    let w = node_width(num_leaves);
    let mut p = parent_step(x);
    while p >= w {
        p = parent_step(p);
    }
    Some(p)
}

fn direct_path(leaf_idx: u32, num_leaves: u32) -> Vec<usize> {
    let mut out = Vec::new();
    let mut cur = leaf_to_node(leaf_idx);
    while let Some(p) = parent_node(cur, num_leaves) {
        out.push(p);
        cur = p;
    }
    out
}

fn sibling_under(child: usize, parent: usize, num_leaves: u32) -> Option<usize> {
    let l = left_child(parent)?;
    let r = right_child(parent, num_leaves)?;
    if child == l {
        Some(r)
    } else if child == r {
        Some(l)
    } else {
        None
    }
}

fn resolution(node: usize, nodes: &[Option<[u8; 32]>], num_leaves: u32) -> Vec<(usize, [u8; 32])> {
    let mut stack = vec![node];
    let mut out = Vec::new();
    while let Some(cur) = stack.pop() {
        if let Some(pk) = nodes[cur] {
            out.push((cur, pk));
        } else if !is_leaf(cur) {
            if let Some(r) = right_child(cur, num_leaves) {
                stack.push(r);
            }
            if let Some(l) = left_child(cur) {
                stack.push(l);
            }
        }
    }
    out
}

fn subtree_has_populated_leaf(node: usize, nodes: &[Option<[u8; 32]>], num_leaves: u32) -> bool {
    let mut stack = vec![node];
    while let Some(cur) = stack.pop() {
        if is_leaf(cur) {
            if nodes[cur].is_some() {
                return true;
            }
        } else {
            if let Some(l) = left_child(cur) {
                stack.push(l);
            }
            if let Some(r) = right_child(cur, num_leaves) {
                stack.push(r);
            }
        }
    }
    false
}

fn count_populated_leaves(nodes: &[Option<[u8; 32]>], num_leaves: u32) -> usize {
    (0..num_leaves)
        .filter(|&i| nodes[leaf_to_node(i)].is_some())
        .count()
}

// --- HKDF & AEAD Key Schedule ---

fn hkdf_32(salt: &[u8], ikm: &[u8], info: &[u8]) -> [u8; 32] {
    let hk = Hkdf::<Sha256>::new(Some(salt), ikm);
    let mut okm = [0u8; 32];
    hk.expand(info, &mut okm).expect("32-byte HKDF expand valid");
    okm
}

fn derive_path_init(prev_epoch: u64, target_leaf: u32, entropy32: &[u8; 32]) -> Zeroizing<[u8; 32]> {
    let mut info = [0u8; 29 + 8 + 4];
    info[..29].copy_from_slice(b"gossip-treekem-v3/path-init-1");
    info[29..37].copy_from_slice(&prev_epoch.to_le_bytes());
    info[37..41].copy_from_slice(&target_leaf.to_le_bytes());
    Zeroizing::new(hkdf_32(&[], entropy32, &info))
}

fn derive_path_next(path_secret: &[u8; 32]) -> Zeroizing<[u8; 32]> {
    Zeroizing::new(hkdf_32(&[], path_secret, b"gossip-treekem-v3/path-next-1"))
}

fn derive_node_keypair(path_secret: &[u8; 32]) -> ([u8; 32], [u8; 32]) {
    let seed = Zeroizing::new(hkdf_32(&[], path_secret, b"gossip-treekem-v3/node-key-1"));
    x25519_rfc::keygen(&seed)
}

fn derive_eph_keypair(
    entropy32: &[u8; 32],
    to_epoch: u64,
    sender_node: u32,
    target_node: u32,
    step: u32,
) -> ([u8; 32], [u8; 32]) {
    let mut info = Vec::with_capacity(48);
    info.extend_from_slice(b"gossip-treekem-v3/eph-1");
    info.extend_from_slice(&to_epoch.to_le_bytes());
    info.extend_from_slice(&sender_node.to_le_bytes());
    info.extend_from_slice(&target_node.to_le_bytes());
    info.extend_from_slice(&step.to_le_bytes());
    let seed = Zeroizing::new(hkdf_32(&[], entropy32, &info));
    x25519_rfc::keygen(&seed)
}

fn derive_wrap_key_and_nonce(
    dh: &[u8; 32],
    eph_pub: &[u8; 32],
    target_pub: &[u8; 32],
    to_epoch: u64,
    target_node: u32,
    sender_node: u32,
) -> (Zeroizing<[u8; 32]>, [u8; 12], [u8; 48]) {
    let mut salt = [0u8; 64];
    salt[..32].copy_from_slice(eph_pub);
    salt[32..64].copy_from_slice(target_pub);

    let mut key_info = Vec::with_capacity(40);
    key_info.extend_from_slice(b"gossip-treekem-v3/wrap-key-1");
    key_info.extend_from_slice(&to_epoch.to_le_bytes());
    key_info.extend_from_slice(&target_node.to_le_bytes());

    let mut nonce_info = Vec::with_capacity(40);
    nonce_info.extend_from_slice(b"gossip-treekem-v3/wrap-iv-1");
    nonce_info.extend_from_slice(&to_epoch.to_le_bytes());
    nonce_info.extend_from_slice(&target_node.to_le_bytes());

    let key = Zeroizing::new(hkdf_32(&salt, dh, &key_info));
    let nonce_full = hkdf_32(&salt, dh, &nonce_info);
    let mut nonce = [0u8; 12];
    nonce.copy_from_slice(&nonce_full[..12]);

    let mut aad = [0u8; 48];
    aad[..8].copy_from_slice(&to_epoch.to_le_bytes());
    aad[8..12].copy_from_slice(&target_node.to_le_bytes());
    aad[12..16].copy_from_slice(&sender_node.to_le_bytes());
    aad[16..48].copy_from_slice(target_pub);

    (key, nonce, aad)
}

fn encrypt_path_secret(
    entropy32: &[u8; 32],
    to_epoch: u64,
    sender_node: u32,
    step: u32,
    target_node: u32,
    target_pub: &[u8; 32],
    path_secret: &[u8; 32],
) -> Result<CopathCiphertext, CoreError> {
    let (mut eph_priv, eph_pub) = derive_eph_keypair(entropy32, to_epoch, sender_node, target_node, step);
    let dh_res = x25519_rfc::diffie_hellman(&eph_priv, target_pub);
    eph_priv.zeroize();
    let dh = Zeroizing::new(dh_res?);

    let (wrap_key, nonce_bytes, aad) =
        derive_wrap_key_and_nonce(&dh, &eph_pub, target_pub, to_epoch, target_node, sender_node);

    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&*wrap_key));
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ct_vec = cipher
        .encrypt(
            nonce,
            Payload {
                msg: path_secret,
                aad: &aad,
            },
        )
        .map_err(|_| CoreError::EncryptionFailed)?;

    if ct_vec.len() != 48 {
        return Err(CoreError::EncryptionFailed);
    }
    let mut ct_48 = [0u8; 48];
    ct_48.copy_from_slice(&ct_vec);

    Ok(CopathCiphertext {
        target_node_idx: target_node,
        path_step: step,
        eph_pub,
        ct_48,
    })
}

fn decrypt_path_secret(
    target_priv: &[u8; 32],
    target_pub: &[u8; 32],
    to_epoch: u64,
    sender_node: u32,
    ct: &CopathCiphertext,
) -> Result<Zeroizing<[u8; 32]>, CoreError> {
    let dh = Zeroizing::new(x25519_rfc::diffie_hellman(target_priv, &ct.eph_pub)?);
    let (wrap_key, nonce_bytes, aad) = derive_wrap_key_and_nonce(
        &dh,
        &ct.eph_pub,
        target_pub,
        to_epoch,
        ct.target_node_idx,
        sender_node,
    );

    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&*wrap_key));
    let nonce = Nonce::from_slice(&nonce_bytes);
    let pt = cipher
        .decrypt(
            nonce,
            Payload {
                msg: &ct.ct_48,
                aad: &aad,
            },
        )
        .map_err(|_| CoreError::DecryptionFailed)?;

    if pt.len() != 32 {
        return Err(CoreError::DecryptionFailed);
    }
    let mut out = Zeroizing::new([0u8; 32]);
    out.copy_from_slice(&pt);
    Ok(out)
}

fn compute_tree_transcript_hash(state: &TreeKemState) -> [u8; 32] {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"GOSSIP-TREEKEM-V3-TRANSCRIPT\0");
    hasher.update(&state.epoch.to_le_bytes());
    hasher.update(&state.num_leaves.to_le_bytes());
    for node in &state.nodes {
        match node {
            Some(pk) => {
                hasher.update(&[1u8]);
                hasher.update(pk);
            }
            None => {
                hasher.update(&[0u8]);
            }
        }
    }
    *hasher.finalize().as_bytes()
}

fn derive_epoch_key(root_secret: &[u8; 32], state: &TreeKemState) -> [u8; 32] {
    let transcript = compute_tree_transcript_hash(state);
    hkdf_32(&transcript, root_secret, b"gossip-treekem-v3/epoch-key-1")
}

// --- Binary Serialization ---

fn encode_state(state: &TreeKemState) -> Vec<u8> {
    let mut out = Vec::with_capacity(32 + state.nodes.len() * 33 + state.self_node_secrets.len() * 36);
    out.extend_from_slice(STATE_MAGIC);
    out.push(FORMAT_VERSION);
    out.extend_from_slice(&state.epoch.to_le_bytes());
    out.extend_from_slice(&state.num_leaves.to_le_bytes());
    out.extend_from_slice(&state.self_leaf.unwrap_or(u32::MAX).to_le_bytes());
    out.extend_from_slice(&(state.nodes.len() as u32).to_le_bytes());
    for node in &state.nodes {
        match node {
            Some(pk) => {
                out.push(1);
                out.extend_from_slice(pk);
            }
            None => out.push(0),
        }
    }
    out.extend_from_slice(&(state.self_node_secrets.len() as u32).to_le_bytes());
    for (&node_idx, secret) in &state.self_node_secrets {
        out.extend_from_slice(&node_idx.to_le_bytes());
        out.extend_from_slice(secret);
    }
    out
}

struct Cursor<'a> {
    buf: &'a [u8],
    pos: usize,
}

impl<'a> Cursor<'a> {
    fn new(buf: &'a [u8]) -> Self {
        Self { buf, pos: 0 }
    }

    fn read_bytes(&mut self, len: usize, err: CoreError) -> Result<&'a [u8], CoreError> {
        let end = self.pos.checked_add(len).ok_or(err)?;
        if end > self.buf.len() {
            return Err(err);
        }
        let slice = &self.buf[self.pos..end];
        self.pos = end;
        Ok(slice)
    }

    fn read_u8(&mut self, err: CoreError) -> Result<u8, CoreError> {
        Ok(self.read_bytes(1, err)?[0])
    }

    fn read_u32(&mut self, err: CoreError) -> Result<u32, CoreError> {
        let b = self.read_bytes(4, err)?;
        Ok(u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    }

    fn read_u64(&mut self, err: CoreError) -> Result<u64, CoreError> {
        let b = self.read_bytes(8, err)?;
        Ok(u64::from_le_bytes([
            b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7],
        ]))
    }

    fn read_arr32(&mut self, err: CoreError) -> Result<[u8; 32], CoreError> {
        let b = self.read_bytes(32, err)?;
        let mut arr = [0u8; 32];
        arr.copy_from_slice(b);
        Ok(arr)
    }

    fn read_arr48(&mut self, err: CoreError) -> Result<[u8; 48], CoreError> {
        let b = self.read_bytes(48, err)?;
        let mut arr = [0u8; 48];
        arr.copy_from_slice(b);
        Ok(arr)
    }

    fn ensure_eof(&self, err: CoreError) -> Result<(), CoreError> {
        if self.pos == self.buf.len() {
            Ok(())
        } else {
            Err(err)
        }
    }
}

fn decode_state(bytes: &[u8]) -> Result<TreeKemState, CoreError> {
    let mut cur = Cursor::new(bytes);
    if cur.read_bytes(4, CoreError::InvalidState)? != STATE_MAGIC {
        return Err(CoreError::InvalidState);
    }
    if cur.read_u8(CoreError::InvalidState)? != FORMAT_VERSION {
        return Err(CoreError::InvalidState);
    }
    let epoch = cur.read_u64(CoreError::InvalidState)?;
    let num_leaves = cur.read_u32(CoreError::InvalidState)?;
    if num_leaves == 0 || (num_leaves as usize) > MAX_LEAVES {
        return Err(CoreError::InvalidState);
    }
    let self_leaf_raw = cur.read_u32(CoreError::InvalidState)?;
    let self_leaf = if self_leaf_raw == u32::MAX {
        None
    } else if self_leaf_raw < num_leaves {
        Some(self_leaf_raw)
    } else {
        return Err(CoreError::InvalidState);
    };

    let node_count = cur.read_u32(CoreError::InvalidState)? as usize;
    if node_count != node_width(num_leaves) {
        return Err(CoreError::InvalidState);
    }
    let mut nodes = Vec::with_capacity(node_count);
    for _ in 0..node_count {
        match cur.read_u8(CoreError::InvalidState)? {
            0 => nodes.push(None),
            1 => nodes.push(Some(cur.read_arr32(CoreError::InvalidState)?)),
            _ => return Err(CoreError::InvalidState),
        }
    }

    let secret_count = cur.read_u32(CoreError::InvalidState)? as usize;
    if secret_count > node_count {
        return Err(CoreError::InvalidState);
    }
    let mut self_node_secrets = BTreeMap::new();
    for _ in 0..secret_count {
        let node_idx = cur.read_u32(CoreError::InvalidState)?;
        if (node_idx as usize) >= node_count {
            return Err(CoreError::InvalidState);
        }
        let secret = cur.read_arr32(CoreError::InvalidState)?;
        self_node_secrets.insert(node_idx, secret);
    }
    cur.ensure_eof(CoreError::InvalidState)?;

    Ok(TreeKemState {
        epoch,
        num_leaves,
        self_leaf,
        nodes,
        self_node_secrets,
    })
}

fn encode_commit(commit: &TreeKemCommit) -> Vec<u8> {
    let mut out =
        Vec::with_capacity(64 + commit.path_nodes.len() * 36 + commit.ciphertexts.len() * 88);
    out.extend_from_slice(COMMIT_MAGIC);
    out.push(FORMAT_VERSION);
    out.extend_from_slice(&commit.from_epoch.to_le_bytes());
    out.extend_from_slice(&commit.to_epoch.to_le_bytes());
    out.push(if commit.is_add { 1 } else { 2 });
    out.extend_from_slice(&commit.target_leaf.to_le_bytes());
    match commit.new_member_pub {
        Some(pk) => {
            out.push(1);
            out.extend_from_slice(&pk);
        }
        None => out.push(0),
    }
    out.extend_from_slice(&(commit.path_nodes.len() as u32).to_le_bytes());
    for pn in &commit.path_nodes {
        out.extend_from_slice(&pn.node_idx.to_le_bytes());
        out.extend_from_slice(&pn.new_pub);
    }
    out.extend_from_slice(&(commit.ciphertexts.len() as u32).to_le_bytes());
    for ct in &commit.ciphertexts {
        out.extend_from_slice(&ct.target_node_idx.to_le_bytes());
        out.extend_from_slice(&ct.path_step.to_le_bytes());
        out.extend_from_slice(&ct.eph_pub);
        out.extend_from_slice(&ct.ct_48);
    }
    out
}

fn decode_commit(bytes: &[u8]) -> Result<TreeKemCommit, CoreError> {
    let mut cur = Cursor::new(bytes);
    if cur.read_bytes(4, CoreError::InvalidCommit)? != COMMIT_MAGIC {
        return Err(CoreError::InvalidCommit);
    }
    if cur.read_u8(CoreError::InvalidCommit)? != FORMAT_VERSION {
        return Err(CoreError::InvalidCommit);
    }
    let from_epoch = cur.read_u64(CoreError::InvalidCommit)?;
    let to_epoch = cur.read_u64(CoreError::InvalidCommit)?;
    if to_epoch != from_epoch.saturating_add(1) {
        return Err(CoreError::InvalidCommit);
    }
    let is_add = match cur.read_u8(CoreError::InvalidCommit)? {
        1 => true,
        2 => false,
        _ => return Err(CoreError::InvalidCommit),
    };
    let target_leaf = cur.read_u32(CoreError::InvalidCommit)?;
    if (target_leaf as usize) >= MAX_LEAVES {
        return Err(CoreError::InvalidCommit);
    }
    let has_pub = cur.read_u8(CoreError::InvalidCommit)?;
    let new_member_pub = match (is_add, has_pub) {
        (true, 1) => Some(cur.read_arr32(CoreError::InvalidCommit)?),
        (false, 0) => None,
        _ => return Err(CoreError::InvalidCommit),
    };

    let path_len = cur.read_u32(CoreError::InvalidCommit)? as usize;
    if path_len > 64 {
        return Err(CoreError::InvalidCommit);
    }
    let mut path_nodes = Vec::with_capacity(path_len);
    for _ in 0..path_len {
        let node_idx = cur.read_u32(CoreError::InvalidCommit)?;
        let new_pub = cur.read_arr32(CoreError::InvalidCommit)?;
        path_nodes.push(PathNodeUpdate { node_idx, new_pub });
    }

    let ct_len = cur.read_u32(CoreError::InvalidCommit)? as usize;
    if ct_len > MAX_LEAVES {
        return Err(CoreError::InvalidCommit);
    }
    let mut ciphertexts = Vec::with_capacity(ct_len);
    for _ in 0..ct_len {
        let target_node_idx = cur.read_u32(CoreError::InvalidCommit)?;
        let path_step = cur.read_u32(CoreError::InvalidCommit)?;
        if (path_step as usize) >= path_nodes.len() {
            return Err(CoreError::InvalidCommit);
        }
        let eph_pub = cur.read_arr32(CoreError::InvalidCommit)?;
        let ct_48 = cur.read_arr48(CoreError::InvalidCommit)?;
        ciphertexts.push(CopathCiphertext {
            target_node_idx,
            path_step,
            eph_pub,
            ct_48,
        });
    }
    cur.ensure_eof(CoreError::InvalidCommit)?;

    Ok(TreeKemCommit {
        from_epoch,
        to_epoch,
        is_add,
        target_leaf,
        new_member_pub,
        path_nodes,
        ciphertexts,
    })
}

fn filter_direct_path_secrets(
    secrets: &mut BTreeMap<u32, [u8; 32]>,
    self_leaf: Option<u32>,
    num_leaves: u32,
    nodes: &[Option<[u8; 32]>],
) {
    let Some(me) = self_leaf else {
        for v in secrets.values_mut() {
            v.zeroize();
        }
        secrets.clear();
        return;
    };
    let my_leaf_node = leaf_to_node(me) as u32;
    let allowed_ancestors = direct_path(me, num_leaves);
    secrets.retain(|&node_idx, secret| {
        let keep = (node_idx == my_leaf_node || allowed_ancestors.contains(&(node_idx as usize)))
            && nodes.get(node_idx as usize).and_then(|o| *o).is_some();
        if !keep {
            secret.zeroize();
        }
        keep
    });
}

// --- Public TreeKEM Operations ---

/// Create an initial epoch-0 TreeKEM group with the creator at leaf 0.
pub fn create(creator_leaf_secret32: &[u8; 32]) -> Vec<u8> {
    let (mut priv_key, pub_key) = x25519_rfc::keygen(creator_leaf_secret32);
    let mut self_node_secrets = BTreeMap::new();
    self_node_secrets.insert(0u32, priv_key);
    priv_key.zeroize();

    let state = TreeKemState {
        epoch: 0,
        num_leaves: 1,
        self_leaf: Some(0),
        nodes: vec![Some(pub_key)],
        self_node_secrets,
    };
    encode_state(&state)
}

/// Add a member (`new_member_pub32`) to the first blank leaf or append at `num_leaves`.
/// Rotates direct-path secrets from the new leaf to the root using O(log N) copath ciphertexts.
pub fn add_member(
    state_bytes: &[u8],
    new_member_pub32: &[u8; 32],
    entropy32: &[u8; 32],
) -> Result<TreeKemCommitOutput, CoreError> {
    if new_member_pub32 == &[0u8; 32] {
        return Err(CoreError::NonContributoryDh);
    }

    let mut state = decode_state(state_bytes)?;
    if count_populated_leaves(&state.nodes, state.num_leaves) == 0 {
        return Err(CoreError::InvalidState);
    }

    let mut target_leaf_opt = None;
    for i in 0..state.num_leaves {
        if state.nodes[leaf_to_node(i)].is_none() {
            target_leaf_opt = Some(i);
            break;
        }
    }

    let target_leaf = match target_leaf_opt {
        Some(idx) => idx,
        None => {
            if (state.num_leaves as usize) >= MAX_LEAVES {
                return Err(CoreError::InvalidState);
            }
            let idx = state.num_leaves;
            state.num_leaves += 1;
            state.nodes.resize(node_width(state.num_leaves), None);
            idx
        }
    };

    let target_leaf_node = leaf_to_node(target_leaf);
    state.nodes[target_leaf_node] = Some(*new_member_pub32);

    let path = direct_path(target_leaf, state.num_leaves);
    debug_assert!(!path.is_empty());

    let to_epoch = state.epoch + 1;
    let mut path_secret = derive_path_init(state.epoch, target_leaf, entropy32);
    let mut path_nodes = Vec::with_capacity(path.len());
    let mut ciphertexts = Vec::with_capacity(path.len() + 1);
    let mut updated_node_privs: Vec<(u32, [u8; 32])> = Vec::with_capacity(path.len());

    // Capture pre-update resolutions while walking bottom-up from `target_leaf` to root.
    let mut prev_child = target_leaf_node;
    for (step, &pnode) in path.iter().enumerate() {
        if step > 0 {
            path_secret = derive_path_next(&path_secret);
        }
        let (mut node_priv, node_pub) = derive_node_keypair(&path_secret);
        let pnode_u32 = pnode as u32;

        if step == 0 {
            // Always encrypt bottom path secret to the newly added member's leaf public key.
            ciphertexts.push(encrypt_path_secret(
                entropy32,
                to_epoch,
                pnode_u32,
                0,
                target_leaf_node as u32,
                new_member_pub32,
                &path_secret,
            )?);
        }

        if let Some(sib) = sibling_under(prev_child, pnode, state.num_leaves) {
            for (res_node, res_pub) in resolution(sib, &state.nodes, state.num_leaves) {
                ciphertexts.push(encrypt_path_secret(
                    entropy32,
                    to_epoch,
                    pnode_u32,
                    step as u32,
                    res_node as u32,
                    &res_pub,
                    &path_secret,
                )?);
            }
        }

        path_nodes.push(PathNodeUpdate {
            node_idx: pnode_u32,
            new_pub: node_pub,
        });
        updated_node_privs.push((pnode_u32, node_priv));
        node_priv.zeroize();
        prev_child = pnode;
    }

    // Apply updated internal node public keys to state.
    for pn in &path_nodes {
        state.nodes[pn.node_idx as usize] = Some(pn.new_pub);
    }

    // Update committer's own direct-path node secrets if `self_leaf` is present.
    if let Some(me) = state.self_leaf {
        let my_ancestors = direct_path(me, state.num_leaves);
        for (node_idx, priv_k) in &updated_node_privs {
            if my_ancestors.contains(&(*node_idx as usize)) {
                state.self_node_secrets.insert(*node_idx, *priv_k);
            }
        }
    }
    for (_, mut priv_k) in updated_node_privs {
        priv_k.zeroize();
    }

    state.epoch = to_epoch;
    filter_direct_path_secrets(
        &mut state.self_node_secrets,
        state.self_leaf,
        state.num_leaves,
        &state.nodes,
    );

    let epoch_key = derive_epoch_key(&path_secret, &state);
    let commit = TreeKemCommit {
        from_epoch: to_epoch - 1,
        to_epoch,
        is_add: true,
        target_leaf,
        new_member_pub: Some(*new_member_pub32),
        path_nodes,
        ciphertexts,
    };

    Ok(TreeKemCommitOutput {
        state_bytes: encode_state(&state),
        commit_bytes: encode_commit(&commit),
        epoch_key,
    })
}

/// Remove `leaf_index` by blanking its leaf and direct path, then rotating surviving
/// copath ancestors with fresh `entropy32` in O(log N) ciphertexts (Post-Compromise Security).
pub fn remove_member(
    state_bytes: &[u8],
    leaf_index: u32,
    entropy32: &[u8; 32],
) -> Result<TreeKemCommitOutput, CoreError> {
    let mut state = decode_state(state_bytes)?;
    if leaf_index >= state.num_leaves {
        return Err(CoreError::InvalidArgument);
    }
    let evicted_node = leaf_to_node(leaf_index);
    if state.nodes[evicted_node].is_none() {
        return Err(CoreError::MemberEvicted);
    }

    // Blank evicted leaf and every node on its direct path (which the evicted member knew).
    state.nodes[evicted_node] = None;
    let full_path = direct_path(leaf_index, state.num_leaves);
    for &pnode in &full_path {
        state.nodes[pnode] = None;
    }

    if count_populated_leaves(&state.nodes, state.num_leaves) == 0 {
        return Err(CoreError::InvalidState);
    }

    let start_idx = full_path
        .iter()
        .position(|&pnode| subtree_has_populated_leaf(pnode, &state.nodes, state.num_leaves))
        .ok_or(CoreError::InvalidState)?;

    let active_path = &full_path[start_idx..];
    let to_epoch = state.epoch + 1;
    let mut path_secret = derive_path_init(state.epoch, leaf_index, entropy32);
    let mut path_nodes = Vec::with_capacity(active_path.len());
    let mut ciphertexts = Vec::with_capacity(active_path.len() * 2);
    let mut updated_node_privs: Vec<(u32, [u8; 32])> = Vec::with_capacity(active_path.len());

    for (step, &pnode) in active_path.iter().enumerate() {
        if step > 0 {
            path_secret = derive_path_next(&path_secret);
        }
        let (mut node_priv, node_pub) = derive_node_keypair(&path_secret);
        let pnode_u32 = pnode as u32;

        if step == 0 {
            // Lowest non-empty ancestor: encrypt to surviving resolution(s) under both children
            // (the evicted side's resolution is guaranteed empty).
            if let Some(l) = left_child(pnode) {
                for (res_node, res_pub) in resolution(l, &state.nodes, state.num_leaves) {
                    ciphertexts.push(encrypt_path_secret(
                        entropy32,
                        to_epoch,
                        pnode_u32,
                        0,
                        res_node as u32,
                        &res_pub,
                        &path_secret,
                    )?);
                }
            }
            if let Some(r) = right_child(pnode, state.num_leaves) {
                for (res_node, res_pub) in resolution(r, &state.nodes, state.num_leaves) {
                    ciphertexts.push(encrypt_path_secret(
                        entropy32,
                        to_epoch,
                        pnode_u32,
                        0,
                        res_node as u32,
                        &res_pub,
                        &path_secret,
                    )?);
                }
            }
        } else {
            let prev_active = active_path[step - 1];
            if let Some(sib) = sibling_under(prev_active, pnode, state.num_leaves) {
                for (res_node, res_pub) in resolution(sib, &state.nodes, state.num_leaves) {
                    ciphertexts.push(encrypt_path_secret(
                        entropy32,
                        to_epoch,
                        pnode_u32,
                        step as u32,
                        res_node as u32,
                        &res_pub,
                        &path_secret,
                    )?);
                }
            }
        }

        path_nodes.push(PathNodeUpdate {
            node_idx: pnode_u32,
            new_pub: node_pub,
        });
        updated_node_privs.push((pnode_u32, node_priv));
        node_priv.zeroize();
    }

    for pn in &path_nodes {
        state.nodes[pn.node_idx as usize] = Some(pn.new_pub);
    }

    if state.self_leaf == Some(leaf_index) {
        state.self_leaf = None;
    } else if let Some(me) = state.self_leaf {
        let my_ancestors = direct_path(me, state.num_leaves);
        for (node_idx, priv_k) in &updated_node_privs {
            if my_ancestors.contains(&(*node_idx as usize)) {
                state.self_node_secrets.insert(*node_idx, *priv_k);
            }
        }
    }
    for (_, mut priv_k) in updated_node_privs {
        priv_k.zeroize();
    }

    state.epoch = to_epoch;
    filter_direct_path_secrets(
        &mut state.self_node_secrets,
        state.self_leaf,
        state.num_leaves,
        &state.nodes,
    );

    let epoch_key = derive_epoch_key(&path_secret, &state);
    let commit = TreeKemCommit {
        from_epoch: to_epoch - 1,
        to_epoch,
        is_add: false,
        target_leaf: leaf_index,
        new_member_pub: None,
        path_nodes,
        ciphertexts,
    };

    Ok(TreeKemCommitOutput {
        state_bytes: encode_state(&state),
        commit_bytes: encode_commit(&commit),
        epoch_key,
    })
}

/// Apply an incoming commit to a member's local state using `(my_leaf_index, my_leaf_priv32)`,
/// returning the updated state and shared `epoch_key`. Fails closed if evicted or unauthorized.
pub fn process_commit(
    state_bytes: &[u8],
    my_leaf_index: u32,
    my_leaf_priv32: &[u8; 32],
    commit_bytes: &[u8],
) -> Result<TreeKemProcessOutput, CoreError> {
    let mut state = decode_state(state_bytes)?;
    let commit = decode_commit(commit_bytes)?;

    if commit.from_epoch != state.epoch {
        return Err(CoreError::InvalidCommit);
    }

    if commit.is_add {
        let new_pub = commit.new_member_pub.ok_or(CoreError::InvalidCommit)?;
        if commit.target_leaf >= state.num_leaves {
            if commit.target_leaf != state.num_leaves || (state.num_leaves as usize) >= MAX_LEAVES {
                return Err(CoreError::InvalidCommit);
            }
            state.num_leaves += 1;
            state.nodes.resize(node_width(state.num_leaves), None);
        } else if state.nodes[leaf_to_node(commit.target_leaf)].is_some() {
            return Err(CoreError::InvalidCommit);
        }
        state.nodes[leaf_to_node(commit.target_leaf)] = Some(new_pub);
    } else {
        if commit.target_leaf >= state.num_leaves {
            return Err(CoreError::InvalidCommit);
        }
        let evicted_node = leaf_to_node(commit.target_leaf);
        if state.nodes[evicted_node].is_none() {
            return Err(CoreError::InvalidCommit);
        }
        state.nodes[evicted_node] = None;
        for pnode in direct_path(commit.target_leaf, state.num_leaves) {
            state.nodes[pnode] = None;
        }
    }

    if my_leaf_index >= state.num_leaves {
        return Err(CoreError::MemberEvicted);
    }
    let my_leaf_node = leaf_to_node(my_leaf_index);
    let my_expected_pub = state.nodes[my_leaf_node].ok_or(CoreError::MemberEvicted)?;
    let (mut my_clamped_priv, my_derived_pub) = x25519_rfc::keygen(my_leaf_priv32);
    if my_derived_pub != my_expected_pub {
        my_clamped_priv.zeroize();
        return Err(CoreError::NoDecryptablePath);
    }

    // Prepare local secret map strictly for `my_leaf_index`.
    let mut my_secrets = if state.self_leaf == Some(my_leaf_index) {
        core::mem::take(&mut state.self_node_secrets)
    } else {
        BTreeMap::new()
    };
    my_secrets.insert(my_leaf_node as u32, my_clamped_priv);
    my_clamped_priv.zeroize();
    filter_direct_path_secrets(&mut my_secrets, Some(my_leaf_index), state.num_leaves, &state.nodes);

    // Attempt copath decryption against pre-update tree node public keys.
    let mut decrypted: Option<(usize, Zeroizing<[u8; 32]>)> = None;
    for ct in &commit.ciphertexts {
        let Some(target_priv) = my_secrets.get(&ct.target_node_idx) else {
            continue;
        };
        let Some(Some(target_pub)) = state.nodes.get(ct.target_node_idx as usize) else {
            continue;
        };
        let step = ct.path_step as usize;
        let sender_node = commit
            .path_nodes
            .get(step)
            .ok_or(CoreError::InvalidCommit)?
            .node_idx;
        if let Ok(secret) = decrypt_path_secret(
            target_priv,
            target_pub,
            commit.to_epoch,
            sender_node,
            ct,
        ) {
            decrypted = Some((step, secret));
            break;
        }
    }

    let (start_step, mut path_secret) = decrypted.ok_or(CoreError::NoDecryptablePath)?;
    if commit.path_nodes.is_empty() || start_step >= commit.path_nodes.len() {
        return Err(CoreError::InvalidCommit);
    }
    if commit.path_nodes.last().map(|p| p.node_idx as usize) != Some(root_node(state.num_leaves)) {
        return Err(CoreError::InvalidCommit);
    }

    // Apply lower path public keys (below our merge node).
    for pn in &commit.path_nodes[..start_step] {
        let idx = pn.node_idx as usize;
        if idx >= state.nodes.len() {
            return Err(CoreError::InvalidCommit);
        }
        state.nodes[idx] = Some(pn.new_pub);
    }

    // Derive and verify node keypairs from `start_step` up to the root.
    for (offset, pn) in commit.path_nodes[start_step..].iter().enumerate() {
        if offset > 0 {
            path_secret = derive_path_next(&path_secret);
        }
        let idx = pn.node_idx as usize;
        if idx >= state.nodes.len() {
            return Err(CoreError::InvalidCommit);
        }
        let (mut node_priv, node_pub) = derive_node_keypair(&path_secret);
        if node_pub != pn.new_pub {
            node_priv.zeroize();
            return Err(CoreError::InvalidCommit);
        }
        state.nodes[idx] = Some(node_pub);
        my_secrets.insert(pn.node_idx, node_priv);
        node_priv.zeroize();
    }

    state.epoch = commit.to_epoch;
    state.self_leaf = Some(my_leaf_index);
    state.self_node_secrets = my_secrets;
    filter_direct_path_secrets(
        &mut state.self_node_secrets,
        state.self_leaf,
        state.num_leaves,
        &state.nodes,
    );

    let epoch_key = derive_epoch_key(&path_secret, &state);
    Ok(TreeKemProcessOutput {
        state_bytes: encode_state(&state),
        epoch_key,
    })
}

/// Helper for tests and diagnostics: inspect ciphertext count in a serialized commit.
pub fn commit_ciphertext_count(commit_bytes: &[u8]) -> Result<usize, CoreError> {
    Ok(decode_commit(commit_bytes)?.ciphertexts.len())
}
