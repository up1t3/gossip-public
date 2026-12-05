//! Pure-Rust cryptographic & semantic core for Gossip (`gossip-core`).
//!
//! Zero C build scripts and zero OS CSPRNG dependencies (`getrandom` is never linked) so the
//! crate compiles cleanly for `wasm32-unknown-unknown`, host tests, and optional Android JNI.

extern crate alloc;

pub mod error;
pub mod ffi_wasm;
#[cfg(feature = "android-jni")]
pub mod jni;
pub mod mlkem;
pub mod simhash;
pub mod treekem;
pub mod x25519_rfc;

#[cfg(test)]
mod tests {
    use super::*;

    fn hex_to_32(hex: &str) -> [u8; 32] {
        assert_eq!(hex.len(), 64);
        let mut out = [0u8; 32];
        for i in 0..32 {
            out[i] = u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).unwrap();
        }
        out
    }

    #[test]
    fn rfc7748_kat_vector_and_low_order_rejection() {
        // RFC 7748 Section 6.1 test vectors
        let alice_priv =
            hex_to_32("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a");
        let expected_alice_pub =
            hex_to_32("8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a");
        let bob_priv =
            hex_to_32("5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb");
        let expected_bob_pub =
            hex_to_32("de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f");
        let expected_shared =
            hex_to_32("4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742");

        let (a_clamped, a_pub) = x25519_rfc::keygen(&alice_priv);
        let (b_clamped, b_pub) = x25519_rfc::keygen(&bob_priv);
        assert_eq!(a_pub, expected_alice_pub);
        assert_eq!(b_pub, expected_bob_pub);

        let ss_ab = x25519_rfc::diffie_hellman(&a_clamped, &b_pub).unwrap();
        let ss_ba = x25519_rfc::diffie_hellman(&b_clamped, &a_pub).unwrap();
        assert_eq!(ss_ab, expected_shared);
        assert_eq!(ss_ba, expected_shared);

        // RFC 7748 Section 6.1 test scalar without pre-clamping must still match
        let ss_raw = x25519_rfc::diffie_hellman(&alice_priv, &expected_bob_pub).unwrap();
        assert_eq!(ss_raw, expected_shared);

        // RFC 7748 §5.2 ladder KAT vectors
        let scalar1 =
            hex_to_32("a546e36bf0527c9d3b16154b82465edd62144c0ac1fc5a18506a2244ba449ac4");
        let point1 =
            hex_to_32("e6db6867583030db3594c1a424b15f7c726624ec26b3353b10a903a6d0ab1c4c");
        let expected1 =
            hex_to_32("c3da55379de9c6908e94ea4df28d084f32eccf03491c71f754b4075577a28552");
        assert_eq!(x25519_rfc::diffie_hellman(&scalar1, &point1).unwrap(), expected1);

        let scalar2 =
            hex_to_32("4b66e9d4d1b4673c5ad22691957d6af5c11b6421e0ea01d42ca4169e7918ba0d");
        let point2 =
            hex_to_32("e5210f12786811d3f4b7959d0538ae2c31dbe7106fc03c3efc4cd549c715a493");
        let expected2 =
            hex_to_32("95cbde9476e8907d7aade45cb4b873f88b595a68799fa152e6f8f7647aac7957");
        assert_eq!(x25519_rfc::diffie_hellman(&scalar2, &point2).unwrap(), expected2);

        // Low-order / small-subgroup Curve25519 points MUST be rejected with NonContributoryDh
        let zero_point = [0u8; 32];
        let mut one_point = [0u8; 32];
        one_point[0] = 1;
        let order8_a =
            hex_to_32("e0eb7a7c3b41b8ae1656e3faf19fc46ada098deb9c32b1fd866205165f49b800");
        let order8_b =
            hex_to_32("5f9c95bca3508c24b1d0b1559c83ef5b04445cc4581c8e86d8224eddd09f1157");
        let p_minus_1 =
            hex_to_32("ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f");
        let p_mod =
            hex_to_32("edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f");
        let p_plus_1 =
            hex_to_32("eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f");

        for bad_pt in [
            zero_point,
            one_point,
            order8_a,
            order8_b,
            p_minus_1,
            p_mod,
            p_plus_1,
        ] {
            assert_eq!(
                x25519_rfc::diffie_hellman(&a_clamped, &bad_pt),
                Err(error::CoreError::NonContributoryDh)
            );
        }
    }

    #[test]
    fn mlkem768_roundtrip_and_cca2_implicit_rejection() {
        let mut seed64 = [0u8; 64];
        for (i, b) in seed64.iter_mut().enumerate() {
            *b = (i as u8).wrapping_mul(17).wrapping_add(3);
        }
        let mut encaps_seed = [0u8; 32];
        for (i, b) in encaps_seed.iter_mut().enumerate() {
            *b = (i as u8).wrapping_mul(31).wrapping_add(7);
        }

        let (ek, dk) = mlkem::keygen(&seed64);
        assert_eq!(ek.len(), 1184);
        assert_eq!(dk.len(), 2400);

        let (ct, ss_enc) = mlkem::encapsulate(&ek, &encaps_seed).unwrap();
        assert_eq!(ct.len(), 1088);
        assert_eq!(ss_enc.len(), 32);

        let ss_dec = mlkem::decapsulate(&dk, &ct).unwrap();
        assert_eq!(ss_enc, ss_dec);

        // IND-CCA2 implicit rejection: flipping any bit in ciphertext produces a different
        // pseudorandom 32B secret (deterministic for same (dk, tampered_ct), never equal to ss_enc).
        let mut tampered_ct = ct;
        tampered_ct[0] ^= 0x01;
        let ss_bad1 = mlkem::decapsulate(&dk, &tampered_ct).unwrap();
        let ss_bad2 = mlkem::decapsulate(&dk, &tampered_ct).unwrap();
        assert_eq!(ss_bad1, ss_bad2);
        assert_ne!(ss_bad1, ss_enc);

        let mut tampered_ct_end = ct;
        tampered_ct_end[1087] ^= 0x80;
        let ss_bad_end = mlkem::decapsulate(&dk, &tampered_ct_end).unwrap();
        assert_ne!(ss_bad_end, ss_enc);
        assert_ne!(ss_bad_end, ss_bad1);

        // Invalid modulus coefficients (>= 3329) in encapsulation key must be rejected.
        let bad_ek = [0xffu8; 1184];
        assert_eq!(
            mlkem::encapsulate(&bad_ek, &encaps_seed),
            Err(error::CoreError::InvalidEncapsulationKey)
        );
    }

    #[test]
    fn blake3_and_simhash128_properties() {
        // Official BLAKE3 empty-input test vector
        let empty_hash = simhash::blake3_hash(b"");
        assert_eq!(
            empty_hash,
            hex_to_32("af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262")
        );

        let s1 = simhash::blake3_simhash_128(b"ton usdt p2p moscow escrow fast verified");
        let s1_reordered = simhash::blake3_simhash_128(b"verified escrow moscow p2p usdt ton fast");
        assert_eq!(simhash::hamming_distance_128(&s1, &s1_reordered), 0);

        // Near-similar intent (1 of 7 tokens swapped) should be much closer than unrelated intent.
        let s_near = simhash::blake3_simhash_128(b"ton usdt p2p moscow escrow fast reliable");
        let s_far = simhash::blake3_simhash_128(b"quantum lattice post-quantum ble mesh radio");
        let d_near = simhash::hamming_distance_128(&s1, &s_near);
        let d_far = simhash::hamming_distance_128(&s1, &s_far);
        assert!(d_near < 32, "expected near distance < 32, got {d_near}");
        assert!(d_far > d_near, "expected far ({d_far}) > near ({d_near})");
        assert!(d_far >= 36, "expected unrelated distance >= 36, got {d_far}");
    }

    #[test]
    fn treekem_16_member_logarithmic_commits_and_eviction_pcs() {
        let mut secrets = [[0u8; 32]; 16];
        let mut pubs = [[0u8; 32]; 16];
        for i in 0..16usize {
            let mut seed = [0u8; 32];
            seed[0] = (i as u8) + 10;
            seed[31] = (i as u8).wrapping_mul(9).wrapping_add(1);
            let (sk, pk) = x25519_rfc::keygen(&seed);
            secrets[i] = sk;
            pubs[i] = pk;
        }

        // Member 0 creates group and tracks states for all 16 members as they join.
        let mut member_states: Vec<Option<Vec<u8>>> = vec![None; 16];
        let mut creator_state = treekem::create(&secrets[0]);
        member_states[0] = Some(creator_state.clone());

        let mut latest_epoch_key = [0u8; 32];
        for new_idx in 1..16usize {
            let mut ent = [0u8; 32];
            ent[0] = new_idx as u8;
            ent[1] = 0xA5;

            // Existing members have pre-commit state; newcomer starts from the group's pre-commit state.
            let pre_commit_public_snapshot = creator_state.clone();
            let add_out = treekem::add_member(&creator_state, &pubs[new_idx], &ent).unwrap();
            let ct_count = treekem::commit_ciphertext_count(&add_out.commit_bytes).unwrap();
            assert!(
                ct_count <= 5,
                "expected O(log N) <= 5 ciphertexts for N=16 add #{new_idx}, got {ct_count}"
            );

            creator_state = add_out.state_bytes.clone();
            member_states[0] = Some(creator_state.clone());
            latest_epoch_key = add_out.epoch_key;

            // Existing members 1..new_idx process commit from their own state.
            for m in 1..new_idx {
                let prev = member_states[m].as_ref().unwrap();
                let res = treekem::process_commit(prev, m as u32, &secrets[m], &add_out.commit_bytes)
                    .unwrap();
                assert_eq!(res.epoch_key, latest_epoch_key);
                member_states[m] = Some(res.state_bytes);
            }

            // New member processes commit from pre-commit snapshot.
            let joined = treekem::process_commit(
                &pre_commit_public_snapshot,
                new_idx as u32,
                &secrets[new_idx],
                &add_out.commit_bytes,
            )
            .unwrap();
            assert_eq!(joined.epoch_key, latest_epoch_key);
            member_states[new_idx] = Some(joined.state_bytes);
        }

        // Evict member 5 using fresh entropy.
        let evicted_idx = 5usize;
        let evicted_pre_remove_state = member_states[evicted_idx].clone().unwrap();
        let mut remove_ent = [0x5Cu8; 32];
        remove_ent[31] = 0x99;

        let rem_out =
            treekem::remove_member(&creator_state, evicted_idx as u32, &remove_ent).unwrap();
        let rem_cts = treekem::commit_ciphertext_count(&rem_out.commit_bytes).unwrap();
        assert!(
            rem_cts <= 4,
            "expected O(log 16) <= 4 ciphertexts on removal, got {rem_cts}"
        );
        assert_ne!(rem_out.epoch_key, latest_epoch_key);

        // Every surviving member (0..16, excluding 5) derives the exact new epoch key.
        for m in 0..16usize {
            if m == evicted_idx {
                continue;
            }
            let prev = member_states[m].as_ref().unwrap();
            let res = treekem::process_commit(prev, m as u32, &secrets[m], &rem_out.commit_bytes)
                .unwrap();
            assert_eq!(res.epoch_key, rem_out.epoch_key);
            member_states[m] = Some(res.state_bytes);
        }

        // PCS: evicted member CANNOT derive post-removal epoch key using own leaf or impersonated leaf.
        let evicted_try = treekem::process_commit(
            &evicted_pre_remove_state,
            evicted_idx as u32,
            &secrets[evicted_idx],
            &rem_out.commit_bytes,
        );
        assert!(evicted_try.is_err());

        let impersonate_try = treekem::process_commit(
            &evicted_pre_remove_state,
            4,
            &secrets[evicted_idx],
            &rem_out.commit_bytes,
        );
        assert!(impersonate_try.is_err());

        // Subsequent commit by a non-creator surviving member (member 12 removing member 11).
        let remover_state = member_states[12].as_ref().unwrap();
        let rem2_out = treekem::remove_member(remover_state, 11, &[0x7Eu8; 32]).unwrap();
        for m in 0..16usize {
            if m == 5 || m == 11 {
                continue;
            }
            let prev = member_states[m].as_ref().unwrap();
            let res = treekem::process_commit(prev, m as u32, &secrets[m], &rem2_out.commit_bytes)
                .unwrap();
            assert_eq!(res.epoch_key, rem2_out.epoch_key);
        }

        // Add a new member into first blank slot (slot 5) and verify everyone syncs.
        let (rejoin_sk, rejoin_pk) = x25519_rfc::keygen(&[0xEEu8; 32]);
        let pre_rejoin_snapshot = member_states[12].clone().unwrap();
        let rejoin_add =
            treekem::add_member(&pre_rejoin_snapshot, &rejoin_pk, &[0xABu8; 32]).unwrap();
        let joined5 = treekem::process_commit(
            &pre_rejoin_snapshot,
            5,
            &rejoin_sk,
            &rejoin_add.commit_bytes,
        )
        .unwrap();
        assert_eq!(joined5.epoch_key, rejoin_add.epoch_key);

        // Old evicted member 5's old key CANNOT process the commit either.
        assert!(treekem::process_commit(
            &evicted_pre_remove_state,
            5,
            &secrets[5],
            &rejoin_add.commit_bytes
        )
        .is_err());
    }
}
