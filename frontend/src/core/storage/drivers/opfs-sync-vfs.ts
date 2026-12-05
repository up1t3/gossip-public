// frontend/src/core/storage/drivers/opfs-sync-vfs.ts

export const OPFS_DIR_NAME = 'gossip_sqlcipher_v1';
export const OPFS_MOUNT_POINT = '/opfs';

export interface OpfsSyncAccessHandle {
  read(buffer: ArrayBufferView, options?: { at?: number }): number;
  write(buffer: ArrayBufferView, options?: { at?: number }): number;
  truncate(newSize: number): void;
  getSize(): number;
  flush(): void;
  close(): void;
}

interface OpfsFileHandle {
  createSyncAccessHandle?: () => Promise<OpfsSyncAccessHandle>;
}

interface OpfsDirectoryHandle {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<OpfsDirectoryHandle>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<OpfsFileHandle>;
}

interface NodeBacking {
  kind: 'main' | 'journal' | 'scratch' | 'mem';
  handle?: OpfsSyncAccessHandle;
  memData?: Uint8Array | null;
  memSize?: number;
}

interface ActiveOpfsSession {
  dbName: string;
  mainName: string;
  journalName: string;
  mainHandle: OpfsSyncAccessHandle;
  journalHandle: OpfsSyncAccessHandle;
  scratchHandles: OpfsSyncAccessHandle[];
  freeScratchHandles: OpfsSyncAccessHandle[];
  nodeBackings: WeakMap<object, NodeBacking>;
  mounted: boolean;
}

let activeSession: ActiveOpfsSession | null = null;

function getBasename(name: string): string {
  const clean = name.replace(/^\/+/, '');
  const parts = clean.split('/').filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : clean;
}

export function isOpfsSyncSupported(wasm?: any): boolean {
  if (typeof self === 'undefined') return false;
  const nav = (self as any).navigator;
  if (!nav || !nav.storage || typeof nav.storage.getDirectory !== 'function') {
    return false;
  }
  const fileHandleCtor = (globalThis as any).FileSystemFileHandle;
  if (fileHandleCtor && typeof fileHandleCtor.prototype?.createSyncAccessHandle !== 'function') {
    return false;
  }
  if (wasm !== undefined) {
    const fs = wasm?.FS;
    if (
      !fs ||
      typeof fs.mount !== 'function' ||
      typeof fs.unmount !== 'function' ||
      typeof fs.createNode !== 'function' ||
      typeof fs.FSNode !== 'function' ||
      typeof fs.ErrnoError !== 'function' ||
      typeof fs.mkdir !== 'function' ||
      typeof fs.analyzePath !== 'function'
    ) {
      return false;
    }
  }
  return true;
}

function resizeMemBacking(backing: NodeBacking, newSize: number): void {
  const oldSize = backing.memSize || 0;
  if (oldSize === newSize) return;
  if (newSize === 0) {
    backing.memData = null;
    backing.memSize = 0;
    return;
  }
  const next = new Uint8Array(newSize);
  if (backing.memData && oldSize > 0) {
    next.set(backing.memData.subarray(0, Math.min(oldSize, newSize)), 0);
  }
  backing.memData = next;
  backing.memSize = newSize;
}

function getBackingSize(backing: NodeBacking): number {
  if (backing.handle) {
    return backing.handle.getSize();
  }
  return backing.memSize || 0;
}

function writeAllToHandle(handle: OpfsSyncAccessHandle, src: Uint8Array, position: number): number {
  let totalWritten = 0;
  while (totalWritten < src.byteLength) {
    const written = handle.write(src.subarray(totalWritten), { at: position + totalWritten });
    if (written <= 0) {
      throw new Error(`OPFS handle.write stalled at offset ${position + totalWritten}`);
    }
    totalWritten += written;
  }
  return totalWritten;
}

