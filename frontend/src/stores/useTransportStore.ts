import { create } from 'zustand';
import { connectionManager, type NetworkStateSnapshot } from '../core/network/connection-manager';
import { offlineMeshManager, type MeshStateSnapshot } from '../core/mesh/offline-mesh-manager';
import { evaluateNetworkComposite, type NetworkStatusDetails } from '../core/network/network-evaluator';

function areNetSnapshotsShallowEqual(a: NetworkStateSnapshot, b: NetworkStateSnapshot): boolean {
  if (a === b) return true;
  if (
    a.mode !== b.mode ||
    a.activeGatewayId !== b.activeGatewayId ||
    a.activeGatewayUrl !== b.activeGatewayUrl ||
    a.currentProtocol !== b.currentProtocol ||
    a.isOnline !== b.isOnline ||
    a.wsConnected !== b.wsConnected ||
    a.isAntiDpiActive !== b.isAntiDpiActive ||
    a.pingMs !== b.pingMs ||
    a.failedConsecutivePings !== b.failedConsecutivePings
  ) {
    return false;
  }
  const ag = a.gateways || [];
  const bg = b.gateways || [];
  if (ag.length !== bg.length) return false;
  for (let i = 0; i < ag.length; i++) {
    if (
      ag[i].id !== bg[i].id ||
      ag[i].status !== bg[i].status ||
      ag[i].pingMs !== bg[i].pingMs ||
      ag[i].url !== bg[i].url
    ) {
      return false;
    }
  }
  return true;
}

function areMeshSnapshotsShallowEqual(a: MeshStateSnapshot, b: MeshStateSnapshot): boolean {
  if (a === b) return true;
  if (
    a.isMeshEnabled !== b.isMeshEnabled ||
    a.isRelayMode !== b.isRelayMode ||
    a.pendingEnvelopesCount !== b.pendingEnvelopesCount ||
    a.totalRelayedCount !== b.totalRelayedCount ||
    a.isScanning !== b.isScanning ||
    a.isNativeBleSupported !== b.isNativeBleSupported ||
    a.isBluetoothEnabled !== b.isBluetoothEnabled ||
    a.hasPermissions !== b.hasPermissions ||
    a.locationServicesEnabled !== b.locationServicesEnabled ||
    a.localNodeId !== b.localNodeId ||
    a.localDeviceId !== b.localDeviceId ||
    a.powerProfile !== b.powerProfile ||
    a.lastNativeError !== b.lastNativeError ||
    a.scanFailureStreak !== b.scanFailureStreak
  ) {
    return false;
  }
  const ap = a.peers || [];
  const bp = b.peers || [];
  if (ap.length !== bp.length) return false;
  for (let i = 0; i < ap.length; i++) {
    if (
      ap[i].id !== bp[i].id ||
      ap[i].rssi !== bp[i].rssi ||
      ap[i].distanceMeters !== bp[i].distanceMeters ||
      ap[i].isRelay !== bp[i].isRelay ||
      ap[i].name !== bp[i].name
    ) {
      return false;
    }
  }
  return true;
}

function areNetworkDetailsEqual(a: NetworkStatusDetails, b: NetworkStatusDetails): boolean {
  return (
    a.status === b.status &&
    a.colorClass === b.colorClass &&
    a.dotClass === b.dotClass &&
    a.text === b.text &&
    a.label === b.label &&
    a.pingMs === b.pingMs &&
    a.peerCount === b.peerCount &&
    a.isAntiDpiActive === b.isAntiDpiActive
  );
}

function computeDetails(
  netSnapshot: NetworkStateSnapshot,
  wsConnected: boolean,
  meshSnapshot: MeshStateSnapshot
): NetworkStatusDetails {
  return evaluateNetworkComposite({ ...netSnapshot, wsConnected }, meshSnapshot);
}

export interface TransportState {
  netSnapshot: NetworkStateSnapshot;
  meshSnapshot: MeshStateSnapshot;
  wsConnected: boolean;
  networkDetails: NetworkStatusDetails;
  setNetSnapshot: (snap: NetworkStateSnapshot) => void;
  setMeshSnapshot: (snap: MeshStateSnapshot) => void;
  setWsConnected: (connected: boolean) => void;
  getNetworkStatusUI: () => {
    colorClass: string;
    text: string;
    label: string;
    status: NetworkStatusDetails['status'];
  };
}

const initialNet = connectionManager.getSnapshot();
const initialMesh = offlineMeshManager.getSnapshot();
const initialWsConnected = initialNet.wsConnected !== undefined ? Boolean(initialNet.wsConnected) : true;

export const useTransportStore = create<TransportState>((set, get) => ({
  netSnapshot: initialNet,
  meshSnapshot: initialMesh,
  wsConnected: initialWsConnected,
  networkDetails: computeDetails(initialNet, initialWsConnected, initialMesh),

  setNetSnapshot: (snap: NetworkStateSnapshot) => {
    const prev = get();
    if (areNetSnapshotsShallowEqual(prev.netSnapshot, snap)) return;
    const nextDetails = computeDetails(snap, prev.wsConnected, prev.meshSnapshot);
    set({
      netSnapshot: snap,
      networkDetails: areNetworkDetailsEqual(prev.networkDetails, nextDetails)
        ? prev.networkDetails
        : nextDetails,
    });
  },

  setMeshSnapshot: (snap: MeshStateSnapshot) => {
    const prev = get();
    if (areMeshSnapshotsShallowEqual(prev.meshSnapshot, snap)) return;
    const nextDetails = computeDetails(prev.netSnapshot, prev.wsConnected, snap);
    set({
      meshSnapshot: snap,
      networkDetails: areNetworkDetailsEqual(prev.networkDetails, nextDetails)
        ? prev.networkDetails
        : nextDetails,
    });
  },

  setWsConnected: (connected: boolean) => {
    const prev = get();
    if (prev.wsConnected === connected) return;
    const nextDetails = computeDetails(prev.netSnapshot, connected, prev.meshSnapshot);
    set({
      wsConnected: connected,
      networkDetails: areNetworkDetailsEqual(prev.networkDetails, nextDetails)
        ? prev.networkDetails
        : nextDetails,
    });
  },

  getNetworkStatusUI: () => {
    const details = get().networkDetails;
    return {
      colorClass: details.dotClass,
      text: details.text,
      label: details.label,
      status: details.status,
    };
  },
}));