function createVfsFilesystem(FS: any, session: ActiveOpfsSession) {
  const S_IFDIR = 16384;
  const S_IFREG = 32768;
  const DEFAULT_DIR_MODE = S_IFDIR | 0o777;
  const DEFAULT_FILE_MODE = S_IFREG | 0o666;

  const getBacking = (node: any): NodeBacking => {
    let b = session.nodeBackings.get(node);
    if (!b) {
      b = { kind: 'mem', memData: null, memSize: 0 };
      session.nodeBackings.set(node, b);
    }
    return b;
  };

  const assignBackingForName = (node: any, name: string): NodeBacking => {
    let backing: NodeBacking;
    if (name === session.mainName) {
      backing = { kind: 'main', handle: session.mainHandle };
    } else if (name === session.journalName) {
      backing = { kind: 'journal', handle: session.journalHandle };
    } else if (session.freeScratchHandles.length > 0) {
      const scratch = session.freeScratchHandles.pop()!;
      try {
        scratch.truncate(0);
      } catch {
        // ignore truncate failure on empty scratch
      }
      backing = { kind: 'scratch', handle: scratch };
    } else {
      backing = { kind: 'mem', memData: null, memSize: 0 };
    }
    session.nodeBackings.set(node, backing);
    return backing;
  };

  const releaseBacking = (node: any): void => {
    const backing = session.nodeBackings.get(node);
    if (!backing) return;
    if (backing.handle) {
      try {
        backing.handle.truncate(0);
        backing.handle.flush();
      } catch {
        // keep pre-opened handles reusable even if truncate fails
      }
      if (backing.kind === 'scratch') {
        session.freeScratchHandles.push(backing.handle);
      }
    } else {
      backing.memData = null;
      backing.memSize = 0;
    }
    session.nodeBackings.delete(node);
  };

  const dirNodeOps: any = {
    getattr(node: any) {
      return {
        dev: 1,
        ino: node.id,
        mode: node.mode,
        nlink: 1,
        uid: 0,
        gid: 0,
        rdev: node.rdev || 0,
        size: 4096,
        atime: new Date(node.atime),
        mtime: new Date(node.mtime),
        ctime: new Date(node.ctime),
        blksize: 4096,
        blocks: 1,
      };
    },
    setattr(node: any, attr: any) {
      for (const key of ['mode', 'atime', 'mtime', 'ctime']) {
        if (attr[key] != null) {
          node[key] = attr[key];
        }
      }
    },
    lookup(parent: any, name: string) {
      const child = parent?.contents?.[name];
      if (child) return child;
      throw new FS.ErrnoError(44); // ENOENT
    },
    mknod(parent: any, name: string, mode: number, dev: number) {
      if (FS.isBlkdev(mode) || FS.isFIFO(mode)) {
        throw new FS.ErrnoError(63); // ENOSYS
      }
      const node = FS.createNode(parent, name, mode, dev);
      if (FS.isDir(node.mode)) {
        node.node_ops = dirNodeOps;
        node.stream_ops = dirStreamOps;
        node.contents = {};
      } else if (FS.isFile(node.mode)) {
        node.node_ops = fileNodeOps;
        node.stream_ops = fileStreamOps;
        assignBackingForName(node, name);
      } else {
        FS.destroyNode(node);
        throw new FS.ErrnoError(63);
      }
      const now = Date.now();
      node.atime = node.mtime = node.ctime = now;
      if (parent && parent.contents) {
        parent.contents[name] = node;
        parent.atime = parent.mtime = parent.ctime = now;
      }
      return node;
    },
    rename(oldNode: any, newDir: any, newName: string) {
      let existingDest: any = null;
      try {
        existingDest = FS.lookupNode(newDir, newName);
      } catch {
        existingDest = null;
      }
      if (existingDest) {
        if (FS.isDir(oldNode.mode)) {
          for (const _k in existingDest.contents) {
            throw new FS.ErrnoError(55); // ENOTEMPTY
          }
        }
        releaseBacking(existingDest);
        FS.hashRemoveNode(existingDest);
        if (newDir.contents) {
          delete newDir.contents[newName];
        }
      }

      const oldBacking = session.nodeBackings.get(oldNode);
      if (oldBacking && !FS.isDir(oldNode.mode)) {
        const targetIsMain = newName === session.mainName;
        const targetIsJournal = newName === session.journalName;
        if (
          (targetIsMain && oldBacking.kind !== 'main') ||
          (targetIsJournal && oldBacking.kind !== 'journal')
        ) {
          const targetHandle = targetIsMain ? session.mainHandle : session.journalHandle;
          const sz = getBackingSize(oldBacking);
          targetHandle.truncate(0);
          if (sz > 0) {
            const tmp = new Uint8Array(sz);
            if (oldBacking.handle) {
              oldBacking.handle.read(tmp, { at: 0 });
            } else if (oldBacking.memData) {
              tmp.set(oldBacking.memData.subarray(0, sz), 0);
            }
            writeAllToHandle(targetHandle, tmp, 0);
          }
          targetHandle.flush();
          releaseBacking(oldNode);
          session.nodeBackings.set(oldNode, {
            kind: targetIsMain ? 'main' : 'journal',
            handle: targetHandle,
          });
        }
      }

      if (oldNode.parent?.contents) {
        delete oldNode.parent.contents[oldNode.name];
      }
      newDir.contents[newName] = oldNode;
      oldNode.name = newName;
      const now = Date.now();
      newDir.ctime = newDir.mtime = now;
      if (oldNode.parent) {
        oldNode.parent.ctime = oldNode.parent.mtime = now;
      }
    },
    unlink(parent: any, name: string) {
      const node = parent?.contents?.[name];
      if (node) {
        releaseBacking(node);
        delete parent.contents[name];
      }
      const now = Date.now();
      parent.ctime = parent.mtime = now;
    },
    rmdir(parent: any, name: string) {
      const node = FS.lookupNode(parent, name);
      for (const _k in node.contents) {
        throw new FS.ErrnoError(55); // ENOTEMPTY
      }
      delete parent.contents[name];
      const now = Date.now();
      parent.ctime = parent.mtime = now;
    },
    readdir(node: any) {
      return ['.', '..', ...Object.keys(node.contents || {})];
    },
  };

  const dirStreamOps: any = {
    llseek(stream: any, offset: number, whence: number) {
      let position = offset;
      if (whence === 1) {
        position += stream.position;
      } else if (whence === 2) {
        position += 0;
      }
      if (position < 0) throw new FS.ErrnoError(28);
      return position;
    },
  };

  const fileNodeOps: any = {
    getattr(node: any) {
      const backing = getBacking(node);
      let size = 0;
      try {
        size = getBackingSize(backing);
      } catch {
        throw new FS.ErrnoError(29); // EIO
      }
      return {
        dev: 1,
        ino: node.id,
        mode: node.mode,
        nlink: 1,
        uid: 0,
        gid: 0,
        rdev: node.rdev || 0,
        size,
        atime: new Date(node.atime),
        mtime: new Date(node.mtime),
        ctime: new Date(node.ctime),
        blksize: 4096,
        blocks: Math.ceil(size / 4096),
      };
    },
    setattr(node: any, attr: any) {
      for (const key of ['mode', 'atime', 'mtime', 'ctime']) {
        if (attr[key] != null) {
          node[key] = attr[key];
        }
      }
      if (attr.size !== undefined) {
        if (attr.size < 0 || !Number.isFinite(attr.size)) {
          throw new FS.ErrnoError(28); // EINVAL
        }
        const backing = getBacking(node);
        try {
          if (backing.handle) {
            backing.handle.truncate(attr.size);
          } else {
            resizeMemBacking(backing, attr.size);
          }
          node.mtime = node.ctime = Date.now();
        } catch {
          throw new FS.ErrnoError(29); // EIO
        }
      }
    },
  };

  const fileStreamOps: any = {
    llseek(stream: any, offset: number, whence: number) {
      let position = offset;
      if (whence === 1) {
        position += stream.position;
      } else if (whence === 2) {
        if (FS.isFile(stream.node.mode)) {
          const backing = getBacking(stream.node);
          try {
            position += getBackingSize(backing);
          } catch {
            throw new FS.ErrnoError(29);
          }
        }
      }
      if (position < 0) {
        throw new FS.ErrnoError(28); // EINVAL
      }
      return position;
    },
    read(stream: any, buffer: Uint8Array | Int8Array, offset: number, length: number, position: number) {
      if (length === 0) return 0;
      const backing = getBacking(stream.node);
      if (backing.handle) {
        try {
          const fileSize = backing.handle.getSize();
          if (position >= fileSize) return 0;
          const toRead = Math.min(length, fileSize - position);
          let bytesRead = 0;
          if (buffer.buffer instanceof ArrayBuffer) {
            const view = new Uint8Array(buffer.buffer, buffer.byteOffset + offset, toRead);
            bytesRead = backing.handle.read(view, { at: position });
          } else {
            const tmp = new Uint8Array(toRead);
            bytesRead = backing.handle.read(tmp, { at: position });
            buffer.set(tmp.subarray(0, bytesRead), offset);
          }
          stream.node.atime = Date.now();
          return bytesRead;
        } catch {
          throw new FS.ErrnoError(29); // EIO
        }
      }
      const memSize = backing.memSize || 0;
      if (position >= memSize || !backing.memData) return 0;
      const count = Math.min(memSize - position, length);
      buffer.set(backing.memData.subarray(position, position + count), offset);
      stream.node.atime = Date.now();
      return count;
    },
    write(
      stream: any,
      buffer: Uint8Array | Int8Array,
      offset: number,
      length: number,
      position: number
    ) {
      if (length === 0) return 0;
      const backing = getBacking(stream.node);
      const now = Date.now();
      stream.node.mtime = stream.node.ctime = now;
      if (backing.handle) {
        try {
          const src =
            buffer.buffer instanceof ArrayBuffer
              ? new Uint8Array(buffer.buffer, buffer.byteOffset + offset, length)
              : new Uint8Array(buffer.subarray(offset, offset + length));
          return writeAllToHandle(backing.handle, src, position);
        } catch {
          throw new FS.ErrnoError(29); // EIO
        }
      }
      const needed = position + length;
      const prevCap = backing.memData ? backing.memData.length : 0;
      if (needed > prevCap) {
        const nextCap = Math.max(needed, prevCap * 2, 256);
        const grown = new Uint8Array(nextCap);
        if (backing.memData && (backing.memSize || 0) > 0) {
          grown.set(backing.memData.subarray(0, backing.memSize), 0);
        }
        backing.memData = grown;
      }
      backing.memData!.set(buffer.subarray(offset, offset + length), position);
      backing.memSize = Math.max(backing.memSize || 0, needed);
      return length;
    },
    fsync(stream: any) {
      const backing = getBacking(stream.node);
      if (backing.handle) {
        try {
          backing.handle.flush();
        } catch {
          throw new FS.ErrnoError(29); // EIO
        }
      }
      return 0;
    },
  };

  return {
    mount(mountArg: any) {
      const root = FS.createNode(null, '/', DEFAULT_DIR_MODE, 0);
      root.mount = mountArg;
      root.node_ops = dirNodeOps;
      root.stream_ops = dirStreamOps;
      root.contents = {};
      const now = Date.now();
      root.atime = root.mtime = root.ctime = now;

      if (session.mainHandle.getSize() > 0) {
        const mainNode = FS.createNode(root, session.mainName, DEFAULT_FILE_MODE, 0);
        mainNode.node_ops = fileNodeOps;
        mainNode.stream_ops = fileStreamOps;
        mainNode.atime = mainNode.mtime = mainNode.ctime = now;
        session.nodeBackings.set(mainNode, { kind: 'main', handle: session.mainHandle });
        root.contents[session.mainName] = mainNode;
      }

      if (session.journalHandle.getSize() > 0) {
        const journalNode = FS.createNode(root, session.journalName, DEFAULT_FILE_MODE, 0);
        journalNode.node_ops = fileNodeOps;
        journalNode.stream_ops = fileStreamOps;
        journalNode.atime = journalNode.mtime = journalNode.ctime = now;
        session.nodeBackings.set(journalNode, { kind: 'journal', handle: session.journalHandle });
        root.contents[session.journalName] = journalNode;
      }

      return root;
    },
  };
}

function closeHandlesSafe(handles: Array<OpfsSyncAccessHandle | null | undefined>): void {
  for (const h of handles) {
    if (!h) continue;
    try {
      h.flush();
    } catch {
      // ignore flush error during close
    }
    try {
      h.close();
    } catch {
      // ignore close error
    }
  }
}

export function isOpfsSyncActive(): boolean {
  return Boolean(activeSession && activeSession.mounted);
}

export function flushOpfsHandles(): void {
  if (!activeSession) return;
  const handles = [
    activeSession.mainHandle,
    activeSession.journalHandle,
    ...activeSession.scratchHandles,
  ];
  for (const h of handles) {
    try {
      h.flush();
    } catch (err) {
      console.warn('[OPFS VFS] flush() warning:', err);
    }
  }
}

export function resetOpfsDatabaseFiles(wasm?: any): void {
  if (!activeSession) return;
  try {
    activeSession.mainHandle.truncate(0);
    activeSession.mainHandle.flush();
  } catch {}
  try {
    activeSession.journalHandle.truncate(0);
    activeSession.journalHandle.flush();
  } catch {}
  if (wasm?.FS) {
    for (const name of [activeSession.mainName, activeSession.journalName]) {
      try {
        wasm.FS.unlink(`${OPFS_MOUNT_POINT}/${name}`);
      } catch {}
    }
  }
}

function unmountIfMounted(FS: any): void {
  if (!FS) return;
  try {
    const lookup = FS.lookupPath(OPFS_MOUNT_POINT, { follow_mount: false });
    if (lookup?.node && FS.isMountpoint(lookup.node)) {
      FS.unmount(OPFS_MOUNT_POINT);
    }
  } catch (err: any) {
    // ENOENT (44) / EINVAL (28) means mountpoint does not exist or is not mounted
    if (err?.errno !== 44 && err?.errno !== 28) {
      console.warn('[OPFS VFS] unmount warning:', err?.errno ?? err);
    }
  }
}

export async function closeOpfsSyncVfs(wasm?: any): Promise<void> {
  const session = activeSession;
  activeSession = null;
  if (!session) return;

  closeHandlesSafe([session.mainHandle, session.journalHandle, ...session.scratchHandles]);

  if (session.mounted && wasm?.FS) {
    unmountIfMounted(wasm.FS);
  }
}

export async function tryMountOpfsSyncVfs(
  wasm: any,
  dbName: string,
  readLegacyFromIndexedDB?: (fileName: string) => Promise<Uint8Array | null>
): Promise<{ active: boolean; dbPath: string; migratedBytes: number; reason?: string }> {
  const cleanName = getBasename(dbName);
  const fallbackPath = `/${cleanName}`;

  await closeOpfsSyncVfs(wasm);

  if (!isOpfsSyncSupported(wasm)) {
    return { active: false, dbPath: fallbackPath, migratedBytes: 0, reason: 'OPFS SyncAccessHandle unavailable' };
  }

  let mainHandle: OpfsSyncAccessHandle | null = null;
  let journalHandle: OpfsSyncAccessHandle | null = null;
  const scratchHandles: OpfsSyncAccessHandle[] = [];

  try {
    const nav = (self as any).navigator;
    const opfsRoot: OpfsDirectoryHandle = await nav.storage.getDirectory();
    const appDir = await opfsRoot.getDirectoryHandle(OPFS_DIR_NAME, { create: true });

    const openHandle = async (fileName: string): Promise<OpfsSyncAccessHandle> => {
      const fh = await appDir.getFileHandle(fileName, { create: true });
      if (typeof fh.createSyncAccessHandle !== 'function') {
        throw new Error(`createSyncAccessHandle missing on ${fileName}`);
      }
      return await fh.createSyncAccessHandle();
    };

    const mainName = cleanName;
    const journalName = `${cleanName}-journal`;

    mainHandle = await openHandle(mainName);
    journalHandle = await openHandle(journalName);
    scratchHandles.push(await openHandle(`__${cleanName}.scratch0.tmp`));
    scratchHandles.push(await openHandle(`__${cleanName}.scratch1.tmp`));
    for (const sh of scratchHandles) {
      try {
        if (sh.getSize() > 0) {
          sh.truncate(0);
          sh.flush();
        }
      } catch {}
    }

    let migratedBytes = 0;
    if (mainHandle.getSize() === 0 && readLegacyFromIndexedDB) {
      const legacyBytes = await readLegacyFromIndexedDB(cleanName);
      if (legacyBytes && legacyBytes.byteLength > 0) {
        try {
          writeAllToHandle(mainHandle, legacyBytes, 0);
          mainHandle.flush();
          if (journalHandle.getSize() > 0) {
            journalHandle.truncate(0);
            journalHandle.flush();
          }
          migratedBytes = legacyBytes.byteLength;
        } catch (migErr) {
          try {
            mainHandle.truncate(0);
            mainHandle.flush();
          } catch {}
          throw migErr;
        }
      }
    }

    const session: ActiveOpfsSession = {
      dbName: cleanName,
      mainName,
      journalName,
      mainHandle,
      journalHandle,
      scratchHandles: [...scratchHandles],
      freeScratchHandles: [...scratchHandles],
      nodeBackings: new WeakMap<object, NodeBacking>(),
      mounted: false,
    };

    const FS = wasm.FS;
    unmountIfMounted(FS);
    if (!FS.analyzePath(OPFS_MOUNT_POINT)?.exists) {
      FS.mkdir(OPFS_MOUNT_POINT);
    }

    const vfs = createVfsFilesystem(FS, session);
    FS.mount(vfs, { root: OPFS_MOUNT_POINT }, OPFS_MOUNT_POINT);
    session.mounted = true;
    activeSession = session;

    return {
      active: true,
      dbPath: `${OPFS_MOUNT_POINT}/${mainName}`,
      migratedBytes,
    };
  } catch (err: any) {
    closeHandlesSafe([mainHandle, journalHandle, ...scratchHandles]);
    activeSession = null;
    const reason = err?.message || (err?.errno !== undefined ? `ErrnoError(${err.errno})` : String(err));
    console.warn('[OPFS VFS] Fallback to MEMFS + IndexedDB:', reason);
    return { active: false, dbPath: fallbackPath, migratedBytes: 0, reason };
  }
}
